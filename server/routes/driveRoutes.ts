import { Router } from "express";
import { logger } from "../utils/logger";
import { isAuthError } from "../utils/errorClassification";
import type { RouteDependencies } from "../routes";
import * as driveController from "../controllers/driveController";

export default function createDriveRoutes(
  isAuthenticated: any,
  deps: RouteDependencies
) {
  const router = Router();
  
  // Runtime assertion for defensive programming
  if (!deps || !deps.getContentSyncService) {
    throw new Error("RouteDependencies must be provided with getContentSyncService");
  }

  // List Google Drive documents
  router.get(
    "/google-drive/documents",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const folderId = req.query.folderId as string | undefined;

        const documents = await driveController.listGoogleDriveDocuments(userId, folderId);
        res.json(documents);
      } catch (error: any) {
        logger.error("Error listing Google Docs:", error);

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

        res.status(500).json({ message: "Failed to list Google Docs" });
      }
    },
  );

  // Google Drive webhook endpoint for push notifications
  router.post("/webhooks/google-drive", async (req: any, res) => {
    try {
      const channelId = req.get("X-Goog-Channel-ID");
      const resourceState = req.get("X-Goog-Resource-State");
      const resourceId = req.get("X-Goog-Resource-ID");

      logger.info("[DriveWebhook] Received notification:", {
        channelId,
        resourceState,
        resourceId,
        timestamp: new Date().toISOString(),
      });

      // Respond immediately to Google
      res.status(200).send("OK");

      // Process webhook asynchronously
      (async () => {
        try {
          await driveController.handleDriveWebhook(channelId, resourceState, deps);
        } catch (error) {
          logger.error("[DriveWebhook] Error processing webhook:", error);
        }
      })();
    } catch (error: any) {
      logger.error("[DriveWebhook] Error handling webhook:", error);
      res.status(200).send("OK");
    }
  });

  return router;
}
