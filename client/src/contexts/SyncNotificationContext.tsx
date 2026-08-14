import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useSyncStatus } from '@/hooks/useSyncStatus';
import { useToast } from '@/hooks/use-toast';

interface SyncNotificationContextValue {
  // Sync status data
  consecutiveFailures: number;
  errorMessage: string | null;
  errorType: string | null;
  lastSyncAt: string | null;
  nextRetryAt: string | null;
  isRetryable: boolean;
  
  // UI state
  showBadge: boolean;
  showBanner: boolean;
  isDismissed: boolean;
  
  // Actions
  dismissNotification: () => void;
}

const SyncNotificationContext = createContext<SyncNotificationContextValue | null>(null);

export function SyncNotificationProvider({ children }: { children: React.ReactNode }) {
  const { data: syncStatus, isError } = useSyncStatus();
  const { toast } = useToast();
  const [isDismissed, setIsDismissed] = useState(false);
  const [lastToastErrorType, setLastToastErrorType] = useState<string | null>(null);

  const consecutiveFailures = syncStatus?.consecutiveFailures || 0;
  const hasPersistentError = syncStatus?.hasPersistentError || false;
  const errorMessage = syncStatus?.errorMessage || null;
  const errorType = syncStatus?.errorType || null;

  // Tiered alert thresholds
  const showBadge = consecutiveFailures >= 2 && !isDismissed;
  const showBanner = consecutiveFailures >= 3 && !isDismissed;

  // Show toast for new persistent errors (3+ failures)
  useEffect(() => {
    if (hasPersistentError && errorType && errorMessage) {
      // Only show toast if it's a new error type (not already shown)
      if (errorType !== lastToastErrorType) {
        toast({
          title: 'Sync Issue Detected',
          description: errorMessage,
          variant: errorType === 'AUTH_EXPIRED' ? 'default' : 'destructive',
          duration: 8000,
        });
        setLastToastErrorType(errorType);
      }
    } else if (!hasPersistentError) {
      // Clear toast state when error is resolved
      setLastToastErrorType(null);
      setIsDismissed(false);
    }
  }, [hasPersistentError, errorType, errorMessage, lastToastErrorType, toast]);

  const dismissNotification = useCallback(() => {
    setIsDismissed(true);
    // Store dismissal in localStorage with current error type
    // Will be shown again if error type changes
    if (errorType) {
      localStorage.setItem('sync-notification-dismissed', errorType);
    }
  }, [errorType]);

  // Check if current error was previously dismissed
  useEffect(() => {
    if (errorType) {
      const dismissedType = localStorage.getItem('sync-notification-dismissed');
      if (dismissedType === errorType) {
        setIsDismissed(true);
      } else {
        setIsDismissed(false);
        localStorage.removeItem('sync-notification-dismissed');
      }
    }
  }, [errorType]);

  return (
    <SyncNotificationContext.Provider
      value={{
        consecutiveFailures,
        errorMessage,
        errorType,
        lastSyncAt: syncStatus?.lastSyncAt || null,
        nextRetryAt: syncStatus?.nextRetryAt || null,
        isRetryable: syncStatus?.isRetryable || false,
        showBadge,
        showBanner,
        isDismissed,
        dismissNotification,
      }}
    >
      {children}
    </SyncNotificationContext.Provider>
  );
}

export function useSyncNotification() {
  const context = useContext(SyncNotificationContext);
  if (!context) {
    throw new Error('useSyncNotification must be used within SyncNotificationProvider');
  }
  return context;
}
