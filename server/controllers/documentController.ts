import { Response } from "express";
import { storage } from "../storage";
import { logger } from "../utils/logger";
import { isAuthError } from "../utils/errorClassification";
import { requireGoogleDriveAuth } from "../utils/authHelpers";

/**
 * Link an existing Google Doc to the application
 * @throws Error if Google Drive is not connected or if document validation fails
 */
export async function linkDocument(
  userId: string,
  type: string,
  googleDocUrl: string,
  contentSyncService: any,
): Promise<{ success: boolean; needsAccess?: boolean; message?: string; document?: any }> {
  const { accessToken, refreshToken } = await requireGoogleDriveAuth(userId);

  const user = await storage.getUser(userId);

  const { validateGoogleDocLink, getGoogleDocContentAndTitle } = await import("../services/googleDrive");
  const { estimateTokenCount } = await import("../services/openai");

  const validation = await validateGoogleDocLink(
    googleDocUrl,
    userId,
    accessToken,
    refreshToken || undefined,
    user?.email,
  );

  if (!validation.isValid || !validation.documentId) {
    return {
      success: false,
      needsAccess: true,
      message: validation.errorMessage || "Invalid Google Doc URL",
    };
  }

  const { title, content, revisionId } = await getGoogleDocContentAndTitle(
    validation.documentId,
    userId,
    accessToken,
    refreshToken || undefined,
  );
  const tokenCount = estimateTokenCount(content);

  let document = await storage.getDocumentByType(userId, type);

  if (document) {
    document = await storage.updateDocument(document.id, {
      title,
      googleDocId: validation.documentId,
      googleDocUrl,
      driveRevisionId: revisionId,
      content,
      status: "linked",
      tokenCount,
      lastSyncedAt: new Date(),
    });
  } else {
    document = await storage.createDocument({
      userId,
      type,
      title,
      content,
      googleDocId: validation.documentId,
      googleDocUrl,
      driveRevisionId: revisionId,
      status: "linked",
      tokenCount,
      lastSyncedAt: new Date(),
    });
  }

  await storage.createEmbeddingJob({
    documentId: document.id,
    status: "pending",
    trigger: "new_document",
  });

  return { success: true, document };
}

/**
 * Unlink a document from Google Drive
 * Idempotent: safe to call multiple times
 * Preserves document content but removes all Google Drive associations
 */
export async function unlinkDocument(
  userId: string,
  documentId: number,
): Promise<void> {
  // Verify ownership
  const document = await storage.getDocument(documentId);
  if (!document || document.userId !== userId) {
    throw new Error("Document not found");
  }

  // Idempotent: if already unlinked, this is a no-op
  // Only update if there's actually something to unlink
  const hasGoogleDriveLink = document.googleDocId || document.googleDocUrl || document.driveRevisionId;
  
  if (hasGoogleDriveLink) {
    try {
      // Check if document has meaningful content (not null, empty, or whitespace-only)
      const hasContent = document.content && document.content.trim().length > 0;
      
      await storage.updateDocument(documentId, {
        googleDocId: null,
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        // Preserve "generated" status if document has content (ready for retry upload)
        // Otherwise set to "not_generated" if no content exists
        status: hasContent ? "generated" : "not_generated",
      });
      
      logger.info(`Successfully unlinked document ${documentId} from Google Drive`);
    } catch (error: any) {
      logger.error(`Failed to unlink document ${documentId}:`, error);
      throw new Error(`Failed to unlink document: ${error.message}`);
    }
  } else {
    // Already unlinked - idempotent success
    logger.info(`Document ${documentId} is already unlinked`);
  }
}

/**
 * Retry uploading a document to Google Drive
 * For documents that have content but failed to upload initially
 */
export async function retryUploadDocument(
  userId: string,
  documentId: number,
): Promise<{ success: boolean; document: any }> {
  // Verify ownership
  const document = await storage.getDocument(documentId);
  if (!document || document.userId !== userId) {
    throw new Error("Document not found");
  }

  // Check if document has content (not null, empty, or whitespace-only)
  if (!document.content || document.content.trim().length === 0) {
    throw new Error("Document has no content to upload");
  }

  // Check if document is already fully linked (allow partial-link recovery)
  // Allow retry for status: "generated", "upload_failed", or partial links
  // Only reject if BOTH fields exist AND status is "linked"
  if (document.googleDocId && document.googleDocUrl && document.status === "linked") {
    throw new Error("Document is already linked to Google Drive");
  }

  // Require Google Drive authentication
  const { accessToken, refreshToken } = await requireGoogleDriveAuth(userId);

  // Import Google Drive services
  const { createGoogleDoc } = await import("../services/googleDrive");

  // Upload document to Google Drive
  const { id: googleDocId, url: googleDocUrl } = await createGoogleDoc(
    document.title,
    document.content,
    userId,
    accessToken,
    refreshToken || undefined,
  );

  // Update document with Google Drive information
  const updatedDocument = await storage.updateDocument(documentId, {
    googleDocId,
    googleDocUrl,
    status: "linked",
  });

  // Create embedding job for the uploaded document
  await storage.createEmbeddingJob({
    documentId: updatedDocument.id,
    status: "pending",
    trigger: "new_document",
  });

  logger.info(`Successfully uploaded document ${documentId} to Google Drive`);

  return { success: true, document: updatedDocument };
}

/**
 * Delete a document completely (from Google Drive and database)
 * Returns information about whether Drive deletion succeeded
 */
export async function deleteDocument(
  userId: string,
  documentId: number,
): Promise<{ success: boolean; driveDeleteFailed: boolean; message?: string }> {
  // Verify ownership
  const document = await storage.getDocument(documentId);
  if (!document || document.userId !== userId) {
    throw new Error("Document not found");
  }

  let driveDeleteFailed = false;
  let driveDeleteMessage: string | undefined;

  // Attempt to delete from Google Drive if it has a googleDocId
  if (document.googleDocId) {
    // Check if user has Google Drive auth (non-throwing)
    const googleAuth = await storage.getAuthProvider(userId, "google");
    
    if (googleAuth?.accessToken && googleAuth.scope?.includes("drive.file")) {
      // User has valid Google Drive auth - attempt deletion
      const { deleteGoogleDoc } = await import("../services/googleDrive");
      
      try {
        await deleteGoogleDoc(
          document.googleDocId,
          userId,
          googleAuth.accessToken,
          googleAuth.refreshToken || undefined,
        );
        logger.info(`Successfully deleted document ${documentId} from Google Drive`);
      } catch (error: any) {
        // Log the error but continue with local deletion
        // If the file is already gone from Drive or auth is expired, we still want to clean up locally
        driveDeleteFailed = true;
        driveDeleteMessage = "Document deleted locally, but couldn't delete from Google Drive (may already be deleted or Drive access expired)";
        logger.warn(`Failed to delete document ${documentId} from Google Drive: ${error.message}`);
      }
    } else {
      // User doesn't have Google Drive auth - skip Drive deletion
      driveDeleteFailed = true;
      driveDeleteMessage = "Document deleted locally only (Google Drive not connected)";
      logger.info(`Skipping Google Drive deletion for document ${documentId} - no valid auth`);
    }
  }

  // Always delete from database (this will cascade delete related chunks and embeddings)
  await storage.deleteDocument(documentId);
  logger.info(`Successfully deleted document ${documentId} from database`);

  return {
    success: true,
    driveDeleteFailed,
    message: driveDeleteMessage,
  };
}
