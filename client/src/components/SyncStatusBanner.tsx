import { AlertCircle, X, Clock, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSyncNotification } from '@/contexts/SyncNotificationContext';
import { formatDistanceToNow } from 'date-fns';

export function SyncStatusBanner() {
  const { 
    showBanner, 
    errorMessage, 
    errorType,
    lastSyncAt, 
    nextRetryAt,
    isRetryable,
    dismissNotification 
  } = useSyncNotification();

  if (!showBanner) {
    return null;
  }

  const isAuthError = errorType === 'AUTH_EXPIRED';

  return (
    <Alert 
      variant={isAuthError ? 'default' : 'destructive'} 
      className="mb-4 relative"
      data-testid="sync-status-banner"
    >
      <AlertCircle className="h-4 w-4" />
      <AlertTitle className="flex items-center justify-between pr-8">
        <span>Google Drive Sync Issue</span>
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-2 right-2 h-6 w-6"
          onClick={dismissNotification}
          data-testid="banner-dismiss-button"
        >
          <X className="h-4 w-4" />
        </Button>
      </AlertTitle>
      <AlertDescription className="space-y-2">
        <p>{errorMessage}</p>
        
        <div className="flex flex-wrap gap-4 text-sm text-muted-foreground mt-2">
          {lastSyncAt && (
            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              <span>Last sync: {formatDistanceToNow(new Date(lastSyncAt), { addSuffix: true })}</span>
            </div>
          )}
          
          {isRetryable && nextRetryAt && (
            <div className="flex items-center gap-1.5">
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Next retry: {formatDistanceToNow(new Date(nextRetryAt), { addSuffix: true })}</span>
            </div>
          )}
        </div>

        {isAuthError && (
          <Button 
            variant="outline" 
            size="sm" 
            className="mt-3"
            onClick={() => window.location.href = '/api/auth/google/drive'}
            data-testid="banner-reconnect-button"
          >
            Reconnect Google Drive
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
