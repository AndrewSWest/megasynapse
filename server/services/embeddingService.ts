import {
  EmbeddingModel,
  EmbeddingRequest,
  EmbeddingResult,
  EmbeddingBatch
} from "../adapters/interfaces/embeddingModel";
import { logger } from '../utils/logger';

// Re-export types for backward compatibility
export { EmbeddingRequest, EmbeddingResult, EmbeddingBatch } from "../adapters/interfaces/embeddingModel";

/**
 * Simplified EmbeddingService that delegates to EmbeddingModel adapter
 * This service provides a clean interface for embedding operations
 * while the actual embedding logic is handled by the injected adapter
 */

export class EmbeddingService {
  private embeddingModel: EmbeddingModel;

  constructor(embeddingModel: EmbeddingModel) {
    this.embeddingModel = embeddingModel;
  }

  /**
   * Generate embeddings for a batch of text chunks
   * Delegates all processing to the injected EmbeddingModel adapter
   */
  async generateEmbeddings(requests: EmbeddingRequest[]): Promise<EmbeddingBatch> {
    try {
      return await this.embeddingModel.generateEmbeddings(requests);
    } catch (error) {
      logger.error('[EmbeddingService] Failed to generate embeddings:', error);
      throw error;
    }
  }

  /**
   * Estimate token count for a text string
   * Delegates to the injected EmbeddingModel adapter
   */
  estimateTokenCount(text: string): number {
    return this.embeddingModel.estimateTokenCount(text);
  }







}

// Factory function to create EmbeddingService with injected adapter
export function createEmbeddingService(embeddingModel: EmbeddingModel): EmbeddingService {
  return new EmbeddingService(embeddingModel);
}