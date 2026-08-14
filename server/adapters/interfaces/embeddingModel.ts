// Embedding Model Adapter Interface
// Pure interface definitions with no SDK dependencies

export interface EmbeddingRequest {
  content: string;
  chunkId: number;
  chunkIndex: number;
}

export interface EmbeddingResult {
  chunkId: number;
  chunkIndex: number;
  embedding: number[];
  tokenCount: number;
}

export interface EmbeddingBatch {
  results: EmbeddingResult[];
  totalTokens: number;
  requestCount: number;
}

// Embedding Model Adapter Interface
export interface EmbeddingModel {
  generateEmbeddings(requests: EmbeddingRequest[]): Promise<EmbeddingBatch>;
  estimateTokenCount(text: string): number;
}

// Domain errors (no SDK error leakage)
export class EmbeddingModelError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'EmbeddingModelError';
  }
}