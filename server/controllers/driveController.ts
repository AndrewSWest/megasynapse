import { Response } from "express";
import { storage } from "../storage";
import { logger } from "../utils/logger";
import { isAuthError } from "../utils/errorClassification";
import { requireGoogleDriveAuth } from "../utils/authHelpers";

/**
 * Handle Drive webhook notifications for file changes
 */
export async function handleDriveWebhook(
  channelId: string | undefined,
  resourceState: string | undefined,
  deps: { getContentSyncService: () => any },
): Promise<void> {
  if (resourceState === "sync") {
    logger.info("[DriveWebhook] Sync notification received, channel verified");
    return;
  }

  if (!channelId) {
    logger.info("[DriveWebhook] No channel ID in webhook, skipping");
    return;
  }

  const userAuth = await storage.getUserByDriveWatchChannelId(channelId);

  if (!userAuth) {
    logger.info(`[DriveWebhook] No user found for channel ID: ${channelId}`);
    return;
  }

  const { user, authProvider } = userAuth;
  logger.info(
    `[DriveWebhook] Triggering sync for user ${user.id} (channel: ${channelId})`,
  );

  // Verify user has access tokens
  if (!authProvider.accessToken) {
    logger.info(
      `[DriveWebhook] User ${user.id} has no access token, skipping sync`,
    );
    return;
  }

  // Import and call the sync functions
  const { syncDriveChanges, processChanges } = await import(
    "../services/driveChanges"
  );

  try {
    // Sync changes from Drive
    const result = await syncDriveChanges(
      user.id,
      authProvider.accessToken,
      authProvider.refreshToken || undefined,
    );

    if (result.changes.length > 0) {
      logger.info(
        `[DriveWebhook] Found ${result.changes.length} changes, processing...`,
      );
      const contentSyncService = deps.getContentSyncService();
      if (!contentSyncService) {
        throw new Error("ContentSyncService not initialized");
      }
      await processChanges(user.id, result.changes, contentSyncService);
      logger.info(
        `[DriveWebhook] Successfully processed ${result.changes.length} changes for user ${user.id}`,
      );
    } else {
      logger.info(`[DriveWebhook] No changes found for user ${user.id}`);
    }

    // Commit the token after successful processing
    // Also clear error state to match other sync entry points
    await storage.updateAuthProvider(user.id, "google", {
      driveStartPageToken: result.newStartPageToken,
      lastDriveSyncAt: new Date(),
      lastSyncError: null,
      lastSyncErrorAt: null,
      consecutiveSyncFailures: 0,
    });
  } catch (error: any) {
    logger.error(`[DriveWebhook] Sync error for user ${user.id}:`, error);

    // Handle auth errors by clearing tokens, watch channels, and updating error state
    if (isAuthError(error)) {
      try {
        const authProvider = await storage.getAuthProvider(user.id, "google");
        await storage.updateAuthProvider(user.id, "google", {
          accessToken: null,
          refreshToken: null,
          driveWatchChannelId: null,
          driveWatchExpiration: null,
          lastSyncError: error.message || "Google authentication expired",
          lastSyncErrorAt: new Date(),
          consecutiveSyncFailures: (authProvider?.consecutiveSyncFailures || 0) + 1,
        });
      } catch (storageError) {
        logger.error("[DriveWebhook] Failed to update auth provider:", storageError);
      }
      // Don't rethrow - webhook must return 200 to Google
      return;
    }

    // For non-auth errors, update failure counters
    try {
      const authProvider = await storage.getAuthProvider(user.id, "google");
      await storage.updateAuthProvider(user.id, "google", {
        lastSyncError: error.message || "Sync failed",
        lastSyncErrorAt: new Date(),
        consecutiveSyncFailures: (authProvider?.consecutiveSyncFailures || 0) + 1,
      });
    } catch (storageError) {
      logger.error(
        "[DriveWebhook] Failed to update error state:",
        storageError,
      );
    }

    // Don't rethrow - webhook must return 200 to Google to prevent endless retries
  }
}

/**
 * List Google Drive documents available to the user
 */
export async function listGoogleDriveDocuments(userId: string, folderId?: string) {
  const { accessToken, refreshToken } = await requireGoogleDriveAuth(userId);

  const { listGoogleDocs } = await import("../services/googleDrive");
  return await listGoogleDocs(
    userId,
    accessToken,
    refreshToken || undefined,
    folderId
  );
}

// Note: Cleanup logic remains in routes.ts for now as it requires direct googleapis access
