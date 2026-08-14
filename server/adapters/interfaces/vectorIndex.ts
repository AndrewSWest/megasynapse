// Vector Index Adapter Interface
// Pure interface definitions with no SDK dependencies

export interface VectorSearchOptions {
  limit?: number;
  similarityThreshold?: number;
  includeFallback?: boolean;
}

export interface VectorSearchResult {
  chunkId: number;
  chunkIndex: number;
  content: string;
  similarity: number;
  documentId: number;
  documentTitle: string;
  documentType: string;
  sourceId?: string;
  pageNumber?: number;
  isFresh: boolean;
}

export interface VectorUpsertRequest {
  chunkId: number;
  embedding: number[];
  model: string;
}

// Vector Index Adapter Interface
export interface VectorIndex {
  search(userId: string, queryEmbedding: number[], options?: VectorSearchOptions): Promise<VectorSearchResult[]>;
  upsert(requests: VectorUpsertRequest[]): Promise<void>;
  deleteByDocument(documentId: number): Promise<void>;
  getEmbeddingStats(userId: string): Promise<{
    totalDocuments: number;
    embeddedDocuments: number;
    totalChunks: number;
    freshEmbeddings: number;
    staleEmbeddings: number;
  }>;
}

// Domain errors (no SDK error leakage)
export class VectorIndexError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'VectorIndexError';
  }
}