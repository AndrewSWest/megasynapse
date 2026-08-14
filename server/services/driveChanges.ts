import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import { storage } from '../storage';
import type { ContentSyncService } from './contentSyncService';
import { logger } from '../utils/logger';
import { classifyDriveError, isAuthError, requiresFullResync, shouldRetryError } from '../utils/errorClassification';

/**
 * Google Drive Changes API service for incremental sync
 * Implements the sync plan: startPageToken tracking, change detection, and webhook support
 */

interface DriveChange {
  fileId: string;
  removed: boolean;
  file?: {
    id: string;
    name: string;
    mimeType: string;
    modifiedTime: string;
    trashed: boolean;
    headRevisionId?: string;
  };
}

interface ChangesListResponse {
  changes: DriveChange[];
  newStartPageToken?: string;
  nextPageToken?: string;
}

async function getAuthClient(userId: string, accessToken?: string, refreshToken?: string) {
  if (!accessToken) {
    throw new Error('User access token required for Google Drive access');
  }

  const oauth2Client = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );
  
  oauth2Client.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken
  });

  // Set up automatic token refresh
  oauth2Client.on('tokens', async (tokens) => {
    if (tokens.access_token) {
      await storage.updateAuthProvider(userId, 'google', {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token || refreshToken || undefined,
      });
    }
  });

  return oauth2Client;
}

/**
 * Initialize sync for a user by getting initial startPageToken
 */
export async function initializeDriveSync(userId: string, accessToken: string, refreshToken?: string): Promise<string> {
  try {
    return await withExponentialBackoff(async () => {
      const auth = await getAuthClient(userId, accessToken, refreshToken);
      const drive = google.drive({ version: 'v3', auth });

      // Get the initial start page token
      const response = await drive.changes.getStartPageToken({
        supportsAllDrives: true,
      });

      const startPageToken = response.data.startPageToken;
      if (!startPageToken) {
        throw new Error('Failed to get start page token from Google Drive');
      }

      // Store the token in auth provider
      await storage.updateAuthProvider(userId, 'google', {
        driveStartPageToken: startPageToken,
        lastDriveSyncAt: new Date(),
      });

      logger.info(`[DriveSync] Initialized sync for user ${userId} with token ${startPageToken}`);
      return startPageToken;
    });
  } catch (error: any) {
    logger.error('[DriveSync] Failed to initialize:', error);
    
    if (isAuthError(error)) {
      // Clear auth provider tokens on auth error (best-effort)
      try {
        await storage.updateAuthProvider(userId, 'google', {
          accessToken: null,
          refreshToken: null,
        });
      } catch (storageError) {
        logger.error('[DriveSync] Failed to clear tokens in storage:', storageError);
      }
      // Re-throw original error to preserve error details
      throw error;
    }
    
    throw error;
  }
}

/**
 * Perform incremental sync using Changes API
 * Returns the new start page token
 */
export async function syncDriveChanges(userId: string, accessToken: string, refreshToken?: string): Promise<{ 
  newStartPageToken: string;
  changes: DriveChange[];
}> {
  try {
    const auth = await getAuthClient(userId, accessToken, refreshToken);
    const drive = google.drive({ version: 'v3', auth });

    // Get user's current start page token from auth provider
    const authProvider = await storage.getAuthProvider(userId, 'google');
    let startPageToken = authProvider?.driveStartPageToken || undefined;

    // If no token, initialize sync first
    if (!startPageToken) {
      logger.info(`[DriveSync] No start page token for user ${userId}, initializing...`);
      startPageToken = await initializeDriveSync(userId, accessToken, refreshToken);
      return { newStartPageToken: startPageToken, changes: [] };
    }

    logger.info(`[DriveSync] Syncing changes for user ${userId} from token ${startPageToken}`);

    const allChanges: DriveChange[] = [];
    let pageToken: string | undefined = startPageToken;
    let newStartPageToken: string | undefined;

    // Paginate through all changes
    while (pageToken) {
      try {
        const response: any = await withExponentialBackoff(async () => {
          return await drive.changes.list({
            pageToken,
            spaces: 'drive',
            fields: 'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,modifiedTime,trashed,headRevisionId))',
            includeItemsFromAllDrives: true,
            supportsAllDrives: true,
            pageSize: 100, // Max allowed
          });
        });

        const changes = response.data.changes || [];
        allChanges.push(...(changes as DriveChange[]));

        newStartPageToken = response.data.newStartPageToken || undefined;
        pageToken = response.data.nextPageToken || undefined;

        // If we have a new start page token, we're done
        if (newStartPageToken) {
          break;
        }
      } catch (error: any) {
        // Handle HTTP 410: token is too old or invalid
        if (requiresFullResync(error)) {
          logger.info(`[DriveSync] Start page token expired for user ${userId}, performing full resync`);
          const freshToken = await initializeDriveSync(userId, accessToken, refreshToken);
          return { newStartPageToken: freshToken, changes: [] };
        }
        throw error;
      }
    }

    // DON'T update the token here - let the caller save it after processChanges succeeds
    // This ensures failed change processing doesn't lose deletion events
    
    logger.info(`[DriveSync] Found ${allChanges.length} changes for user ${userId}`);
    return { newStartPageToken: newStartPageToken!, changes: allChanges };
  } catch (error: any) {
    logger.error('[DriveSync] Failed to sync changes:', error);
    
    if (isAuthError(error)) {
      // Clear auth provider tokens on auth error (best-effort)
      try {
        await storage.updateAuthProvider(userId, 'google', {
          accessToken: null,
          refreshToken: null,
        });
      } catch (storageError) {
        logger.error('[DriveSync] Failed to clear tokens in storage:', storageError);
      }
      // Re-throw original error to preserve error details
      throw error;
    }
    
    throw error;
  }
}

