import { Connection, PublicKey, ParsedTransactionWithMeta, PartiallyDecodedInstruction } from '@solana/web3.js';
import { PaymentStatus, TransactionResult, PaymentConfirmation } from '@/types';

/**
 * Payment verification configuration
 */
export interface PaymentVerificationConfig {
  tolerancePercent?: number; // Tolerance for amount verification (default: 1%)
  minConfirmations?: number; // Minimum confirmations required (default: 1)
  timeoutMs?: number; // Verification timeout in milliseconds
}

/**
 * Payment verification result
 */
export interface PaymentVerificationResult {
  verified: boolean;
  status: PaymentStatus;
  transaction?: ParsedTransactionWithMeta;
  confirmation?: PaymentConfirmation;
  error?: string;
}

/**
 * Payment verification error types
 */
export class PaymentVerificationError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'PaymentVerificationError';
  }
}

export class PaymentTimeoutError extends PaymentVerificationError {
  constructor(message: string = 'Payment verification timed out') {
    super(message, 'PAYMENT_TIMEOUT');
  }
}

export class PaymentAmountError extends PaymentVerificationError {
  constructor(expected: number, actual: number) {
    super(`Payment amount mismatch. Expected: ${expected}, Actual: ${actual}`, 'AMOUNT_MISMATCH');
  }
}

export class PaymentRecipientError extends PaymentVerificationError {
  constructor(expected: string, actual: string) {
    super(`Payment recipient mismatch. Expected: ${expected}, Actual: ${actual}`, 'RECIPIENT_MISMATCH');
  }
}

/**
 * Validate if a string is a valid Solana public key
 */
function isValidPublicKey(publicKey: string): boolean {
  try {
    new PublicKey(publicKey);
    return true;
  } catch {
    return false;
  }
}

/**
 * Convert lamports to SOL
 */
function lamportsToSol(lamports: number): number {
  return lamports / 1e9;
}

/**
 * Validate payment amount with tolerance
 */
export function validatePaymentAmount(
  actualAmount: number,
  expectedAmount: number,
  tolerancePercent: number = 1
): boolean {
  const tolerance = expectedAmount * (tolerancePercent / 100);
  const minAmount = expectedAmount - tolerance;
  const maxAmount = expectedAmount + tolerance;
  
  return actualAmount >= minAmount && actualAmount <= maxAmount;
}

/**
 * Validate payment recipient
 */
export function validateRecipient(
  actualRecipient: string,
  expectedRecipient: string
): boolean {
  try {
    const actualKey = new PublicKey(actualRecipient);
    const expectedKey = new PublicKey(expectedRecipient);
    return actualKey.equals(expectedKey);
  } catch {
    return false;
  }
}

/**
 * Extract transfer information from a parsed transaction
 */
function extractTransferInfo(transaction: ParsedTransactionWithMeta): {
  sender?: string;
  recipient?: string;
  amount?: number;
} | null {
  if (!transaction.transaction.message.instructions) {
    return null;
  }

  // Look for system program transfers
  for (const instruction of transaction.transaction.message.instructions) {
    if ('parsed' in instruction && instruction.program === 'system') {
      const parsed = instruction.parsed;
      
      if (parsed.type === 'transfer') {
        return {
          sender: parsed.info.source,
          recipient: parsed.info.destination,
          amount: lamportsToSol(parsed.info.lamports)
        };
      }
    }
  }

  return null;
}

/**
 * Get transactions by reference using connection.getParsedTransactions
 */
export async function getTransactionsByReference(
  reference: string,
  connection: Connection,
  limit: number = 10
): Promise<ParsedTransactionWithMeta[]> {
  if (!isValidPublicKey(reference)) {
    throw new PaymentVerificationError('Invalid reference public key', 'INVALID_REFERENCE');
  }

  try {
    const referenceKey = new PublicKey(reference);
    
    // Get transaction signatures for the reference account
    const signatures = await connection.getSignaturesForAddress(referenceKey, {
      limit
    });

    if (signatures.length === 0) {
      return [];
    }

    // Get parsed transactions
    const transactions = await connection.getParsedTransactions(
      signatures.map(sig => sig.signature),
      {
        maxSupportedTransactionVersion: 0
      }
    );

    // Filter out null transactions and return valid ones
    return transactions.filter((tx): tx is ParsedTransactionWithMeta => tx !== null);
  } catch (error) {
    console.error('Error fetching transactions by reference:', error);
    throw new PaymentVerificationError(
      `Failed to fetch transactions: ${error instanceof Error ? error.message : 'Unknown error'}`,
      'FETCH_ERROR'
    );
  }
}

/**
 * Verify a payment transaction
 */
