import type { IStorage } from '../storage';
import { DriveClient } from '../adapters/interfaces/driveClient';
import { EmbeddingJobService } from './embeddingJobService';
import { logger } from '../utils/logger';

/**
 * Content Sync Service
 * Responsible for fetching updated document content from Google Drive
 * and syncing it to the local database for RAG operations
 */
export class ContentSyncService {
  constructor(
    private driveClient: DriveClient,
    private embeddingJobService: EmbeddingJobService,
    private storage: IStorage
  ) {}

  /**
   * Fetch and update content for a single document
   * This is called when a document revision change is detected
   */
  async syncDocumentContent(
    documentId: number,
    googleDocId: string,
    userId: string
  ): Promise<{ success: boolean; error?: string }> {
    try {
      logger.info(`[ContentSync] Fetching content for document ${documentId} (${googleDocId})`);

      // Get auth tokens for the user
      const authProvider = await this.storage.getAuthProvider(userId, 'google');
      if (!authProvider?.accessToken) {
        return { 
          success: false, 
          error: 'GOOGLE_AUTH_EXPIRED' 
        };
      }

      // Fetch the latest content from Google Drive
      const content = await this.driveClient.getDocumentContent(googleDocId, {
        id: userId,
        accessToken: authProvider.accessToken,
        refreshToken: authProvider.refreshToken || undefined,
      });

      logger.info(`[ContentSync] Fetched ${content.length} characters for document ${documentId}`);

      // Update the local database with fresh content
      // Note: We update content immediately but keep lastSyncedAt until embeddings complete
      await this.storage.updateDocument(documentId, {
        content,
      });

      // Check if there's already an active embedding job for this document
      // This prevents duplicate jobs from concurrent syncs (webhook + polling)
      const existingStatus = await this.storage.getDocumentEmbeddingStatus(documentId);
      const hasActiveJob = existingStatus?.status === 'embedding';

      if (!hasActiveJob) {
        // Trigger embedding regeneration for updated content
        await this.embeddingJobService.enqueueJob(
          documentId,
          userId,
          'document_updated'
        );
        logger.info(`[ContentSync] Successfully synced document ${documentId}, embedding job queued`);
      } else {
        logger.info(`[ContentSync] Successfully synced document ${documentId}, embedding already in progress`);
      }

      // Update lastSyncedAt now that content is fetched (embeddings will complete async)
      await this.storage.updateDocument(documentId, {
        lastSyncedAt: new Date(),
      });

      return { success: true };
    } catch (error: any) {
      logger.error(`[ContentSync] Failed to sync document ${documentId}:`, error);

      // Classify error type
      const errorCode = this.classifyError(error);
      
      return { 
        success: false, 
        error: errorCode 
      };
    }
  }

  /**
   * Batch sync multiple documents
   * Useful for background cleanup of documents with stale content
   */
  async syncMultipleDocuments(
    documents: Array<{ id: number; googleDocId: string; userId: string }>
  ): Promise<{ 
    successful: number; 
    failed: number; 
    errors: Array<{ documentId: number; error: string }> 
  }> {
    let successful = 0;
    let failed = 0;
    const errors: Array<{ documentId: number; error: string }> = [];

    for (const doc of documents) {
      const result = await this.syncDocumentContent(
        doc.id,
        doc.googleDocId,
        doc.userId
      );

      if (result.success) {
        successful++;
      } else {
        failed++;
        errors.push({ 
          documentId: doc.id, 
          error: result.error || 'Unknown error' 
        });
      }

      // Add small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    return { successful, failed, errors };
  }

  /**
   * Find and sync documents that are marked as needing refresh (lastSyncedAt: null)
   * This is a background cleanup task to catch any missed updates
   * 
   * @param limit Maximum number of documents to sync per run (default: 50)
   *              Prevents API hammering and provides bounded execution time
   */
  async syncStaleDocuments(limit: number = 50): Promise<{
    successful: number;
    failed: number;
    errors: Array<{ documentId: number; error: string }>;
  }> {
    try {
      logger.info(`[ContentSync] Looking for stale documents to sync (limit: ${limit})...`);

      // Get stale documents efficiently with database-level filtering and limiting
      // Orders by oldest-updated first to prioritize longest-stale items
      const staleDocuments = await this.storage.getStaleDocuments(limit);

      logger.info(`[ContentSync] Found ${staleDocuments.length} stale documents to sync`);

      if (staleDocuments.length === 0) {
        return { successful: 0, failed: 0, errors: [] };
      }

      return await this.syncMultipleDocuments(staleDocuments);
    } catch (error: any) {
      logger.error('[ContentSync] Error in syncStaleDocuments:', error);
      return { successful: 0, failed: 0, errors: [] };
    }
  }

  /**
   * Classify error into standardized error codes for user-friendly messages
   * Handles both standard error formats and Google/Gaxios-specific error patterns
   */
  private classifyError(error: any): string {
    // Extract status from various error formats (Gaxios, standard, etc.)
    const status = error.status || error.code || error.response?.status;
    const errorMessage = error.message || '';
    const errorReason = error.errors?.[0]?.reason || error.response?.data?.error?.errors?.[0]?.reason;

    // Auth errors
    if (errorMessage.includes('GOOGLE_AUTH_EXPIRED') || errorReason === 'authError') {
      return 'GOOGLE_AUTH_EXPIRED';
    }
    if (status === 401) {
      return 'GOOGLE_AUTH_EXPIRED';
    }

    // Permission/scope errors
    if (status === 403 || errorReason === 'forbidden' || errorReason === 'insufficientPermissions') {
      return 'PERMISSION_DENIED';
    }

    // Rate limiting
    if (status === 429 || errorReason === 'rateLimitExceeded' || errorReason === 'userRateLimitExceeded') {
      return 'RATE_LIMITED';
    }

    // Network/timeout errors
    if (error.code === 'ENOTFOUND' || error.code === 'ETIMEDOUT' || error.code === 'ECONNRESET' || error.code === 'ECONNREFUSED') {
      return 'NETWORK_ERROR';
    }

    // Server errors (Google's side)
    if (status >= 500 && status < 600) {
      return 'SERVER_ERROR';
    }

    // Document not found
    if (status === 404 || errorReason === 'notFound') {
      return 'DOCUMENT_NOT_FOUND';
    }

    // Quota exceeded
    if (errorReason === 'quotaExceeded' || errorReason === 'dailyLimitExceeded') {
      return 'QUOTA_EXCEEDED';
    }

    // Unknown error
    return 'UNKNOWN_ERROR';
  }
}

/**
 * Factory function to create ContentSyncService with proper dependencies
 */
export function createContentSyncService(
  driveClient: DriveClient,
  embeddingJobService: EmbeddingJobService,
  storage: IStorage
): ContentSyncService {
  return new ContentSyncService(driveClient, embeddingJobService, storage);
}
