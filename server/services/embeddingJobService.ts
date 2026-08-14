import { storage } from "../storage";
import type { EmbeddingJob, InsertEmbeddingJob } from "@shared/schema";
import { get_encoding } from "@dqbd/tiktoken";
import { EmbeddingModel, type EmbeddingRequest } from "../adapters/interfaces/embeddingModel";
import { logger } from '../utils/logger';

// Initialize tokenizer
const tokenizer = get_encoding("cl100k_base");

export interface DocumentChunkData {
  content: string;
  chunkIndex: number;
  metadata?: Record<string, any>;
  tokenCount: number;
}

export class EmbeddingJobService {
  private workerId: string;
  private isProcessing: boolean = false;
  private pollingInterval: NodeJS.Timeout | null = null;
  private embeddingModel: EmbeddingModel;

  constructor(embeddingModel: EmbeddingModel) {
    this.workerId = `worker-${process.pid}-${Math.random().toString(36).substr(2, 9)}`;
    this.embeddingModel = embeddingModel;
  }

  // Create a new embedding job for a document
  async enqueueJob(
    documentId: number,
    userId: string | null,
    trigger: "new_document" | "document_updated" | "external_import" | "manual_retry"
  ): Promise<EmbeddingJob> {
    const job: InsertEmbeddingJob = {
      documentId,
      userId,
      trigger,
      status: "pending",
      scheduledAt: new Date(),
    };

    const createdJob = await storage.createEmbeddingJob(job);
    
    // Update document embedding status
    await storage.upsertDocumentEmbeddingStatus({
      documentId,
      status: "embedding",
      chunkCount: 0, // Will be updated during processing
      embeddingCount: 0,
    });

    return createdJob;
  }

  // Start the background worker
  startWorker(intervalMs: number = 5000): void {
    if (this.pollingInterval) return;

    
    this.pollingInterval = setInterval(async () => {
      if (!this.isProcessing) {
        await this.processNextJob();
      }
    }, intervalMs);
  }

