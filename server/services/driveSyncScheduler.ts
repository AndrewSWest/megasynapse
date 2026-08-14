import { storage } from '../storage';
import { syncDriveChanges, processChanges, registerDriveWatch } from './driveChanges';
import type { ContentSyncService } from './contentSyncService';
import type { User } from '@shared/schema';
import { logger } from '../utils/logger';
import { isAuthError } from '../utils/errorClassification';

const ACTIVE_USER_INTERVAL = 10 * 60 * 1000; // 10 minutes
const INACTIVE_USER_INTERVAL = 24 * 60 * 60 * 1000; // 24 hours
const WATCH_RENEWAL_BUFFER = 2 * 60 * 60 * 1000; // Renew 2 hours before expiry
const STALE_DOCUMENT_CLEANUP_INTERVAL = 60 * 60 * 1000; // 1 hour - cleanup missed document syncs

interface SyncSchedulerConfig {
  activeUserInterval?: number;
  inactiveUserInterval?: number;
  activeUserThresholdMinutes?: number;
  contentSyncService: ContentSyncService; // Required for content syncing
}

export class DriveSyncScheduler {
  private intervals: Map<string, NodeJS.Timeout> = new Map();
  private config: Required<Omit<SyncSchedulerConfig, 'contentSyncService'>>;
  private contentSyncService: ContentSyncService;
  private isRunning = false;

  constructor(config: SyncSchedulerConfig) {
    this.config = {
      activeUserInterval: config.activeUserInterval || ACTIVE_USER_INTERVAL,
      inactiveUserInterval: config.inactiveUserInterval || INACTIVE_USER_INTERVAL,
      activeUserThresholdMinutes: config.activeUserThresholdMinutes || 60, // User is active if synced in last hour
    };
    this.contentSyncService = config.contentSyncService;
  }

  /**
   * Start the background sync scheduler
   */
  start() {
    if (this.isRunning) {
      logger.info('[DriveSyncScheduler] Already running');
      return;
    }

    this.isRunning = true;
    logger.info('[DriveSyncScheduler] Starting background sync scheduler');

    // Initial sync for all users (staggered to avoid thundering herd)
    this.scheduleInitialSync();

    // Check for users needing sync every minute
    const checkInterval = setInterval(() => {
      this.checkAndSyncUsers().catch(error => {
        logger.error('[DriveSyncScheduler] Error in sync check:', error);
      });
    }, 60 * 1000); // Check every minute

    this.intervals.set('main', checkInterval);

    // Background cleanup for stale documents (missed syncs)
    const cleanupInterval = setInterval(() => {
      this.cleanupStaleDocuments().catch(error => {
        logger.error('[DriveSyncScheduler] Error in stale document cleanup:', error);
      });
    }, STALE_DOCUMENT_CLEANUP_INTERVAL);

    this.intervals.set('cleanup', cleanupInterval);

    // Run initial cleanup after 5 minutes
    setTimeout(() => {
      this.cleanupStaleDocuments().catch(error => {
        logger.error('[DriveSyncScheduler] Error in initial stale document cleanup:', error);
      });
    }, 5 * 60 * 1000);
  }

  /**
   * Stop the scheduler
   */
  stop() {
    logger.info('[DriveSyncScheduler] Stopping scheduler');
    this.isRunning = false;

    this.intervals.forEach((interval, key) => {
      clearInterval(interval);
      this.intervals.delete(key);
    });
  }

