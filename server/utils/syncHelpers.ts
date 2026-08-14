/**
 * Classify sync errors into user-friendly messages
 */
export function getUserFriendlyErrorMessage(errorMessage: string | null): {
  type: string;
  message: string;
  retryable: boolean;
} {
  if (!errorMessage) {
    return {
      type: 'UNKNOWN',
      message: 'An unexpected error occurred. Please email support@megasynapse.com if this persists.',
      retryable: true,
    };
  }

  // Auth errors
  if (errorMessage.includes('GOOGLE_AUTH_EXPIRED') || errorMessage.includes('401')) {
    return {
      type: 'AUTH_EXPIRED',
      message: 'Your Google Drive connection has expired. Please reconnect to continue syncing your documents.',
      retryable: false,
    };
  }

  // Permission errors
  if (errorMessage.includes('PERMISSION_DENIED') || errorMessage.includes('403') || errorMessage.includes('insufficient')) {
    return {
      type: 'PERMISSION_DENIED',
      message: 'MegaSynapse does not have permission to access some documents. Please check your Google Drive sharing settings.',
      retryable: false,
    };
  }

  // Rate limiting
  if (errorMessage.includes('RATE_LIMITED') || errorMessage.includes('429') || errorMessage.includes('rate limit')) {
    return {
      type: 'RATE_LIMITED',
      message: 'Google Drive API rate limit reached. Syncing will automatically resume shortly.',
      retryable: true,
    };
  }

  // Quota exceeded
  if (errorMessage.includes('QUOTA_EXCEEDED') || errorMessage.includes('quota')) {
    return {
      type: 'QUOTA_EXCEEDED',
      message: 'Google Drive API quota exceeded. Syncing will resume when quota resets (usually within 24 hours).',
      retryable: true,
    };
  }

  // Network errors
  if (errorMessage.includes('NETWORK_ERROR') || errorMessage.includes('ENOTFOUND') || errorMessage.includes('ETIMEDOUT')) {
    return {
      type: 'NETWORK_ERROR',
      message: 'Network connection issue. Syncing will automatically retry when connection is restored.',
      retryable: true,
    };
  }

  // Server errors (Google's side)
  if (errorMessage.includes('SERVER_ERROR') || errorMessage.includes('500') || errorMessage.includes('503')) {
    return {
      type: 'SERVER_ERROR',
      message: 'Google Drive is experiencing issues. Syncing will automatically retry shortly.',
      retryable: true,
    };
  }

  // Document not found
  if (errorMessage.includes('DOCUMENT_NOT_FOUND') || errorMessage.includes('404')) {
    return {
      type: 'DOCUMENT_NOT_FOUND',
      message: 'Some documents were deleted or moved in Google Drive. Please relink them if needed.',
      retryable: false,
    };
  }

  // Default fallback
  return {
    type: 'UNKNOWN',
    message: 'An unexpected error occurred. Please email support@megasynapse.com if this persists.',
    retryable: true,
  };
}

/**
 * Calculate next retry time based on sync failure patterns
 */
export function calculateNextRetryTime(
  lastSyncAt: Date | null,
  lastErrorAt: Date | null,
  consecutiveFailures: number,
  isRetryable: boolean
): Date | null {
  if (!isRetryable || !lastErrorAt) {
    return null; // Non-retryable errors or no error
  }

  // For active users (synced recently), retry every 10 minutes
  // For inactive users, retry every 24 hours
  const now = new Date();
  const hoursSinceLastSync = lastSyncAt 
    ? (now.getTime() - new Date(lastSyncAt).getTime()) / (1000 * 60 * 60)
    : 99;

  const isActiveUser = hoursSinceLastSync < 1;
  const retryIntervalMs = isActiveUser 
    ? 10 * 60 * 1000  // 10 minutes for active users
    : 24 * 60 * 60 * 1000; // 24 hours for inactive users

  return new Date(new Date(lastErrorAt).getTime() + retryIntervalMs);
}
