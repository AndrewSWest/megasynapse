import { storage } from '../../../storage';
import { syncDriveChanges, processChanges } from '../../../services/driveChanges';
import type { ContentSyncService } from '../../../services/contentSyncService';
import { logger } from '../../../utils/logger';

export default async function webhookHandler(
  userId: string,
  accessToken: string,
  refreshToken: string | undefined,
  contentSyncService: ContentSyncService
): Promise<void> {
  const result = await syncDriveChanges(userId, accessToken, refreshToken);

  if (result.changes.length > 0) {
    logger.info(`[DriveWebhook] Found ${result.changes.length} changes, processing...`);
    if (!contentSyncService) {
      throw new Error('ContentSyncService not initialized');
    }
    await processChanges(userId, result.changes, contentSyncService);
    logger.info(`[DriveWebhook] Successfully processed ${result.changes.length} changes for user ${userId}`);
  } else {
    logger.info(`[DriveWebhook] No changes found for user ${userId}`);
  }

  await storage.updateAuthProvider(userId, 'google', {
    driveStartPageToken: result.newStartPageToken,
    lastDriveSyncAt: new Date(),
  });
}
