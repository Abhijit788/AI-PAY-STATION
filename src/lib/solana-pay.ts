import { PublicKey } from '@solana/web3.js';
import { getSolanaConfig } from '@/config/solana';

/**
 * Solana Pay transfer request parameters
 */
export interface SolanaPayTransferParams {
  recipient: string | PublicKey;
  amount?: number;
  splToken?: string | PublicKey;
  reference?: string | PublicKey | (string | PublicKey)[];
  label?: string;
  message?: string;
  memo?: string;
}

/**
 * Parsed Solana Pay URL parameters
 */
export interface ParsedSolanaPayURL {
  recipient: string;
  amount?: number;
  splToken?: string;
  reference?: string[];
  label?: string;
  message?: string;
  memo?: string;
}

/**
 * Payment request result
 */
export interface PaymentRequestResult {
  url: string;
  reference: string;
}

/**
 * Generate a unique reference using crypto.randomUUID()
 * This reference will be used to track the payment
 */
export function generateReference(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  
  // Fallback for older browsers or Node.js environments
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

/**
 * Validate if a string is a valid Solana public key
 */
export function isValidPublicKey(publicKey: string): boolean {
  try {
    new PublicKey(publicKey);
    return true;
  } catch {
    return false;
  }
}

/**
 * Convert a value to PublicKey if it's a string, otherwise return as is
 */
function toPublicKeyIfString(value: string | PublicKey): PublicKey {
  return typeof value === 'string' ? new PublicKey(value) : value;
}

/**
 * Build a Solana Pay URL according to the official specification
 * https://docs.solanapay.com/spec#transfer-request
 */
export function buildSolanaPayURL(params: SolanaPayTransferParams): string {
  const {
    recipient,
    amount,
    splToken,
    reference,
    label,
    message,
    memo
  } = params;

  // Validate recipient
  if (!recipient) {
    throw new Error('Recipient is required');
  }

  let recipientKey: PublicKey;
  try {
    recipientKey = toPublicKeyIfString(recipient);
  } catch (error) {
    throw new Error('Invalid recipient public key');
  }

  // Start building the URL
  const url = new URL(`solana:${recipientKey.toBase58()}`);

  // Add amount (optional)
  if (amount !== undefined) {
    if (amount <= 0) {
      throw new Error('Amount must be greater than 0');
    }
    url.searchParams.set('amount', amount.toString());
  }

  // Add SPL token (optional)
  if (splToken) {
    try {
      const splTokenKey = toPublicKeyIfString(splToken);
      url.searchParams.set('spl-token', splTokenKey.toBase58());
    } catch (error) {
      throw new Error('Invalid SPL token public key');
    }
  }

  // Add reference (optional, can be single or multiple)
  if (reference) {
    const references = Array.isArray(reference) ? reference : [reference];
    references.forEach((ref) => {
      try {
        const refKey = toPublicKeyIfString(ref);
        url.searchParams.append('reference', refKey.toBase58());
      } catch (error) {
        // If it's not a valid public key, treat it as a string reference
        if (typeof ref === 'string') {
          url.searchParams.append('reference', ref);
        } else {
          throw new Error('Invalid reference');
        }
      }
    });
  }

  // Add label (optional)
  if (label) {
    url.searchParams.set('label', encodeURIComponent(label));
  }

  // Add message (optional)
  if (message) {
    url.searchParams.set('message', encodeURIComponent(message));
  }

  // Add memo (optional)
  if (memo) {
    url.searchParams.set('memo', encodeURIComponent(memo));
  }

  return url.toString();
}

/**
 * Create a payment request with the default recipient from config
 */
export function createPaymentRequest(
  amount: number,
  memo: string,
  options?: {
    label?: string;
    message?: string;
    splToken?: string;
  }
): PaymentRequestResult {
  const config = getSolanaConfig();
  const reference = generateReference();

  // Validate amount
  if (amount <= 0) {
    throw new Error('Payment amount must be greater than 0');
  }

  // Validate recipient from config
  if (!config.recipientWallet || !isValidPublicKey(config.recipientWallet)) {
    throw new Error('Invalid recipient wallet address in configuration');
  }

  const url = buildSolanaPayURL({
    recipient: config.recipientWallet,
    amount,
    reference,
    label: options?.label || 'AI Pay Station',
    message: options?.message || 'Payment for AI services',
    memo: memo,
    splToken: options?.splToken
  });

  return {
    url,
    reference
  };
}

/**
 * Parse a Solana Pay URL for testing and validation
 */
export function parsePaymentURL(url: string): ParsedSolanaPayURL {
  let parsedUrl: URL;
  
  try {
    parsedUrl = new URL(url);
  } catch (error) {
    throw new Error('Invalid URL format');
  }

  // Check if it's a Solana Pay URL
  if (parsedUrl.protocol !== 'solana:') {
    throw new Error('Not a Solana Pay URL (must start with solana:)');
  }

  // Extract recipient from pathname (everything after 'solana:')
  const recipient = parsedUrl.pathname;
  if (!recipient || !isValidPublicKey(recipient)) {
    throw new Error('Invalid recipient public key in URL');
  }

  // Parse query parameters
  const searchParams = parsedUrl.searchParams;
  
  const result: ParsedSolanaPayURL = {
    recipient
  };

  // Parse amount
  const amountParam = searchParams.get('amount');
  if (amountParam) {
    const amount = parseFloat(amountParam);
    if (isNaN(amount) || amount <= 0) {
      throw new Error('Invalid amount parameter');
    }
    result.amount = amount;
  }

  // Parse SPL token
  const splTokenParam = searchParams.get('spl-token');
  if (splTokenParam && !isValidPublicKey(splTokenParam)) {
    throw new Error('Invalid SPL token public key');
  }
  if (splTokenParam) {
    result.splToken = splTokenParam;
  }

  // Parse references (can be multiple)
  const references = searchParams.getAll('reference');
  if (references.length > 0) {
    result.reference = references;
  }

  // Parse label
  const labelParam = searchParams.get('label');
  if (labelParam) {
    result.label = decodeURIComponent(labelParam);
  }

  // Parse message
  const messageParam = searchParams.get('message');
  if (messageParam) {
    result.message = decodeURIComponent(messageParam);
  }

  // Parse memo
  const memoParam = searchParams.get('memo');
  if (memoParam) {
    result.memo = decodeURIComponent(memoParam);
  }

  return result;
}

/**
 * Validate a Solana Pay URL
 */
export function validateSolanaPayURL(url: string): { valid: boolean; error?: string } {
  try {
    parsePaymentURL(url);
    return { valid: true };
  } catch (error) {
    return { 
      valid: false, 
      error: error instanceof Error ? error.message : 'Unknown validation error'
    };
  }
}

/**
 * Create a QR-friendly payment URL (shorter version)
 */
export function createQRPaymentRequest(
  amount: number,
  memo: string
): PaymentRequestResult {
  const config = getSolanaConfig();
  const reference = generateReference();

  // Create a minimal URL for QR codes (shorter is better)
  const url = buildSolanaPayURL({
    recipient: config.recipientWallet,
    amount,
    reference,
    memo
    // Omit label and message for shorter QR codes
  });

  return {
    url,
    reference
  };
}

/**
 * Extract reference from a Solana Pay URL
 */
export function extractReferenceFromURL(url: string): string[] {
  try {
    const parsed = parsePaymentURL(url);
    return parsed.reference || [];
  } catch (error) {
    throw new Error(`Failed to extract reference: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Convert SOL amount to lamports (smallest unit)
 */
export function solToLamports(sol: number): number {
  return Math.round(sol * 1e9); // 1 SOL = 1,000,000,000 lamports
}

/**
 * Convert lamports to SOL
 */
export function lamportsToSol(lamports: number): number {
  return lamports / 1e9;
}

/**
 * Format SOL amount for display
 */
export function formatSOL(amount: number, decimals: number = 4): string {
  return amount.toFixed(decimals) + ' SOL';
}