/**
 * Payment-related types and interfaces
 */

/**
 * Payment status enumeration
 */
export enum PaymentStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  FAILED = 'FAILED',
  EXPIRED = 'EXPIRED'
}

/**
 * Payment request interface
 */
export interface PaymentRequest {
  amount: number;
  reference: string;
  recipient: string;
  memo?: string;
}

/**
 * Extended payment request with additional metadata
 */
export interface PaymentRequestWithStatus extends PaymentRequest {
  id: string;
  status: PaymentStatus;
  createdAt: Date;
  updatedAt: Date;
  transactionSignature?: string;
  expiresAt?: Date;
}

/**
 * AI-related types and interfaces
 */

/**
 * AI request interface
 */
export interface AIRequest {
  prompt: string;
  model: string;
  sessionId: string;
}

/**
 * AI response interface
 */
export interface AIResponse {
  content: string;
  tokens: number;
  timestamp: Date;
}

/**
 * Extended AI request with additional options
 */
export interface AIRequestWithOptions extends AIRequest {
  id: string;
  maxTokens?: number;
  temperature?: number;
  userId?: string;
  paymentRequired: boolean;
  cost?: number;
}

/**
 * Extended AI response with request reference
 */
export interface AIResponseWithMetadata extends AIResponse {
  id: string;
  requestId: string;
  model: string;
  cost: number;
  processingTime: number;
  success: boolean;
  error?: string;
}

/**
 * Session and user-related types
 */

/**
 * User session interface
 */
export interface UserSession {
  walletAddress: string;
  payments: PaymentRequest[];
  createdAt: Date;
}

/**
 * Extended user session with additional tracking
 */
export interface ExtendedUserSession extends UserSession {
  id: string;
  aiRequests: AIRequest[];
  totalSpent: number;
  lastActivity: Date;
  isActive: boolean;
}

/**
 * Transaction-related types
 */

/**
 * Solana transaction result
 */
export interface TransactionResult {
  signature: string;
  success: boolean;
  error?: string;
  confirmationStatus?: string;
  slot?: number;
}

/**
 * Payment confirmation details
 */
export interface PaymentConfirmation {
  transactionSignature: string;
  amount: number;
  recipient: string;
  sender: string;
  timestamp: Date;
  blockTime?: number;
  slot: number;
}

/**
 * API response types
 */

/**
 * Generic API response wrapper
 */
export interface APIResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  timestamp: Date;
}

/**
 * Payment API response
 */
export interface PaymentAPIResponse extends APIResponse<PaymentRequestWithStatus> {
  qrCode?: string;
  paymentUrl?: string;
}

/**
 * AI API response
 */
export interface AIAPIResponse extends APIResponse<AIResponseWithMetadata> {
  remainingCredits?: number;
  rateLimitRemaining?: number;
}

/**
 * Utility types
 */

/**
 * Configuration for AI models
 */
export interface AIModelConfig {
  name: string;
  displayName: string;
  costPerToken: number;
  maxTokens: number;
  available: boolean;
  description?: string;
}

/**
 * Wallet connection state
 */
export interface WalletState {
  connected: boolean;
  connecting: boolean;
  publicKey: string | null;
  balance?: number;
}

/**
 * Application configuration
 */
export interface AppConfig {
  supportedTokens: string[];
  defaultPaymentExpiry: number; // in minutes
  minPaymentAmount: number;
  maxPaymentAmount: number;
  aiModels: AIModelConfig[];
}

/**
 * Error types
 */
export interface PaymentError {
  code: string;
  message: string;
  details?: any;
}

export interface AIError {
  code: string;
  message: string;
  retryable: boolean;
  details?: any;
}

/**
 * Event types for real-time updates
 */
export interface PaymentEvent {
  type: 'payment_created' | 'payment_confirmed' | 'payment_failed' | 'payment_expired';
  paymentId: string;
  data: PaymentRequestWithStatus;
  timestamp: Date;
}

export interface AIEvent {
  type: 'ai_request_started' | 'ai_response_received' | 'ai_request_failed';
  requestId: string;
  sessionId: string;
  data: AIRequestWithOptions | AIResponseWithMetadata;
  timestamp: Date;
}

/**
 * Type guards
 */
export function isPaymentRequest(obj: any): obj is PaymentRequest {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    typeof obj.amount === 'number' &&
    typeof obj.reference === 'string' &&
    typeof obj.recipient === 'string'
  );
}

export function isAIRequest(obj: any): obj is AIRequest {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    typeof obj.prompt === 'string' &&
    typeof obj.model === 'string' &&
    typeof obj.sessionId === 'string'
  );
}

export function isUserSession(obj: any): obj is UserSession {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    typeof obj.walletAddress === 'string' &&
    Array.isArray(obj.payments) &&
    obj.createdAt instanceof Date
  );
}