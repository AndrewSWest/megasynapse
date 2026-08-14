import { Router } from "express";
import { storage } from "../storage";
import { logger } from "../utils/logger";
import { isAuthError } from "../utils/errorClassification";
import { generateDocumentContent, estimateTokenCount } from "../services/openai";
import {
  createGoogleDoc,
  updateGoogleDoc,
  getGoogleDocContent,
} from "../services/googleDrive";
import * as documentController from "../controllers/documentController";
import { buildDocumentGenerationPrompt } from "@shared/documentMessages";
import { getDocumentTitle, isValidDocumentType } from "@shared/documentTypes";

// Helper function to get Google auth provider for a user
async function getGoogleAuth(userId: string) {
  const authProvider = await storage.getAuthProvider(userId, "google");
  if (!authProvider) return null;
  return {
    accessToken: authProvider.accessToken || "",
    refreshToken: authProvider.refreshToken || undefined,
  };
}

export default function createDocumentRoutes(isAuthenticated: any) {
  const router = Router();

  // Get all documents for user
  router.get("/documents", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const documents = await storage.getUserDocuments(userId);
      res.json(documents);
    } catch (error) {
      logger.error("Error fetching documents:", error);
      res.status(500).json({ message: "Failed to fetch documents" });
    }
  });

  // Generate document
  router.post(
    "/documents/generate",
    isAuthenticated,
    async (req: any, res) => {
      logger.info("=== DOCUMENT GENERATION START ===");
      try {
        const userId = req.user.claims.sub;
        const { type, conversationId } = req.body;
        logger.info("1. Document generation request:", {
          userId,
          type,
          conversationId,
        });

        // Validate document type
        if (!type || !isValidDocumentType(type)) {
          logger.info("Invalid document type:", type);
          return res.status(400).json({
            message: `Invalid document type: "${type}". Must be one of the supported document types.`,
            code: "INVALID_DOCUMENT_TYPE",
          });
        }

        // Check Google authentication BEFORE generating content
        logger.info("2. Checking Google authentication...");
        const googleAuth = await getGoogleAuth(userId);
        if (!googleAuth) {
          logger.info("3. Google authentication missing - aborting generation");
          return res.status(401).json({
            message:
              "Google Drive authentication required. Please connect your Google account first.",
            code: "GOOGLE_AUTH_REQUIRED",
          });
        }
        logger.info("3. Google authentication confirmed ✓");

        // Check if document already exists
        let document = await storage.getDocumentByType(userId, type);
        const isAmending = !!document;

        // Get document title from shared document types
        const documentTitle = getDocumentTitle(type);

        // Create user message to initiate generation
        const userMessage = await storage.createMessage({
          conversationId,
          role: "user",
          content: buildDocumentGenerationPrompt(type, isAmending, documentTitle),
        });

        // Get conversation context
        logger.info("4. Fetching messages for conversation:", conversationId);
        const messages = await storage.getConversationMessages(conversationId);
        logger.info("5. Messages retrieved:", { count: messages.length });

        const conversationContext = messages
          .map((msg) => `${msg.role}: ${msg.content}`)
          .join("\n\n");
        logger.info("6. Conversation context for AI:", {
          messageCount: messages.length,
          contextLength: conversationContext.length,
        });

        logger.info("7. Generating document content...");
        const documentResponse = await generateDocumentContent(
          req.container.chatModel,
          type,
          conversationContext,
          document?.content || undefined,
        );
        logger.info("8. Document content generated ✓");

        // Check if AI needs more information
        if (documentResponse.needsMoreInfo) {
          // Validate questions array
          if (
            !Array.isArray(documentResponse.questions) ||
            documentResponse.questions.length === 0
          ) {
            throw new Error(
              "Invalid response: needsMoreInfo is true but questions array is missing or empty",
            );
          }

          const validQuestions = documentResponse.questions
            .filter(
              (q): q is string => typeof q === "string" && q.trim().length > 0,
            )
            .map((q) => q.trim());

          if (validQuestions.length === 0) {
            throw new Error("Invalid response: no valid questions provided");
          }

          logger.info("AI needs more information:", {
            questionCount: validQuestions.length,
          });

          const questionsText = validQuestions
            .map((q, i) => `${i + 1}. ${q}`)
            .join("\n");

          const assistantMessage = await storage.createMessage({
            conversationId,
            role: "assistant",
            content: questionsText,
          });

          return res.json({
            needsMoreInfo: true,
            userMessage,
            message: assistantMessage,
          });
        }

        logger.info("9. Saving document content and uploading to Google Drive...");
        const tokenCount = estimateTokenCount(documentResponse.content);
        
        // First, save or update the document with content
        if (document) {
          // Update existing document with new content
          await storage.updateDocument(document.id, {
            content: documentResponse.content,
            title: documentResponse.title,
            tokenCount,
            status: "generated", // Content exists but not yet uploaded to Drive
          });
          document = await storage.getDocument(document.id);
        } else {
          // Create new document with content but no Drive link yet
          document = await storage.createDocument({
            userId,
            type,
            title: documentResponse.title,
            content: documentResponse.content,
            status: "generated", // Content exists but not yet uploaded to Drive
            tokenCount,
          });
        }
        
        // Now try to upload/update in Google Drive
        try {
          if (document!.googleDocId) {
            // Document already has a Google Doc - update it
            logger.info("10. Updating existing Google Doc...");
            await updateGoogleDoc(
              document!.googleDocId,
              documentResponse.content,
              userId,
              googleAuth.accessToken,
              googleAuth.refreshToken,
            );
            // Ensure googleDocUrl exists (construct if missing)
            const googleDocUrl = document!.googleDocUrl || `https://docs.google.com/document/d/${document!.googleDocId}/edit`;
            
            // Update status to linked and persist all Drive fields after successful update
            await storage.updateDocument(document!.id, {
              googleDocId: document!.googleDocId,
              googleDocUrl,
              status: "linked",
            });
            document = await storage.getDocument(document!.id);
            logger.info("11. Google Doc updated successfully ✓");
          } else {
            // Create new Google Doc
            logger.info("10. Creating new Google Doc...");
            const { id: googleDocId, url: googleDocUrl } = await createGoogleDoc(
              documentResponse.title,
              documentResponse.content,
              userId,
              googleAuth.accessToken,
              googleAuth.refreshToken,
            );
            // Update document with Google Drive details and set status to linked
            await storage.updateDocument(document!.id, {
              googleDocId,
              googleDocUrl,
              status: "linked",
            });
            document = await storage.getDocument(document!.id);
            logger.info("11. Google Doc created successfully ✓");
          }
        } catch (driveError: any) {
          // Drive upload failed but we have the content saved
          logger.error("Drive upload failed:", driveError);
          logger.info("12. Setting status to upload_failed - content is saved, user can retry");
          
          // Set status to upload_failed so user can retry
          await storage.updateDocument(document!.id, {
            status: "upload_failed",
          });
          document = await storage.getDocument(document!.id);
          
          // Don't throw - continue with the flow
          // The user will see the retry button in the UI
        }

        // Link document to conversation
        if (conversationId && document) {
          await storage.linkDocumentToConversation(document.id, conversationId);
        }

        // Automatically generate embeddings for the generated document
        await storage.createEmbeddingJob({
          documentId: document!.id,
          status: "pending",
          trigger: "new_document",
        });

        // Create completion message
        let completionMessage;
        if (document!.status === "upload_failed") {
          // Upload failed - inform user
          completionMessage = await storage.createMessage({
            conversationId,
            role: "assistant",
            content: `${isAmending ? "Amended" : "Generated"} your ${documentTitle} content, but failed to upload to Google Drive. You can retry the upload from the document sidebar.`,
          });
        } else {
          // Success - include Google Doc link
          completionMessage = await storage.createMessage({
            conversationId,
            role: "assistant",
            content: `${isAmending ? "Amended" : "Generated"} your [${documentTitle}](${document!.googleDocUrl}) document.`,
          });
        }

        res.json({ document, isAmending, userMessage, completionMessage });
      } catch (error: any) {
        logger.info("ERROR in document generation route:", error.message);
        logger.error("Error generating document:", error);

        if (isAuthError(error)) {
          return res.status(401).json({
            message:
              "Google Drive authentication expired. Please reconnect your Google account.",
            code: "GOOGLE_AUTH_EXPIRED",
          });
        }

        res.status(500).json({ message: "Failed to generate document" });
      }
    },
  );

  // Link existing Google Doc
  router.post("/documents/link", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const { type, googleDocUrl } = req.body;

      // Validate document type
      if (!type || !isValidDocumentType(type)) {
        logger.info("Invalid document type for link:", type);
        return res.status(400).json({
          message: `Invalid document type: "${type}". Must be one of the supported document types.`,
          code: "INVALID_DOCUMENT_TYPE",
        });
      }

      const contentSyncService = req.container?.contentSyncService;
      if (!contentSyncService) {
        throw new Error("ContentSyncService not initialized");
      }

      const result = await documentController.linkDocument(
        userId,
        type,
        googleDocUrl,
        contentSyncService
      );

      res.json(result);
    } catch (error: any) {
      logger.error("Error linking document:", error);

      if (error.message === "GOOGLE_AUTH_REQUIRED") {
        return res.status(400).json({
          message:
            "Google Drive not connected. Please connect your Google account first.",
        });
      }

      if (isAuthError(error)) {
        return res.status(401).json({
          message:
            "Google Drive authentication expired. Please reconnect your Google account.",
          code: "GOOGLE_AUTH_EXPIRED",
        });
      }

      if (error.message === "GOOGLE_INSUFFICIENT_SCOPE") {
        return res.status(403).json({
          message:
            "Google Drive permissions need to be updated. Please reconnect your Google account to access your Drive files.",
          code: "GOOGLE_INSUFFICIENT_SCOPE",
        });
      }

      res.status(500).json({ message: "Failed to link document" });
    }
  });

  // Unlink document
  router.delete(
    "/documents/:id/unlink",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const documentId = parseInt(req.params.id);

        await documentController.unlinkDocument(userId, documentId);
        res.json({ success: true });
      } catch (error: any) {
        logger.error("Error unlinking document:", error);
        
        if (error.message === "Document not found") {
          return res.status(404).json({ message: "Document not found" });
        }
        
        res.status(500).json({ message: "Failed to unlink document" });
      }
    },
  );

  // Delete document (from Google Drive and database)
  router.delete(
    "/documents/:id/delete",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const documentId = parseInt(req.params.id);

        const result = await documentController.deleteDocument(userId, documentId);
        
        // Return success with Drive deletion status
        res.json(result);
      } catch (error: any) {
        logger.error("Error deleting document:", error);
        
        if (error.message === "Document not found") {
          return res.status(404).json({ message: "Document not found" });
        }
        
        // Note: We no longer return 401 for Drive auth errors
        // The controller handles Drive deletion gracefully
        res.status(500).json({ message: "Failed to delete document" });
      }
    },
  );

  // Retry upload document to Google Drive
  router.post(
    "/documents/:id/retry-upload",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const documentId = parseInt(req.params.id);

        const result = await documentController.retryUploadDocument(userId, documentId);
        
        res.json(result);
      } catch (error: any) {
        logger.error("Error retrying upload:", error);
        
        if (error.message === "Document not found") {
          return res.status(404).json({ message: "Document not found" });
        }
        
        if (error.message.includes("Google Drive authentication expired") || error.message.includes("not connected")) {
          return res.status(401).json({ 
            message: "GOOGLE_AUTH_EXPIRED",
            error: error.message 
          });
        }
        
        res.status(500).json({ message: error.message || "Failed to upload document" });
      }
    },
  );

  // Cleanup orphaned documents (documents in DB but deleted from Drive)
  router.post(
    "/documents/cleanup-orphaned",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;

        const googleAuth = await getGoogleAuth(userId);
        if (!googleAuth) {
          return res.status(400).json({
            message:
              "Google Drive not connected. Please connect your Google account first.",
          });
        }

        const userDocs = await storage.getUserDocuments(userId);
        const docsWithGoogleId = userDocs.filter((d) => d.googleDocId);

        logger.info(
          `[Cleanup] Checking ${docsWithGoogleId.length} documents for user ${userId}`,
        );

        const orphaned: Array<{
          id: number;
          title: string;
          googleDocId: string;
        }> = [];
        const verified: number[] = [];
        const errors: Array<{ id: number; error: string }> = [];

        // Import Drive API
        const { google } = await import("googleapis");
        const { OAuth2Client } = await import("google-auth-library");

        const oauth2Client = new OAuth2Client(
          process.env.GOOGLE_CLIENT_ID,
          process.env.GOOGLE_CLIENT_SECRET,
        );

        oauth2Client.setCredentials({
          access_token: googleAuth.accessToken,
          refresh_token: googleAuth.refreshToken,
        });

        const drive = google.drive({ version: "v3", auth: oauth2Client });

        // Check each document
        for (const doc of docsWithGoogleId) {
          try {
            await drive.files.get({
              fileId: doc.googleDocId!,
              fields: "id,name,trashed",
            });

            verified.push(doc.id);
            logger.info(
              `[Cleanup] Document ${doc.id} (${doc.title}) verified in Drive`,
            );
          } catch (error: any) {
            const status = error.code || error.status || error.response?.status;

            if (status === 404) {
              logger.info(
                `[Cleanup] Document ${doc.id} (${doc.title}) not found in Drive - marking for deletion`,
              );

              try {
                await storage.deleteDocument(doc.id);
                orphaned.push({
                  id: doc.id,
                  title: doc.title,
                  googleDocId: doc.googleDocId!,
                });
                logger.info(`[Cleanup] Deleted orphaned document ${doc.id}`);
              } catch (deleteError: any) {
                logger.error(
                  `[Cleanup] Failed to delete orphaned document ${doc.id}:`,
                  deleteError,
                );
                errors.push({
                  id: doc.id,
                  error: `Failed to delete: ${deleteError.message || "Unknown error"}`,
                });
              }
            } else {
              logger.error(
                `[Cleanup] Error checking document ${doc.id}:`,
                error,
              );
              errors.push({
                id: doc.id,
                error: error.message || "Unknown error",
              });
            }
          }

          // Small delay to avoid rate limiting
          await new Promise((resolve) => setTimeout(resolve, 100));
        }

        res.json({
          success: true,
          summary: {
            total: docsWithGoogleId.length,
            verified: verified.length,
            orphaned: orphaned.length,
            errors: errors.length,
          },
          orphanedDocuments: orphaned,
          errors,
        });

        logger.info(
          `[Cleanup] Cleanup complete for user ${userId}: ${orphaned.length} orphaned, ${verified.length} verified, ${errors.length} errors`,
        );
      } catch (error: any) {
        logger.error("Error during cleanup:", error);

        if (isAuthError(error)) {
          return res.status(401).json({
            message:
              "Google Drive authentication expired. Please reconnect your Google account.",
            code: "GOOGLE_AUTH_EXPIRED",
          });
        }

        res.status(500).json({ message: "Failed to cleanup orphaned documents" });
      }
    },
  );

  return router;
}