/**
 * Register push notifications (watch channel) for near-real-time updates
 */
export async function registerDriveWatch(
  userId: string, 
  accessToken: string, 
  refreshToken?: string,
  webhookUrl?: string
): Promise<{
  channelId: string;
  expiration: Date;
}> {
  try {
    return await withExponentialBackoff(async () => {
      const auth = await getAuthClient(userId, accessToken, refreshToken);
      const drive = google.drive({ version: 'v3', auth });

      // Get user's current start page token from auth provider (required for watch)
      const authProvider = await storage.getAuthProvider(userId, 'google');
      let startPageToken = authProvider?.driveStartPageToken || undefined;

      if (!startPageToken) {
        startPageToken = await initializeDriveSync(userId, accessToken, refreshToken);
      }

      // Generate unique channel ID
      const channelId = `megasynapse-${userId}-${Date.now()}`;
      
      // Determine webhook URL
      const callbackUrl = webhookUrl || process.env.DRIVE_WEBHOOK_URL || 
        `https://${process.env.REPLIT_DOMAINS?.split(',')[0] || process.env.REPLIT_DEV_DOMAIN}/api/webhooks/google-drive`;

      logger.info(`[DriveSync] Registering watch for user ${userId} at ${callbackUrl}`);

      const response = await drive.changes.watch({
        pageToken: startPageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        requestBody: {
          id: channelId,
          type: 'web_hook',
          address: callbackUrl,
          // Expiration is max 24 hours from now (in milliseconds)
          expiration: (Date.now() + 24 * 60 * 60 * 1000).toString(),
        },
      });

      const expirationMs = parseInt(response.data.expiration || '0');
      const expiration = new Date(expirationMs);

      // Store watch info in auth provider
      await storage.updateAuthProvider(userId, 'google', {
        driveWatchChannelId: channelId,
        driveWatchExpiration: expiration,
      });

      logger.info(`[DriveSync] Registered watch channel ${channelId} for user ${userId}, expires ${expiration.toISOString()}`);
      
      return { channelId, expiration };
    });
  } catch (error: any) {
    logger.error('[DriveSync] Failed to register watch:', error);
    
    if (isAuthError(error)) {
      // Clear auth provider tokens on auth error (best-effort)
      try {
        await storage.updateAuthProvider(userId, 'google', {
          accessToken: null,
          refreshToken: null,
        });
      } catch (storageError) {
        logger.error('[DriveSync] Failed to clear tokens in storage:', storageError);
      }
      // Re-throw original error to preserve error details
      throw error;
    }
    
    // Don't fail hard on watch registration - polling will continue
    logger.warn('[DriveSync] Watch registration failed, falling back to polling only');
    throw error;
  }
}

/**
 * Stop watching changes (cleanup when user disconnects)
 */
