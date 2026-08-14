import { AlertCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useSyncNotification } from '@/contexts/SyncNotificationContext';

export function SyncStatusBadge() {
  const { showBadge, consecutiveFailures, errorMessage } = useSyncNotification();

  if (!showBadge) {
    return null;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge 
          variant="destructive" 
          className="gap-1 cursor-help"
          data-testid="sync-status-badge"
        >
          <AlertCircle className="h-3 w-3" />
          <span>Sync Issue</span>
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs">
        <p className="font-medium">Google Drive sync has failed {consecutiveFailures} times</p>
        {errorMessage && (
          <p className="text-sm text-muted-foreground mt-1">{errorMessage}</p>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