  /**
   * Schedule initial sync for all connected users (staggered)
   */
  private async scheduleInitialSync() {
    try {
      const users = await storage.getAllUsers();
      
      // Get connected users by checking for Google auth providers with tokens
      const connectedUsers: Array<{ userId: string; accessToken: string; refreshToken?: string }> = [];
      for (const user of users) {
        const authProvider = await storage.getAuthProvider(user.id, 'google');
        if (authProvider?.accessToken) {
          connectedUsers.push({
            userId: user.id,
            accessToken: authProvider.accessToken,
            refreshToken: authProvider.refreshToken || undefined,
          });
        }
      }

      logger.info(`[DriveSyncScheduler] Found ${connectedUsers.length} connected users for initial sync`);

      // Stagger initial syncs to avoid overloading the API
      connectedUsers.forEach((userAuth, index: number) => {
        setTimeout(() => {
          this.syncUser(userAuth.userId, userAuth.accessToken, userAuth.refreshToken).catch(error => {
            logger.error(`[DriveSyncScheduler] Initial sync failed for user ${userAuth.userId}:`, error);
          });
        }, index * 5000); // 5 seconds between each user
      });
    } catch (error) {
      logger.error('[DriveSyncScheduler] Error in initial sync scheduling:', error);
    }
  }

  /**
   * Check all users and sync those that need it
   */
  private async checkAndSyncUsers() {
    try {
      const users = await storage.getAllUsers();
      const now = new Date();

      for (const user of users) {
        // Get Google auth provider for user
        const authProvider = await storage.getAuthProvider(user.id, 'google');
        
        // Skip users without Google connection
        if (!authProvider?.accessToken) {
          continue;
        }

        // Determine if user is active
        const isActive = this.isUserActive(authProvider.lastDriveSyncAt);
        const syncInterval = isActive ? this.config.activeUserInterval : this.config.inactiveUserInterval;

        // Check if it's time to sync
        const lastSync = authProvider.lastDriveSyncAt ? new Date(authProvider.lastDriveSyncAt).getTime() : 0;
        const timeSinceLastSync = now.getTime() - lastSync;

        if (timeSinceLastSync >= syncInterval) {
          logger.info(`[DriveSyncScheduler] Syncing ${isActive ? 'active' : 'inactive'} user ${user.id}`);
          await this.syncUser(user.id, authProvider.accessToken, authProvider.refreshToken || undefined);
        }

        // Check if watch channel needs renewal
        if (authProvider.driveWatchExpiration) {
          const expirationTime = new Date(authProvider.driveWatchExpiration).getTime();
          const timeUntilExpiry = expirationTime - now.getTime();

          if (timeUntilExpiry < WATCH_RENEWAL_BUFFER && timeUntilExpiry > 0) {
            logger.info(`[DriveSyncScheduler] Renewing watch channel for user ${user.id}`);
            await this.renewWatchChannel(user.id, authProvider.accessToken, authProvider.refreshToken || undefined);
          }
        }
      }
    } catch (error) {
      logger.error('[DriveSyncScheduler] Error checking users:', error);
    }
  }

  /**
   * Determine if a user is active based on last sync time
   */
  private isUserActive(lastSyncAt: Date | null | undefined): boolean {
    if (!lastSyncAt) return false;

    const now = new Date();
    const lastSync = new Date(lastSyncAt);
    const minutesSinceSync = (now.getTime() - lastSync.getTime()) / (60 * 1000);

    return minutesSinceSync < this.config.activeUserThresholdMinutes;
  }

  /**
   * Sync a specific user's Drive changes
   */
  private async syncUser(userId: string, accessToken: string, refreshToken?: string | null) {
    try {
      logger.info(`[DriveSyncScheduler] Syncing user ${userId}`);

      const result = await syncDriveChanges(
        userId,
        accessToken,
        refreshToken || undefined
      );

      logger.info(`[DriveSyncScheduler] User ${userId} sync complete: ${result.changes.length} changes`);

      // Process the changes (update documents, sync content, generate embeddings)
      if (result.changes.length > 0) {
        await processChanges(userId, result.changes, this.contentSyncService);
      }

      // Only commit the token after processChanges succeeds
      // This ensures failed deletions can be retried on next sync
      await storage.updateAuthProvider(userId, 'google', {
        driveStartPageToken: result.newStartPageToken,
        lastDriveSyncAt: new Date(),
        lastSyncError: null,
        lastSyncErrorAt: null,
        consecutiveSyncFailures: 0
      });
    } catch (error: any) {
      logger.error(`[DriveSyncScheduler] Failed to sync user ${userId}:`, error);

      // If auth expired, clear the tokens
      if (isAuthError(error)) {
        logger.info(`[DriveSyncScheduler] Clearing expired tokens for user ${userId}`);
        await storage.updateAuthProvider(userId, 'google', {
          accessToken: null,
          refreshToken: null,
        });
        return; // Don't track auth expiry as a sync failure
      }

      // Track persistent failures in auth provider
      const authProvider = await storage.getAuthProvider(userId, 'google');
      const consecutiveFailures = (authProvider?.consecutiveSyncFailures || 0) + 1;
      const errorMessage = error.message || 'Failed to sync Drive';

      await storage.updateAuthProvider(userId, 'google', {
        lastSyncError: errorMessage,
        lastSyncErrorAt: new Date(),
        consecutiveSyncFailures: consecutiveFailures
      });

      // Log warning if this becomes a persistent issue (3+ failures)
      if (consecutiveFailures >= 3) {
        logger.warn(`[DriveSyncScheduler] User ${userId} has ${consecutiveFailures} consecutive sync failures`);
      }
    }
  }

