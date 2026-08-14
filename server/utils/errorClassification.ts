/**
 * Error classification utilities for Google Drive API errors
 * Checks error.response?.status, error.code, and error.status in order of precedence
 */

export type DriveErrorType = 
  | 'GOOGLE_AUTH_EXPIRED'
  | 'PERMISSION_DENIED'
  | 'DOCUMENT_NOT_FOUND'
  | 'TOKEN_EXPIRED'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'UNKNOWN_ERROR';

export interface ClassifiedError {
  type: DriveErrorType;
  statusCode: number | null;
  shouldRetry: boolean;
  requiresFullResync: boolean;
}

/**
 * Extract HTTP status code from error object
 * Checks error.response?.status first, then error.code, then error.status
 */
export function getErrorStatusCode(error: any): number | null {
  // Check error.response?.status first (Axios-style errors)
  if (error.response?.status !== undefined) {
    return error.response.status;
  }
  
  // Check error.code (Google API errors)
  if (typeof error.code === 'number') {
    return error.code;
  }
  
  // Check error.status (other HTTP errors)
  if (typeof error.status === 'number') {
    return error.status;
  }
  
  return null;
}

/**
 * Classify Drive API error based on status code
 */
export function classifyDriveError(error: any): ClassifiedError {
  const statusCode = getErrorStatusCode(error);
  
  if (statusCode === null) {
    return {
      type: 'UNKNOWN_ERROR',
      statusCode: null,
      shouldRetry: false,
      requiresFullResync: false,
    };
  }
  
  // 401: Authentication expired
  if (statusCode === 401) {
    return {
      type: 'GOOGLE_AUTH_EXPIRED',
      statusCode,
      shouldRetry: false,
      requiresFullResync: false,
    };
  }
  
  // 403: Permission denied
  if (statusCode === 403) {
    return {
      type: 'PERMISSION_DENIED',
      statusCode,
      shouldRetry: false,
      requiresFullResync: false,
    };
  }
  
  // 404: Document not found
  if (statusCode === 404) {
    return {
      type: 'DOCUMENT_NOT_FOUND',
      statusCode,
      shouldRetry: false,
      requiresFullResync: false,
    };
  }
  
  // 410: Token expired - requires full resync
  if (statusCode === 410) {
    return {
      type: 'TOKEN_EXPIRED',
      statusCode,
      shouldRetry: false,
      requiresFullResync: true,
    };
  }
  
  // 429: Rate limited - should retry with backoff
  if (statusCode === 429) {
    return {
      type: 'RATE_LIMITED',
      statusCode,
      shouldRetry: true,
      requiresFullResync: false,
    };
  }
  
  // 5xx: Server error - should retry with backoff
  if (statusCode >= 500 && statusCode < 600) {
    return {
      type: 'SERVER_ERROR',
      statusCode,
      shouldRetry: true,
      requiresFullResync: false,
    };
  }
  
  // Other errors
  return {
    type: 'UNKNOWN_ERROR',
    statusCode,
    shouldRetry: false,
    requiresFullResync: false,
  };
}

/**
 * Check if error should be retried with exponential backoff
 */
export function shouldRetryError(error: any): boolean {
  const classified = classifyDriveError(error);
  return classified.shouldRetry;
}

/**
 * Check if error requires full resync
 */
export function requiresFullResync(error: any): boolean {
  const classified = classifyDriveError(error);
  return classified.requiresFullResync;
}

/**
 * Check if error is an auth error
 */
export function isAuthError(error: any): boolean {
  const classified = classifyDriveError(error);
  return classified.type === 'GOOGLE_AUTH_EXPIRED';
}
