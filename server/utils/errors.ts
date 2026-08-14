import { logger } from "./logger";

export type ErrorCode =
  | "USAGE_LIMIT_REACHED"
  | "STRIPE_NOT_CONFIGURED"
  | "WEBHOOK_SECRET_NOT_CONFIGURED"
  | "PLAN_NOT_AVAILABLE"
  | "PLAN_SOLD_OUT"
  | "SUBSCRIPTION_NOT_FOUND"
  | "INVALID_SIGNATURE"
  | "COMPLIMENTARY_ACCESS"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "TRANSIENT_ERROR"
  | "INTERNAL_ERROR";

export interface AppError {
  code: ErrorCode;
  message: string;
  userMessage: string;
  statusCode: number;
  isTransient: boolean;
  context?: Record<string, unknown>;
}

export type Result<T, E = AppError> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

const ERROR_DEFAULTS: Record<ErrorCode, { statusCode: number; userMessage: string; isTransient: boolean }> = {
  USAGE_LIMIT_REACHED: {
    statusCode: 402,
    userMessage: "You've reached your usage limit. Please upgrade your plan to continue.",
    isTransient: false,
  },
  STRIPE_NOT_CONFIGURED: {
    statusCode: 503,
    userMessage: "Payment system is temporarily unavailable. Please try again later.",
    isTransient: false,
  },
  WEBHOOK_SECRET_NOT_CONFIGURED: {
    statusCode: 500,
    userMessage: "Payment system configuration error. Please contact support.",
    isTransient: false,
  },
  PLAN_NOT_AVAILABLE: {
    statusCode: 400,
    userMessage: "This plan is not currently available.",
    isTransient: false,
  },
  PLAN_SOLD_OUT: {
    statusCode: 400,
    userMessage: "This plan has reached its capacity. Please choose a different plan.",
    isTransient: false,
  },
  SUBSCRIPTION_NOT_FOUND: {
    statusCode: 404,
    userMessage: "Subscription not found.",
    isTransient: false,
  },
  INVALID_SIGNATURE: {
    statusCode: 400,
    userMessage: "Invalid request signature.",
    isTransient: false,
  },
  COMPLIMENTARY_ACCESS: {
    statusCode: 400,
    userMessage: "You already have complimentary access to this service.",
    isTransient: false,
  },
  VALIDATION_ERROR: {
    statusCode: 400,
    userMessage: "Invalid request data.",
    isTransient: false,
  },
  UNAUTHORIZED: {
    statusCode: 401,
    userMessage: "Please sign in to continue.",
    isTransient: false,
  },
  RATE_LIMITED: {
    statusCode: 429,
    userMessage: "Too many requests. Please try again in a moment.",
    isTransient: true,
  },
  TRANSIENT_ERROR: {
    statusCode: 503,
    userMessage: "Service temporarily unavailable. Please try again.",
    isTransient: true,
  },
  INTERNAL_ERROR: {
    statusCode: 500,
    userMessage: "An unexpected error occurred. Please try again later.",
    isTransient: false,
  },
};

export function createAppError(
  code: ErrorCode,
  message: string,
  options: {
    userMessage?: string;
    statusCode?: number;
    isTransient?: boolean;
    context?: Record<string, unknown>;
  } = {}
): AppError {
  const defaultConfig = ERROR_DEFAULTS[code];
  return {
    code,
    message,
    userMessage: options.userMessage ?? defaultConfig.userMessage,
    statusCode: options.statusCode ?? defaultConfig.statusCode,
    isTransient: options.isTransient ?? defaultConfig.isTransient,
    context: options.context,
  };
}

export function isStripeTransientError(error: unknown): boolean {
  if (error instanceof Error) {
    const stripeError = error as { type?: string; code?: string };
    const transientTypes = ["StripeConnectionError", "StripeAPIError"];
    const transientCodes = ["rate_limit", "lock_timeout", "api_error"];
    return (
      transientTypes.includes(stripeError.type ?? "") ||
      transientCodes.includes(stripeError.code ?? "")
    );
  }
  return false;
}

export function wrapStripeError(error: unknown, context?: Record<string, unknown>): AppError {
  if (isStripeTransientError(error)) {
    return createAppError("TRANSIENT_ERROR", String(error), {
      isTransient: true,
      context,
    });
  }

  const stripeError = error as { code?: string; message?: string; type?: string };

  if (stripeError.code === "resource_missing") {
    return createAppError("SUBSCRIPTION_NOT_FOUND", stripeError.message ?? "Resource not found", {
      context,
    });
  }

  return createAppError("INTERNAL_ERROR", stripeError.message ?? String(error), {
    context: { ...context, stripeCode: stripeError.code, stripeType: stripeError.type },
  });
}

export function logAppError(
  error: AppError,
  correlationId?: string,
  additionalContext?: Record<string, unknown>
): void {
  const logData = {
    code: error.code,
    message: error.message,
    statusCode: error.statusCode,
    isTransient: error.isTransient,
    correlationId,
    ...error.context,
    ...additionalContext,
  };

  if (error.statusCode >= 500) {
    logger.error(`[Error] ${error.code}: ${error.message}`, logData);
  } else {
    logger.warn(`[Error] ${error.code}: ${error.message}`, logData);
  }
}

export class UsageLimitError extends Error {
  code = 'USAGE_LIMIT_REACHED' as const;
  remainingCents: number;
  limitCents: number;
  constructor(remainingCents: number, limitCents: number) {
    super(`Token usage limit reached: used ${limitCents - remainingCents} of ${limitCents} cents`);
    this.remainingCents = remainingCents;
    this.limitCents = limitCents;
  }

  toAppError(): AppError {
    return createAppError("USAGE_LIMIT_REACHED", this.message, {
      context: { remainingCents: this.remainingCents, limitCents: this.limitCents },
    });
  }
}

export class TimeoutError extends Error {
  code = 'TRANSIENT_ERROR' as const;
  timeoutMs: number;
  operation: string;

  constructor(operation: string, timeoutMs: number) {
    super(`Operation "${operation}" timed out after ${timeoutMs}ms`);
    this.operation = operation;
    this.timeoutMs = timeoutMs;
  }

  toAppError(): AppError {
    return createAppError("TRANSIENT_ERROR", this.message, {
      isTransient: true,
      context: { operation: this.operation, timeoutMs: this.timeoutMs },
    });
  }
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  operation: string
): Promise<T> {
  let timeoutId: NodeJS.Timeout | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new TimeoutError(operation, timeoutMs));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([promise, timeoutPromise]);
    return result;
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    shouldRetry?: (error: unknown) => boolean;
  } = {}
): Promise<T> {
  const {
    maxRetries = 3,
    baseDelayMs = 100,
    maxDelayMs = 5000,
    shouldRetry = (error: unknown) => {
      if (error instanceof Error) {
        const appError = error as { code?: string; isTransient?: boolean };
        return appError.isTransient === true || isStripeTransientError(error);
      }
      return false;
    },
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      if (attempt === maxRetries || !shouldRetry(error)) {
        throw error;
      }

      const delayMs = Math.min(baseDelayMs * Math.pow(2, attempt), maxDelayMs);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}
