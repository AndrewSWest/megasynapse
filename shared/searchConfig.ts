/**
 * Centralized search configuration for RAG system
 * Used by both live application and tests for consistency
 */
export const SEARCH_CONFIG = {
  // Top-k limits for retrieval methods
  SEMANTIC_TOP_K: 100,
  BM25_TOP_K: 100,

  // Split search: reserved slots for initial retrieval
  CORE_DOCS_RESERVED_SLOTS: 50,  // Initial retrieval slots for core/system documents
  USER_DOCS_RESERVED_SLOTS: 50,  // Initial retrieval slots for user documents

  // Split search: final result allocation (must sum to DEFAULT_FINAL_LIMIT)
  // These ensure both sources survive the full ranking pipeline
  CORE_DOCS_FINAL_SLOTS: 5,  // Final slots reserved for core docs
  USER_DOCS_FINAL_SLOTS: 3,  // Final slots reserved for user docs

  // Final result limits after fusion and reranking
  DEFAULT_FINAL_LIMIT: 8,
  
  // Query generation and processing
  DEFAULT_QUERY_VARIANTS: 3,
  
  // MMR diversity parameter (λ = 0.7 for 70% relevance, 30% diversity)
  MMR_LAMBDA: 0.7,
  
  // Cross-encoder reranking settings
  CROSS_ENCODER_TOP_K: 20, // Rerank top 20 candidates for efficiency
  
  // BM25 parameters
  BM25_K1: 1.2,
  BM25_B: 0.75,
} as const;

export type SearchConfig = typeof SEARCH_CONFIG;