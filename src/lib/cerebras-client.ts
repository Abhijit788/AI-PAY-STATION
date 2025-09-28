/**
 * Cerebras AI Client with streaming support
 */

// Constants
export const CEREBRAS_BASE_URL = 'https://api.cerebras.ai/v1';

// Default models
export const CEREBRAS_MODELS = {
  LLAMA_8B: 'llama3.1-8b',
  LLAMA_70B: 'llama3.1-70b',
} as const;

// Types
export interface CerebrasMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CerebrasStreamRequest {
  model: string;
  messages: CerebrasMessage[];
  stream: boolean;
  max_tokens?: number;
  temperature?: number;
  top_p?: number;
  stop?: string[];
}

export interface CerebrasStreamChunk {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: {
      role?: string;
      content?: string;
    };
    finish_reason?: string | null;
  }>;
}

export interface CerebrasStreamResponse {
  content: string;
  finished: boolean;
  finishReason?: string;
  totalTokens?: number;
}

export interface CerebrasErrorResponse {
  error: {
    message: string;
    type: string;
    code?: string;
  };
}

// Error Classes
export class CerebrasError extends Error {
  public readonly code?: string;
  public readonly type?: string;
  public readonly statusCode?: number;

  constructor(message: string, code?: string, type?: string, statusCode?: number) {
    super(message);
    this.name = 'CerebrasError';
    this.code = code;
    this.type = type;
    this.statusCode = statusCode;
  }
}

export class RateLimitError extends CerebrasError {
  public readonly retryAfter?: number;

  constructor(message: string, retryAfter?: number) {
    super(message, 'rate_limit_exceeded', 'rate_limit_error', 429);
    this.name = 'RateLimitError';
    this.retryAfter = retryAfter;
  }
}

export class AuthError extends CerebrasError {
  constructor(message: string) {
    super(message, 'invalid_api_key', 'authentication_error', 401);
    this.name = 'AuthError';
  }
}

// Utility functions
function parseSSELine(line: string): CerebrasStreamChunk | null {
  if (!line.startsWith('data: ')) {
    return null;
  }

  const data = line.slice(6).trim();
  
  if (data === '[DONE]') {
    return null;
  }

  try {
    return JSON.parse(data) as CerebrasStreamChunk;
  } catch (error) {
    console.warn('Failed to parse SSE data:', data);
    return null;
  }
}

function getApiKey(): string {
  const apiKey = process.env.CEREBERES_API_KEY;
  if (!apiKey) {
    throw new AuthError('CEREBERES_API_KEY environment variable is not set');
  }
  return apiKey;
}

async function handleErrorResponse(response: Response): Promise<never> {
  let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
  let errorCode: string | undefined;
  let errorType: string | undefined;

  try {
    const errorData: CerebrasErrorResponse = await response.json();
    errorMessage = errorData.error.message || errorMessage;
    errorCode = errorData.error.code;
    errorType = errorData.error.type;
  } catch {
    // If we can't parse the error response, use the default message
  }

  // Handle specific error types
  switch (response.status) {
    case 401:
      throw new AuthError(errorMessage);
    case 429:
      const retryAfter = response.headers.get('retry-after');
      throw new RateLimitError(errorMessage, retryAfter ? parseInt(retryAfter) : undefined);
    default:
      throw new CerebrasError(errorMessage, errorCode, errorType, response.status);
  }
}

// Exponential backoff utility
async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  baseDelay: number = 1000
): Promise<T> {
  let lastError: Error;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;

      // Don't retry on auth errors
      if (error instanceof AuthError) {
        throw error;
      }

      // Don't retry on the last attempt
      if (attempt === maxRetries) {
        break;
      }

      // Calculate delay with exponential backoff
      let delay = baseDelay * Math.pow(2, attempt);

      // For rate limit errors, use the retry-after header if available
      if (error instanceof RateLimitError && error.retryAfter) {
        delay = error.retryAfter * 1000;
      }

      // Add jitter to prevent thundering herd
      delay += Math.random() * 1000;

      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.warn(`Attempt ${attempt + 1} failed, retrying in ${delay}ms:`, errorMessage);
      await sleep(delay);
    }
  }

  throw lastError!;
}