export async function stopDriveWatch(userId: string, accessToken: string, refreshToken?: string): Promise<void> {
  try {
    const authProvider = await storage.getAuthProvider(userId, 'google');
    if (!authProvider?.driveWatchChannelId) {
      return; // No active watch
    }

    const auth = await getAuthClient(userId, accessToken, refreshToken);
    const drive = google.drive({ version: 'v3', auth });

    await drive.channels.stop({
      requestBody: {
        id: authProvider.driveWatchChannelId,
        resourceId: authProvider.driveWatchChannelId, // This might not be the exact resourceId, but Google accepts it
      },
    });

    // Clear watch info from auth provider
    await storage.updateAuthProvider(userId, 'google', {
      driveWatchChannelId: null,
      driveWatchExpiration: null,
    });

    logger.info(`[DriveSync] Stopped watch channel ${authProvider.driveWatchChannelId} for user ${userId}`);
  } catch (error: any) {
    logger.error('[DriveSync] Failed to stop watch:', error);
    // Don't throw - best effort cleanup
  }
}

/**
 * Process changes and update local document records
 * Now includes immediate content syncing when revisions change
 */
export async function processChanges(
  userId: string, 
  changes: DriveChange[],
  contentSyncService: ContentSyncService
): Promise<void> {
  logger.info(`[DriveSync] Processing ${changes.length} changes for user ${userId}`);

  // Get all user's documents with Google Doc IDs
  const userDocs = await storage.getUserDocuments(userId);
  const docsByGoogleId = new Map(
    userDocs
      .filter(d => d.googleDocId)
      .map(d => [d.googleDocId!, d])
  );

  const failedDeletions: Array<{ docId: number; fileId: string; error: string }> = [];

  for (const change of changes) {
    try {
      const doc = docsByGoogleId.get(change.fileId);
      
      if (!doc) {
        continue; // Not a document we track
      }

      // Handle removal or trashing - Google Drive is source of truth, so delete local copy
      if (change.removed || change.file?.trashed) {
        logger.info(`[DriveSync] Document ${doc.id} (${doc.title}) was removed or trashed - deleting local copy`);
        try {
          await storage.deleteDocument(doc.id);
          logger.info(`[DriveSync] Successfully deleted document ${doc.id}`);
        } catch (deleteError: any) {
          logger.error(`[DriveSync] Failed to delete document ${doc.id}:`, deleteError);
          failedDeletions.push({
            docId: doc.id,
            fileId: change.fileId,
            error: deleteError.message || 'Unknown error'
          });
        }
        continue;
      }

      // Check if revision changed
      const newRevisionId = change.file?.headRevisionId;
      if (newRevisionId && newRevisionId !== doc.driveRevisionId) {
        logger.info(`[DriveSync] Document ${doc.id} (${doc.title}) has new revision: ${newRevisionId} (current: ${doc.driveRevisionId})`);
        
        // Fetch the updated content from Google Drive FIRST
        const syncResult = await contentSyncService.syncDocumentContent(
          doc.id,
          change.fileId,
          userId
        );

        if (syncResult.success) {
          // Only update revision ID after successful content sync
          // This ensures change detection will retry if content sync fails
          await storage.updateDocument(doc.id, {
            driveRevisionId: newRevisionId,
            // lastSyncedAt already updated by ContentSyncService
          });
          logger.info(`[DriveSync] Successfully synced document ${doc.id}, updated revision to ${newRevisionId}`);
        } else {
          // Don't update driveRevisionId - change will be detected again on next sync
          logger.error(`[DriveSync] Failed to sync content for document ${doc.id}: ${syncResult.error} - will retry on next sync`);
          // Leave lastSyncedAt as null so cleanup job can retry
        }
      }
    } catch (error: any) {
      logger.error(`[DriveSync] Failed to process change for file ${change.fileId}:`, error);
      // Continue processing other changes even if one fails
    }
  }

  // If any deletions failed, throw an error to prevent token advancement
  if (failedDeletions.length > 0) {
    const errorMsg = `Failed to delete ${failedDeletions.length} document(s): ${failedDeletions.map(f => `doc ${f.docId} (${f.error})`).join(', ')}`;
    logger.error(`[DriveSync] ${errorMsg}`);
    throw new Error(errorMsg);
  }
}

/**
 * Exponential backoff helper for retry logic
 */
export async function withExponentialBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  baseDelayMs: number = 1000
): Promise<T> {
  let lastError: any;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      
      // Don't retry auth errors
      if (isAuthError(error)) {
        throw error;
      }
      
      // Only retry on 429 or 5xx errors using error classification helper
      if (!shouldRetryError(error) || attempt === maxRetries - 1) {
        break;
      }
      
      // Calculate delay with exponential backoff
      const delay = baseDelayMs * Math.pow(2, attempt);
      logger.info(`[DriveSync] Retry attempt ${attempt + 1}/${maxRetries} after ${delay}ms`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  
  throw lastError;
}
