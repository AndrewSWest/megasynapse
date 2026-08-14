/**
 * FakeEmbeddingModel for fast testing with pre-computed embeddings
 * Avoids OpenAI API calls during CI/testing while preserving RAG validation
 */
import {
  EmbeddingModel,
  EmbeddingRequest,
  EmbeddingResult,
  EmbeddingBatch
} from '../../adapters/interfaces/embeddingModel';
import queryEmbeddingFixture from './queryEmbedding.json';
import crypto from 'crypto';

export class FakeEmbeddingModel implements EmbeddingModel {
  private readonly fixture: typeof queryEmbeddingFixture;

  constructor() {
    this.fixture = queryEmbeddingFixture;
  }

  async generateEmbeddings(requests: EmbeddingRequest[]): Promise<EmbeddingBatch> {
    // Validate that we're only being asked for the known query
    if (requests.length !== 1) {
      throw new Error(`FakeEmbeddingModel only supports single query: ${this.fixture.query}`);
    }

    const request = requests[0];
    
    // Validate request has content property (RAG uses 'content', not 'text')
    if (!request || !request.content) {
      throw new Error(`FakeEmbeddingModel: Invalid request - missing content property. Got: ${JSON.stringify(request)}`);
    }
    
    // Accept any query about angels and reasons (normalized through RAG pipeline)
    const content = request.content.toLowerCase();
    
    // Check for key concepts: angels, reasons, work
    const hasAngels = content.includes('angel');
    const hasReasons = content.includes('reason');
    const hasWork = content.includes('work');
    
    if (!hasAngels || !hasReasons || !hasWork) {
      throw new Error(
        `FakeEmbeddingModel expects queries about angels and reasons to work with them.\n` +
        `Got: "${request.content}"\n` +
        `Use INTEGRATION_TESTS=1 for other queries`
      );
    }

    // Return the pre-computed embedding (using correct interface format)
    const result: EmbeddingResult = {
      chunkId: request.chunkId,
      chunkIndex: request.chunkIndex,
      embedding: this.fixture.embedding,
      tokenCount: 10
    };

    return {
      results: [result],
      totalTokens: 10, // Estimated tokens for the static query
      requestCount: 1
    };
  }

  estimateTokenCount(text: string): number {
    // Simple estimation for the known query
    if (text.toLowerCase() === this.fixture.normalizedQuery) {
      return 10;
    }
    // Fallback estimation
    return Math.ceil(text.length / 4);
  }

  getModelMetadata() {
    return {
      modelId: this.fixture.metadata.modelId,
      dimension: this.fixture.metadata.dimension,
      createdAt: this.fixture.metadata.createdAt,
      supportedQuery: this.fixture.query
    };
  }
}