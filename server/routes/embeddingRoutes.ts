import { Router } from "express";
import { storage } from "../storage";
import { logger } from "../utils/logger";
import { createEmbeddingJobService } from "../services/embeddingJobService";

export default function createEmbeddingRoutes(isAuthenticated: any) {
  const router = Router();

  // Get embedding status for a document
  router.get(
    "/documents/:id/embedding-status",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const documentId = parseInt(req.params.id);
        
        if (isNaN(documentId)) {
          return res.status(400).json({ message: "Invalid document ID" });
        }

        // Verify document ownership
        const document = await storage.getDocument(documentId);
        if (!document || document.userId !== userId) {
          return res.status(404).json({ message: "Document not found" });
        }

        const embeddingJobService = createEmbeddingJobService(
          req.container.embeddingModel,
        );
        const status = await embeddingJobService.getJobStatus(documentId);
        res.json(status);
      } catch (error) {
        logger.error("Error getting embedding status:", error);
        res.status(500).json({ message: "Failed to get embedding status" });
      }
    },
  );

  // Create/queue embedding job for a document
  router.post(
    "/documents/:id/embed",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const documentId = parseInt(req.params.id);
        const { trigger = "manual_retry" } = req.body;
        
        if (isNaN(documentId)) {
          return res.status(400).json({ message: "Invalid document ID" });
        }

        // Verify document ownership
        const document = await storage.getDocument(documentId);
        if (!document || document.userId !== userId) {
          return res.status(404).json({ message: "Document not found" });
        }

        const embeddingJobService = createEmbeddingJobService(
          req.container.embeddingModel,
        );
        const job = await embeddingJobService.enqueueJob(
          documentId,
          userId,
          trigger,
        );
        res.json({
          message: "Embedding job queued successfully",
          jobId: job.id,
          status: "pending",
        });
      } catch (error) {
        logger.error("Error queuing embedding job:", error);
        res.status(500).json({ message: "Failed to queue embedding job" });
      }
    },
  );

  // Retry a failed embedding job
  router.post("/jobs/:id/retry", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const jobId = parseInt(req.params.id);
      
      if (isNaN(jobId)) {
        return res.status(400).json({ message: "Invalid job ID" });
      }

      // Verify job ownership
      const job = await storage.getEmbeddingJob(jobId);
      if (!job || job.userId !== userId) {
        return res.status(404).json({ message: "Job not found" });
      }

      const embeddingJobService = createEmbeddingJobService(
        req.container.embeddingModel,
      );
      await embeddingJobService.retryJob(jobId);
      res.json({ message: "Job retry queued successfully" });
    } catch (error) {
      logger.error("Error retrying job:", error);
      res.status(500).json({ message: "Failed to retry job" });
    }
  });

  return router;
}
