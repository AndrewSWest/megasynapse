import { useQuery } from '@tanstack/react-query';
import { useAuth } from './useAuth';

export interface SyncStatus {
  lastSyncAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  consecutiveFailures: number;
  hasPersistentError: boolean;
  errorType: string | null;
  errorMessage: string | null;
  isRetryable: boolean | null;
  nextRetryAt: string | null;
}

/**
 * Hook to fetch Google Drive sync status with background polling
 * Uses stale-while-revalidate pattern for optimal UX
 */
export function useSyncStatus() {
  const { isAuthenticated } = useAuth();

  return useQuery<SyncStatus>({
    queryKey: ['/api/auth/google/sync-status'],
    enabled: isAuthenticated,
    // Poll every 60 seconds for sync status updates
    refetchInterval: 60 * 1000,
    // Keep previous data while fetching (stale-while-revalidate)
    placeholderData: (previousData) => previousData,
    // Retry on failure (network issues)
    retry: 3,
    // Cache for 30 seconds
    staleTime: 30 * 1000,
  });
}