  // Stop the background worker
  stopWorker(): void {
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
      logger.info(`[EmbeddingJobService] Stopped worker ${this.workerId}`);
    }
  }

  // Process the next available job
  private async processNextJob(): Promise<void> {
    try {
      this.isProcessing = true;
      
      // Claim the next job
      const job = await storage.claimNextJob(this.workerId, 15); // 15-minute lease
      
      if (!job) {
        return; // No jobs available
      }

      
      await this.processJob(job);
      
    } catch (error) {
      logger.error(`[EmbeddingJobService] Error in processNextJob:`, error);
    } finally {
      this.isProcessing = false;
    }
  }

  // Process a specific job
  private async processJob(job: EmbeddingJob): Promise<void> {
    try {
      // Get the document
      const document = await storage.getDocument(job.documentId);
      if (!document) {
        throw new Error(`Document ${job.documentId} not found`);
      }

      if (!document.content) {
        // Mark as completed but with no embeddings
        await storage.updateJobStatus(job.id, "completed");
        await storage.upsertDocumentEmbeddingStatus({
          documentId: job.documentId,
          status: "up_to_date",
          chunkCount: 0,
          embeddingCount: 0,
          lastEmbeddedAt: new Date(),
        });
        return;
      }

      // Step 1: Check if chunks already exist (for system documents pre-chunked by CoreDocumentService)
      let savedChunks = await storage.getDocumentChunks(job.documentId);
      
      if (savedChunks.length === 0) {
        // No existing chunks - create new ones from document.content (for user documents)
        const chunks = this.chunkDocument(document.content);
        
        // Clear old embeddings only if we're creating new chunks
        await this.clearOldEmbeddings(job.documentId);

        // Save new chunks
        savedChunks = await storage.createDocumentChunks(
          chunks.map(chunk => ({
            documentId: job.documentId,
            chunkIndex: chunk.chunkIndex,
            content: chunk.content,
            metadata: chunk.metadata,
            tokenCount: chunk.tokenCount,
          }))
        );
      } else {
        // Chunks already exist - mark any existing embeddings as stale, keep chunks
        const chunkIds = savedChunks.map(chunk => chunk.id);
        if (chunkIds.length > 0) {
          await storage.markEmbeddingsStale(chunkIds);
        }
      }

      // Update status with actual chunk count
      await storage.upsertDocumentEmbeddingStatus({
        documentId: job.documentId,
        status: "embedding",
        chunkCount: savedChunks.length,
        embeddingCount: 0,
      });

      // Step 4: Generate embeddings in batches
      await this.generateEmbeddings(job, savedChunks);

      // Step 5: Mark job as completed
      await storage.updateJobStatus(job.id, "completed");
      await storage.upsertDocumentEmbeddingStatus({
        documentId: job.documentId,
        status: "up_to_date", 
        chunkCount: savedChunks.length,
        embeddingCount: savedChunks.length,
        lastEmbeddedAt: new Date(),
      });

      logger.info(`[EmbeddingJobService] Successfully processed job ${job.id}`);

    } catch (error) {
      logger.error(`[EmbeddingJobService] Job ${job.id} failed:`, error);
      
      // CRITICAL FIX: Always ensure document status is properly updated to prevent status drift
      // Documents should never stay stuck in "embedding" status
      
      // Increment retry count
      const newRetryCount = (job.retryCount || 0) + 1;
      const maxRetries = job.maxRetries || 3;

      if (newRetryCount >= maxRetries) {
        // Mark as permanently failed
        await storage.updateJobStatus(job.id, "failed", {
          errorMessage: error instanceof Error ? error.message : String(error),
          retryCount: newRetryCount,
        });
        
        // CRITICAL: Always update document status to prevent drift
        await storage.upsertDocumentEmbeddingStatus({
          documentId: job.documentId,
          status: "failed",
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      } else {
        // Schedule retry with exponential backoff
        const backoffMinutes = Math.pow(2, newRetryCount - 1) * 5; // 5, 10, 20 minutes
        const scheduledAt = new Date(Date.now() + backoffMinutes * 60 * 1000);
        
        await storage.updateJobStatus(job.id, "pending", {
          errorMessage: error instanceof Error ? error.message : String(error),
          retryCount: newRetryCount,
          scheduledAt,
          lockedBy: null,
          lockedAt: null,
          leaseUntil: null,
          processingStartedAt: null,
        });

        // CRITICAL: Always update document status to prevent drift
        await storage.upsertDocumentEmbeddingStatus({
          documentId: job.documentId,
          status: "needs_update",
          errorMessage: error instanceof Error ? error.message : String(error),
          retryAfter: new Date(Date.now() + backoffMinutes * 60 * 1000),
        });
      }
    }
  }

  // Chunk a document into manageable pieces
  private chunkDocument(content: string): DocumentChunkData[] {
    const chunks: DocumentChunkData[] = [];
    const maxTokensPerChunk = 1000; // Conservative chunk size for embeddings
    const overlapTokens = 100; // Overlap between chunks
    
    // Split by paragraphs first
    const paragraphs = content.split(/\n\s*\n/).filter(p => p.trim());
    
    let currentChunk = "";
    let currentTokenCount = 0;
    let chunkIndex = 0;
    
    for (const paragraph of paragraphs) {
      const paragraphTokens = tokenizer.encode(paragraph).length;
      
      // If adding this paragraph would exceed limit, save current chunk
      if (currentTokenCount + paragraphTokens > maxTokensPerChunk && currentChunk) {
        chunks.push({
          content: currentChunk.trim(),
          chunkIndex,
          tokenCount: currentTokenCount,
          metadata: { 
            paragraphStart: chunkIndex * maxTokensPerChunk,
            paragraphEnd: (chunkIndex * maxTokensPerChunk) + currentTokenCount 
          },
        });
        
        chunkIndex++;
        
        // Start new chunk with overlap
        const words = currentChunk.split(" ");
        const overlapWords = words.slice(-Math.floor(overlapTokens / 4)); // Rough estimation
        currentChunk = overlapWords.join(" ") + " " + paragraph;
        currentTokenCount = tokenizer.encode(currentChunk).length;
      } else {
        // Add paragraph to current chunk
        currentChunk += (currentChunk ? "\n\n" : "") + paragraph;
        currentTokenCount = tokenizer.encode(currentChunk).length;
      }
    }
    
    // Save the last chunk
    if (currentChunk.trim()) {
      chunks.push({
        content: currentChunk.trim(),
        chunkIndex,
        tokenCount: currentTokenCount,
        metadata: { 
          paragraphStart: chunkIndex * maxTokensPerChunk,
          paragraphEnd: (chunkIndex * maxTokensPerChunk) + currentTokenCount 
        },
      });
    }
    
    return chunks;
  }

  // Clear old embeddings for a document
  private async clearOldEmbeddings(documentId: number): Promise<void> {
    // Delete old chunks (this will cascade to embeddings)
    await storage.deleteDocumentChunks(documentId);
  }

  // CRITICAL FIX: Generate embeddings with per-batch progress updates for better UX observability
  private async generateEmbeddings(job: EmbeddingJob, chunks: any[]): Promise<void> {
    try {
      
      // Process in smaller batches to provide progress updates
      const PROGRESS_BATCH_SIZE = 50; // Process 50 chunks at a time for progress updates
      let completedEmbeddings = 0;
      let totalTokensUsed = 0;
      let totalApiCalls = 0;

      for (let i = 0; i < chunks.length; i += PROGRESS_BATCH_SIZE) {
        const batchChunks = chunks.slice(i, i + PROGRESS_BATCH_SIZE);
        
        // Prepare embedding requests for this batch
        const embeddingRequests: EmbeddingRequest[] = batchChunks.map(chunk => ({
          content: chunk.content,
          chunkId: chunk.id,
          chunkIndex: chunk.chunkIndex,
        }));

        logger.info(`[EmbeddingJobService] Processing batch ${Math.floor(i / PROGRESS_BATCH_SIZE) + 1}/${Math.ceil(chunks.length / PROGRESS_BATCH_SIZE)} (${batchChunks.length} chunks)`);

        // Generate embeddings for this batch
        const embeddingBatch = await this.embeddingModel.generateEmbeddings(embeddingRequests);
        
        // Save embeddings to database
        const embeddingData = embeddingBatch.results.map(result => ({
          chunkId: result.chunkId,
          embedding: result.embedding,
          model: "text-embedding-3-small" as const,
          isFresh: true,
        }));

        await storage.createDocumentEmbeddings(embeddingData);
        
        // Update progress counters
        completedEmbeddings += embeddingBatch.results.length;
        totalTokensUsed += embeddingBatch.totalTokens;
        totalApiCalls += embeddingBatch.requestCount;

        // CRITICAL FIX: Update progress per batch for better UX observability
        await storage.updateDocumentEmbeddingStatus(job.documentId, {
          embeddingCount: completedEmbeddings,
        });

        const progressPercent = Math.round((completedEmbeddings / chunks.length) * 100);
        logger.info(`[EmbeddingJobService] Progress: ${completedEmbeddings}/${chunks.length} embeddings (${progressPercent}%) - Batch used ${embeddingBatch.requestCount} API calls, ${embeddingBatch.totalTokens} tokens`);
        
        // Small delay between batches to avoid overwhelming the API
        if (i + PROGRESS_BATCH_SIZE < chunks.length) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }

      logger.info(`[EmbeddingJobService] Successfully completed embedding generation: ${completedEmbeddings} embeddings using ${totalApiCalls} API calls, ${totalTokensUsed} total tokens`);

    } catch (error) {
      logger.error(`[EmbeddingJobService] Failed to generate embeddings:`, error);
      throw error;
    }
  }

  // Get job status for a document
  async getJobStatus(documentId: number): Promise<any> {
    const status = await storage.getDocumentEmbeddingStatus(documentId);
    const jobs = await storage.getJobsForDocument(documentId);
    
    return {
      status: status?.status || "not_embedded",
      chunkCount: status?.chunkCount || 0,
      embeddingCount: status?.embeddingCount || 0,
      errorMessage: status?.errorMessage,
      lastEmbeddedAt: status?.lastEmbeddedAt,
      retryAfter: status?.retryAfter,
      recentJobs: jobs.slice(0, 3), // Last 3 jobs
    };
  }

  // Manually retry a failed job
  async retryJob(jobId: number): Promise<void> {
    await storage.retryFailedJob(jobId);
  }
}

// Factory function to create EmbeddingJobService with injected adapter
export function createEmbeddingJobService(embeddingModel: EmbeddingModel): EmbeddingJobService {
  return new EmbeddingJobService(embeddingModel);
}