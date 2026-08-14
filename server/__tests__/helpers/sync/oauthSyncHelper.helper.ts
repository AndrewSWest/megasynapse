import { storage } from '../../../storage';
import { syncDriveChanges, processChanges, initializeDriveSync } from '../../../services/driveChanges';
import type { ContentSyncService } from '../../../services/contentSyncService';
import { logger } from '../../../utils/logger';

export default async function oauthSync(
  userId: string,
  accessToken: string,
  refreshToken: string | undefined,
  contentSyncService: ContentSyncService
): Promise<void> {
  try {
    const authProvider = await storage.getAuthProvider(userId, 'google');
    
    if (authProvider?.driveStartPageToken) {
      try {
        logger.info(`[OAuth] Syncing changes for reconnected user ${userId}`);
        const result = await syncDriveChanges(userId, accessToken, refreshToken);

        if (result.changes.length > 0) {
          if (!contentSyncService) {
            throw new Error('ContentSyncService not initialized');
          }
          await processChanges(userId, result.changes, contentSyncService);
          logger.info(`[OAuth] Processed ${result.changes.length} changes for user ${userId}`);
        }

        await storage.updateAuthProvider(userId, 'google', {
          driveStartPageToken: result.newStartPageToken,
          lastDriveSyncAt: new Date(),
          lastSyncError: null,
          lastSyncErrorAt: null,
          consecutiveSyncFailures: 0,
        });
      } catch (error: any) {
        const isAuthError =
          error.message === 'GOOGLE_AUTH_EXPIRED' ||
          error.code === 401 ||
          error.status === 401 ||
          !authProvider.driveStartPageToken;

        if (isAuthError) {
          logger.info(`[OAuth] Initializing fresh Drive sync for user ${userId}`);
          await initializeDriveSync(userId, accessToken, refreshToken);

          await storage.updateAuthProvider(userId, 'google', {
            lastSyncError: null,
            lastSyncErrorAt: null,
            consecutiveSyncFailures: 0,
          });
        } else {
          throw error;
        }
      }
    } else {
      logger.info(`[OAuth] Initializing Drive sync for new user ${userId}`);
      await initializeDriveSync(userId, accessToken, refreshToken);

      await storage.updateAuthProvider(userId, 'google', {
        lastSyncError: null,
        lastSyncErrorAt: null,
        consecutiveSyncFailures: 0,
      });
    }
  } catch (error: any) {
    logger.error(`[OAuth] Error during Drive sync for user ${userId}:`, error);
    
    const errorMessage = error.message || 'Failed to sync Drive';
    const authProvider = await storage.getAuthProvider(userId, 'google');
    const consecutiveFailures = (authProvider?.consecutiveSyncFailures || 0) + 1;

    await storage.updateAuthProvider(userId, 'google', {
      lastSyncError: errorMessage,
      lastSyncErrorAt: new Date(),
      consecutiveSyncFailures: consecutiveFailures,
    });
    
    throw error;
  }
}