export async function verifyPayment(
  reference: string,
  connection: Connection,
  recipient: string,
  expectedAmount: number,
  config: PaymentVerificationConfig = {}
): Promise<PaymentVerificationResult> {
  const {
    tolerancePercent = 1,
    minConfirmations = 1,
    timeoutMs = 60000
  } = config;

  // Validate inputs
  if (!isValidPublicKey(reference)) {
    return {
      verified: false,
      status: PaymentStatus.FAILED,
      error: 'Invalid reference public key'
    };
  }

  if (!isValidPublicKey(recipient)) {
    return {
      verified: false,
      status: PaymentStatus.FAILED,
      error: 'Invalid recipient public key'
    };
  }

  if (expectedAmount <= 0) {
    return {
      verified: false,
      status: PaymentStatus.FAILED,
      error: 'Expected amount must be greater than 0'
    };
  }

  try {
    const startTime = Date.now();
    
    // Get transactions for the reference
    const transactions = await getTransactionsByReference(reference, connection);
    
    if (transactions.length === 0) {
      return {
        verified: false,
        status: PaymentStatus.PENDING,
        error: 'No transactions found for reference'
      };
    }

    // Check each transaction
    for (const transaction of transactions) {
      // Check if transaction is confirmed
      if (transaction.meta?.err) {
        continue; // Skip failed transactions
      }

      // Check confirmations
      const slot = transaction.slot;
      const currentSlot = await connection.getSlot();
      const confirmations = currentSlot - slot;

      if (confirmations < minConfirmations) {
        continue; // Not enough confirmations yet
      }

      // Extract transfer information
      const transferInfo = extractTransferInfo(transaction);
      if (!transferInfo) {
        continue; // No transfer found in this transaction
      }

      // Validate recipient
      if (!validateRecipient(transferInfo.recipient || '', recipient)) {
        continue; // Wrong recipient
      }

      // Validate amount
      if (!validatePaymentAmount(transferInfo.amount || 0, expectedAmount, tolerancePercent)) {
        return {
          verified: false,
          status: PaymentStatus.FAILED,
          transaction,
          error: `Amount mismatch. Expected: ${expectedAmount} SOL, Actual: ${transferInfo.amount} SOL`
        };
      }

      // Payment verified successfully
      const confirmation: PaymentConfirmation = {
        transactionSignature: transaction.transaction.signatures[0],
        amount: transferInfo.amount || 0,
        recipient: transferInfo.recipient || '',
        sender: transferInfo.sender || '',
        timestamp: new Date(transaction.blockTime ? transaction.blockTime * 1000 : Date.now()),
        blockTime: transaction.blockTime || undefined,
        slot: transaction.slot
      };

      return {
        verified: true,
        status: PaymentStatus.CONFIRMED,
        transaction,
        confirmation
      };
    }

    // Check timeout
    if (Date.now() - startTime > timeoutMs) {
      throw new PaymentTimeoutError();
    }

    return {
      verified: false,
      status: PaymentStatus.PENDING,
      error: 'No valid payment transaction found'
    };

  } catch (error) {
    console.error('Payment verification error:', error);
    
    if (error instanceof PaymentVerificationError) {
      return {
        verified: false,
        status: PaymentStatus.FAILED,
        error: error.message
      };
    }

    return {
      verified: false,
      status: PaymentStatus.FAILED,
      error: `Verification failed: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}

/**
 * Poll for payment confirmation with configurable attempts and interval
 */
export async function pollForConfirmation(
  reference: string,
  connection: Connection,
  recipient: string,
  expectedAmount: number,
  maxAttempts: number = 30,
  interval: number = 2000,
  config: PaymentVerificationConfig = {}
): Promise<PaymentVerificationResult> {
  let lastResult: PaymentVerificationResult = {
    verified: false,
    status: PaymentStatus.PENDING,
    error: 'Payment verification not started'
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      console.log(`Payment verification attempt ${attempt}/${maxAttempts}`);
      
      const result = await verifyPayment(reference, connection, recipient, expectedAmount, config);
      lastResult = result;

      // If payment is confirmed or permanently failed, return immediately
      if (result.verified || result.status === PaymentStatus.FAILED) {
        return result;
      }

      // If this is the last attempt, don't wait
      if (attempt === maxAttempts) {
        break;
      }

      // Wait before next attempt
      await new Promise(resolve => setTimeout(resolve, interval));

    } catch (error) {
      console.error(`Payment verification attempt ${attempt} failed:`, error);
      
      lastResult = {
        verified: false,
        status: PaymentStatus.FAILED,
        error: error instanceof Error ? error.message : 'Unknown verification error'
      };

      // If this is a permanent error, don't retry
      if (error instanceof PaymentVerificationError && 
          ['INVALID_REFERENCE', 'INVALID_RECIPIENT'].includes(error.code)) {
        break;
      }
    }
  }

  // If we've exhausted all attempts, mark as expired
  if (lastResult.status === PaymentStatus.PENDING) {
    lastResult.status = PaymentStatus.EXPIRED;
    lastResult.error = `Payment verification timed out after ${maxAttempts} attempts`;
  }

  return lastResult;
}

/**
 * Monitor payment status with real-time updates
 */
export async function* monitorPayment(
  reference: string,
  connection: Connection,
  recipient: string,
  expectedAmount: number,
  config: PaymentVerificationConfig = {}
): AsyncGenerator<PaymentVerificationResult, void, unknown> {
  const maxAttempts = 30;
  const interval = 2000;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await verifyPayment(reference, connection, recipient, expectedAmount, config);
      
      yield result;

      // If payment is confirmed or permanently failed, stop monitoring
      if (result.verified || result.status === PaymentStatus.FAILED) {
        return;
      }

      // Wait before next check
      if (attempt < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, interval));
      }

    } catch (error) {
      yield {
        verified: false,
        status: PaymentStatus.FAILED,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
      return;
    }
  }

  // Final timeout result
  yield {
    verified: false,
    status: PaymentStatus.EXPIRED,
    error: 'Payment monitoring timed out'
  };
}

/**
 * Quick payment status check (single attempt)
 */
export async function checkPaymentStatus(
  reference: string,
  connection: Connection,
  recipient: string,
  expectedAmount: number,
  config: PaymentVerificationConfig = {}
): Promise<PaymentVerificationResult> {
  return verifyPayment(reference, connection, recipient, expectedAmount, config);
}