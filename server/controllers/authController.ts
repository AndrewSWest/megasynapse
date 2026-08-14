import { Request, Response } from "express";
import { storage } from "../storage";
import { logger } from "../utils/logger";
import { isAuthError } from "../utils/errorClassification";
import { hasGoogleDriveAuth } from "../utils/authHelpers";

/**
 * Get current user information including Google Drive connection status
 */
export async function getCurrentUser(req: any, res: Response) {
  try {
    logger.info("[Auth] /api/auth/user called");
    logger.info("[Auth] req.user:", req.user);
    logger.info("[Auth] req.isAuthenticated():", req.isAuthenticated());

    const userId = req.user?.claims?.sub;
    logger.info("[Auth] userId from session:", userId);

    if (!userId) {
      logger.error("[Auth] No userId found in session");
      return res
        .status(401)
        .json({ message: "Unauthorized: No user ID in session" });
    }

    logger.info("[Auth] Fetching user from database...");
    const user = await storage.getUser(userId);
    logger.info(
      "[Auth] User found in database:",
      user ? { id: user.id, email: user.email } : "NOT FOUND",
    );

    if (!user) {
      logger.error("[Auth] User not found in database for userId:", userId);
      return res.status(404).json({ message: "User not found" });
    }

    // Check if user has Google Drive connected
    logger.info("[Auth] Checking for Google Drive connection...");
    const hasGoogleDrive = await hasGoogleDriveAuth(userId);
    logger.info("[Auth] Google Drive connected:", hasGoogleDrive);

    // Add googleAccessToken for backward compatibility with UI
    const response = {
      ...user,
      googleAccessToken: hasGoogleDrive ? "connected" : null,
    };
    logger.info("[Auth] Returning user data:", {
      id: response.id,
      email: response.email,
      hasGoogleDrive,
    });
    res.json(response);
  } catch (error) {
    logger.error("[Auth] Error fetching user:", error);
    if (error instanceof Error) {
      logger.error("[Auth] Error details:", {
        message: error.message,
        stack: error.stack,
        name: error.name,
      });
    }
    res.status(500).json({ message: "Failed to fetch user" });
  }
}

/**
 * Get Google Drive sync status including error information
 */
export async function getSyncStatus(req: any, res: Response) {
  try {
    const userId = req.user.claims.sub;
    const authProvider = await storage.getAuthProvider(userId, "google");

    if (!authProvider) {
      return res.json({
        lastSyncAt: null,
        syncError: null,
        isPersistent: false,
      });
    }

    const isPersistent = (authProvider.consecutiveSyncFailures || 0) >= 3;

    res.json({
      lastSyncAt: authProvider.lastDriveSyncAt,
      syncError: authProvider.lastSyncError,
      isPersistent,
    });
  } catch (error) {
    logger.error("Error getting sync status:", error);
    res.status(500).json({ message: "Failed to get sync status" });
  }
}

/**
 * Disconnect Google Drive from user's account
 */
export async function disconnectGoogleDrive(req: any, res: Response) {
  try {
    const userId = req.user.claims.sub;
    // Clear Google auth provider tokens
    await storage.updateAuthProvider(userId, "google", {
      accessToken: null,
      refreshToken: null,
      scope: null,
      driveStartPageToken: null,
      driveWatchChannelId: null,
      driveWatchExpiration: null,
      lastDriveSyncAt: null,
      lastSyncError: null,
      lastSyncErrorAt: null,
      consecutiveSyncFailures: 0,
    });
    res.json({ message: "Google Drive disconnected" });
  } catch (error) {
    logger.error("Error disconnecting Google Drive:", error);
    res.status(500).json({ message: "Failed to disconnect Google Drive" });
  }
}

/**
 * Handle OAuth callback and perform initial Drive sync
 * This is complex orchestration that coordinates multiple services
 */
export async function handleDriveOAuthCallback(
  userId: string,
  accessToken: string,
  refreshToken: string,
  deps: { getContentSyncService: () => any },
): Promise<{
  success: boolean;
  documentsUpdated: number;
  error: string | null;
}> {
  let syncResults = {
    success: false,
    documentsUpdated: 0,
    error: null as string | null,
  };

  try {
    const {
      initializeDriveSync,
      registerDriveWatch,
      syncDriveChanges,
      processChanges,
    } = await import("../services/driveChanges");

    // First, try to sync using existing token to catch up on any changes while disconnected
    const authProvider = await storage.getAuthProvider(userId, "google");
    if (authProvider?.driveStartPageToken) {
      try {
        logger.info(`[OAuth] Syncing changes for reconnected user ${userId}`);
        const result = await syncDriveChanges(
          userId,
          accessToken,
          refreshToken,
        );

        // Process the changes (update documents, sync content, generate embeddings)
        if (result.changes.length > 0) {
          const contentSyncService = deps?.getContentSyncService();
          if (!contentSyncService) {
            throw new Error("ContentSyncService not initialized");
          }
          await processChanges(userId, result.changes, contentSyncService);
          syncResults.documentsUpdated = result.changes.length;
          logger.info(
            `[OAuth] Processed ${result.changes.length} changes for user ${userId}`,
          );
        }

        // Only commit token after ALL changes processed successfully
        await storage.updateAuthProvider(userId, "google", {
          driveStartPageToken: result.newStartPageToken,
          lastDriveSyncAt: new Date(),
          lastSyncError: null,
          lastSyncErrorAt: null,
          consecutiveSyncFailures: 0,
        });

        syncResults.success = true;
      } catch (error: any) {
        // If sync fails due to invalid/expired token, initialize fresh
        const hasAuthFailure =
          isAuthError(error) || !authProvider.driveStartPageToken;

        if (hasAuthFailure) {
          logger.info(
            `[OAuth] Initializing fresh Drive sync for user ${userId}`,
          );
          await initializeDriveSync(userId, accessToken, refreshToken);
          syncResults.success = true;

          // Clear error state
          await storage.updateAuthProvider(userId, "google", {
            lastSyncError: null,
            lastSyncErrorAt: null,
            consecutiveSyncFailures: 0,
          });
        } else {
          throw error;
        }
      }
    } else {
      // No existing token, initialize sync
      logger.info(`[OAuth] Initializing Drive sync for new user ${userId}`);
      await initializeDriveSync(userId, accessToken, refreshToken);
      syncResults.success = true;

      // Clear error state
      await storage.updateAuthProvider(userId, "google", {
        lastSyncError: null,
        lastSyncErrorAt: null,
        consecutiveSyncFailures: 0,
      });
    }

    // After successful sync, register watch channel for push notifications
    try {
      await registerDriveWatch(userId, accessToken, refreshToken);
      logger.info(`[OAuth] Watch channel registered for user ${userId}`);
    } catch (error) {
      logger.warn(
        `[OAuth] Failed to register watch channel for user ${userId}:`,
        error,
      );
      // Don't fail - polling will still work
    }
  } catch (error: any) {
    logger.error(`[OAuth] Error during Drive sync for user ${userId}:`, error);
    syncResults.error = error.message || "Failed to sync Drive";

    // Record error in database for user notification
    try {
      const authProvider = await storage.getAuthProvider(userId, "google");
      await storage.updateAuthProvider(userId, "google", {
        lastSyncError: syncResults.error,
        lastSyncErrorAt: new Date(),
        consecutiveSyncFailures:
          (authProvider?.consecutiveSyncFailures || 0) + 1,
      });
    } catch (storageError) {
      logger.error(
        `[OAuth] Failed to record sync error in database:`,
        storageError,
      );
    }
  }

  return syncResults;
}