  /**
   * Renew a user's watch channel
   */
  private async renewWatchChannel(userId: string, accessToken: string, refreshToken?: string | null) {
    try {
      const result = await registerDriveWatch(
        userId,
        accessToken,
        refreshToken || undefined
      );

      logger.info(`[DriveSyncScheduler] Watch channel renewed for user ${userId}, expires ${result.expiration.toISOString()}`);
    } catch (error) {
      logger.error(`[DriveSyncScheduler] Failed to renew watch channel for user ${userId}:`, error);
      // Don't fail hard - polling will continue
    }
  }

  /**
   * Manually trigger sync for a user (e.g., on reconnect)
   */
  async syncUserNow(userId: string) {
    try {
      const authProvider = await storage.getAuthProvider(userId, 'google');
      if (!authProvider?.accessToken) {
        logger.info(`[DriveSyncScheduler] User ${userId} not connected to Drive`);
        return;
      }

      await this.syncUser(userId, authProvider.accessToken, authProvider.refreshToken || undefined);
    } catch (error) {
      logger.error(`[DriveSyncScheduler] Failed to sync user ${userId}:`, error);
      throw error;
    }
  }

  /**
   * Background cleanup job to sync documents with stale/missing content
   * Catches any documents where content sync failed or was missed
   * Processes up to 50 documents per run to prevent API hammering
   */
  private async cleanupStaleDocuments() {
    try {
      logger.info('[DriveSyncScheduler] Running stale document cleanup...');
      
      // Process 50 documents per hourly run - provides bounded execution time
      // and prevents Google Drive API rate limiting
      const result = await this.contentSyncService.syncStaleDocuments(50);
      
      if (result.successful > 0 || result.failed > 0) {
        logger.info(
          `[DriveSyncScheduler] Stale document cleanup complete: ${result.successful} successful, ${result.failed} failed`
        );
        
        if (result.errors.length > 0) {
          logger.error('[DriveSyncScheduler] Cleanup errors:', result.errors);
        }
      }
    } catch (error) {
      logger.error('[DriveSyncScheduler] Error in cleanupStaleDocuments:', error);
    }
  }
}

// Singleton instance
let schedulerInstance: DriveSyncScheduler | null = null;

/**
 * Get the scheduler instance (creates if not exists)
 */
export function getDriveSyncScheduler(config: SyncSchedulerConfig): DriveSyncScheduler {
  if (!schedulerInstance) {
    schedulerInstance = new DriveSyncScheduler(config);
  }
  return schedulerInstance;
}

/**
 * Start the global Drive sync scheduler
 */
export function startDriveSyncScheduler(config: SyncSchedulerConfig) {
  const scheduler = getDriveSyncScheduler(config);
  scheduler.start();
  return scheduler;
}

/**
 * Stop the global Drive sync scheduler
 */
export function stopDriveSyncScheduler() {
  if (schedulerInstance) {
    schedulerInstance.stop();
    schedulerInstance = null;
  }
}