// Main streaming function
export async function* streamChat(
  prompt: string,
  model: string = CEREBRAS_MODELS.LLAMA_8B,
  options?: {
    maxTokens?: number;
    temperature?: number;
    topP?: number;
    stop?: string[];
    systemMessage?: string;
    maxRetries?: number;
  }
): AsyncGenerator<CerebrasStreamResponse, void, unknown> {
  const apiKey = getApiKey();
  
  const messages: CerebrasMessage[] = [];
  
  // Add system message if provided
  if (options?.systemMessage) {
    messages.push({
      role: 'system',
      content: options.systemMessage
    });
  }
  
  // Add user prompt
  messages.push({
    role: 'user',
    content: prompt
  });

  const requestBody: CerebrasStreamRequest = {
    model,
    messages,
    stream: true,
    max_tokens: options?.maxTokens || 1024,
    temperature: options?.temperature || 0.7,
    top_p: options?.topP || 0.9,
    stop: options?.stop
  };

  const makeRequest = async (): Promise<Response> => {
    const response = await fetch(`${CEREBRAS_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      await handleErrorResponse(response);
    }

    return response;
  };

  const response = await withRetry(makeRequest, options?.maxRetries || 3);

  if (!response.body) {
    throw new CerebrasError('No response body received');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let totalContent = '';
  let totalTokens = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      // Decode the chunk and add to buffer
      buffer += decoder.decode(value, { stream: true });

      // Process complete lines
      const lines = buffer.split('\n');
      buffer = lines.pop() || ''; // Keep the last incomplete line in buffer

      for (const line of lines) {
        if (line.trim() === '') continue;

        const chunk = parseSSELine(line.trim());
        if (!chunk) continue;

        const choice = chunk.choices[0];
        if (!choice) continue;

        const content = choice.delta.content || '';
        totalContent += content;

        // Estimate token count (rough approximation)
        if (content) {
          totalTokens += Math.ceil(content.split(/\s+/).length * 0.75);
        }

        yield {
          content,
          finished: choice.finish_reason !== null,
          finishReason: choice.finish_reason || undefined,
          totalTokens: totalTokens
        };

        // If finished, break out of the loop
        if (choice.finish_reason) {
          return;
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// Non-streaming chat function for simpler use cases
export async function chat(
  prompt: string,
  model: string = CEREBRAS_MODELS.LLAMA_8B,
  options?: {
    maxTokens?: number;
    temperature?: number;
    topP?: number;
    stop?: string[];
    systemMessage?: string;
    maxRetries?: number;
  }
): Promise<{ content: string; totalTokens: number }> {
  let fullContent = '';
  let totalTokens = 0;

  for await (const chunk of streamChat(prompt, model, options)) {
    fullContent += chunk.content;
    totalTokens = chunk.totalTokens || 0;
  }

  return {
    content: fullContent,
    totalTokens
  };
}

// Health check function
export async function healthCheck(): Promise<boolean> {
  try {
    const apiKey = getApiKey();
    
    const response = await fetch(`${CEREBRAS_BASE_URL}/models`, {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
      },
    });

    return response.ok;
  } catch {
    return false;
  }
}

// List available models
export async function listModels(): Promise<string[]> {
  const apiKey = getApiKey();
  
  const response = await fetch(`${CEREBRAS_BASE_URL}/models`, {
    headers: {
      'Authorization': `Bearer ${apiKey}`,
    },
  });

  if (!response.ok) {
    await handleErrorResponse(response);
  }

  const data = await response.json();
  return data.data?.map((model: any) => model.id) || [];
}