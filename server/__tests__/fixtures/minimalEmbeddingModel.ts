/**
 * MinimalEmbeddingModel for zero-cost CI testing
 * Generates minimal (zero-vector) embeddings for any content
 * Used during seeding to populate documents without API calls
 */
import {
  EmbeddingModel,
  EmbeddingRequest,
  EmbeddingResult,
  EmbeddingBatch
} from '../../adapters/interfaces/embeddingModel';

export class MinimalEmbeddingModel implements EmbeddingModel {
  private readonly dimension: number = 1536;

  async generateEmbeddings(requests: EmbeddingRequest[]): Promise<EmbeddingBatch> {
    const results: EmbeddingResult[] = requests.map(request => ({
      chunkId: request.chunkId,
      chunkIndex: request.chunkIndex,
      embedding: new Array(this.dimension).fill(0),
      tokenCount: Math.ceil(request.content.length / 4)
    }));

    const totalTokens = results.reduce((sum, result) => sum + result.tokenCount, 0);

    return {
      results,
      totalTokens,
      requestCount: requests.length
    };
  }

  estimateTokenCount(text: string): number {
    // Simple estimation: ~4 characters per token
    return Math.ceil(text.length / 4);
  }

  getModelMetadata() {
    return {
      modelId: 'minimal-embedding-model',
      dimension: this.dimension,
      createdAt: new Date().toISOString()
    };
  }
}
