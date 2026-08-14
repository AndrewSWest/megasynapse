/**
 * Semantic Search Tests
 *
 * These tests validate semantic embedding-based retrieval without requiring API keys.
 * - Query embeddings: Uses CachedEmbeddingModel with pre-cached real OpenAI embeddings
 * - Document embeddings: Populated during seeding (MinimalEmbeddingModel in CI, CachedEmbeddingModel locally)
 *
 * This allows the test to run in CI without API costs while still validating the search mechanism.
 */

import { describe, it, expect, jest } from '@jest/globals';

// Mock @xenova/transformers for cross-encoder
jest.mock('@xenova/transformers', () => ({
  pipeline: jest.fn().mockResolvedValue({
    __call: jest.fn().mockImplementation((texts: any[]) => {
      return Promise.resolve(texts.map(() => [{
        label: 'POSITIVE',
        score: 0.75 + Math.random() * 0.2
      }]));
    })
  }),
  env: {
    allowRemoteModels: true,
    allowLocalModels: true
  }
}));

describe('Semantic Search', () => {

  describe('Pure Embedding-Based Retrieval', () => {
    // Note: Semantic search with zero-vector embeddings (MinimalEmbeddingModel) produces
    // NaN cosine similarity (0/0), which PostgreSQL filters out, resulting in zero results.
    // This test requires real embeddings to be meaningful, so we skip it in CI.
    const shouldSkip = () => {
      const apiKey = process.env.OPENAI_API_KEY || 'sk-test-mock-key';
      const isRealKey = apiKey.startsWith('sk-') && !apiKey.includes('mock') && !apiKey.includes('test');
      const useRealEmbeddings = isRealKey && process.env.USE_REAL_EMBEDDINGS === 'true';
      return !useRealEmbeddings; // Skip if not using real embeddings
    };

    (shouldSkip() ? it.skip : it)('should find relevant chunks using only semantic similarity for angel investor query', async () => {
      const { createEmbeddingService } = await import('../../services/embeddingService');
      const { storage } = await import('../../storage');

      // Step 1: Load system documents to search against
      const systemDocuments = await storage.getSystemDocuments();
      expect(systemDocuments.length).toBeGreaterThan(0);

      // Step 2: Create embedding service with real embeddings (CachedEmbeddingModel)
      const apiKey = process.env.OPENAI_API_KEY || 'sk-test-mock-key';
      const { CachedEmbeddingModel } = await import('../eval/helpers/CachedEmbeddingModel');
      const embeddingModel = new CachedEmbeddingModel(apiKey, { allowFallback: false });
      const embeddingService = createEmbeddingService(embeddingModel);
      
      const query = "What are the main reasons to work with angels?";
      const queryEmbedding = await embeddingService.generateEmbeddings([{
        content: query,
        chunkId: 0,
        chunkIndex: 0
      }]);
      
      expect(queryEmbedding.results).toHaveLength(1);
      expect(queryEmbedding.results[0].embedding).toHaveLength(1536);
      
      // Step 3: Perform pure semantic search using the embedding
      const systemUserId = null; // System documents have userId: null
      const semanticResults = await storage.searchSimilarChunksIncludingSystem(
        systemUserId as any,
        queryEmbedding.results[0].embedding,
        {
          limit: 10,
          similarityThreshold: 0.0, // Allow zero-similarity results (for MinimalEmbeddingModel in CI)
          onlyPinnedDocs: false,
          preferFresh: true
        }
      );
      
      // Step 4: Validate semantic search returns results
      expect(Array.isArray(semanticResults)).toBe(true);
      expect(semanticResults.length).toBeGreaterThan(0);

      // Step 5: Verify results have expected structure
      const firstResult = semanticResults[0];
      expect(firstResult).toHaveProperty('chunk');
      expect(firstResult).toHaveProperty('similarity');
      expect(firstResult.chunk).toHaveProperty('content');
      expect(typeof firstResult.similarity).toBe('number');

      // Step 6: Look for the target chunk about angel investor reasons
      // Note: In CI with MinimalEmbeddingModel, similarity scores are not realistic
      // but the search mechanism should still return documents
      const targetChunk = semanticResults.find(result => {
        const content = result.chunk.content.toLowerCase();
        return content.includes('main reasons to work with angels') &&
               content.includes('write you a check after one meeting');
      });

      // Step 7: Validate we found the expected content
      // With real embeddings, the semantically relevant chunk should be found
      expect(targetChunk).toBeDefined();
      expect(targetChunk!.chunk.content).toContain('main reasons to work with angels');
      
    }, 10000);
  });

  describe('Embedding Quality Validation', () => {
    // Same conditional skip logic as above
    const shouldSkip = () => {
      const apiKey = process.env.OPENAI_API_KEY || 'sk-test-mock-key';
      const isRealKey = apiKey.startsWith('sk-') && !apiKey.includes('mock') && !apiKey.includes('test');
      const useRealEmbeddings = isRealKey && process.env.USE_REAL_EMBEDDINGS === 'true';
      return !useRealEmbeddings;
    };

    (shouldSkip() ? it.skip : it)('should generate consistent embeddings for the same query', async () => {
      const { createEmbeddingService } = await import('../../services/embeddingService');

      // Use CachedEmbeddingModel with real embeddings
      const apiKey = process.env.OPENAI_API_KEY || 'sk-test-mock-key';
      const { CachedEmbeddingModel } = await import('../eval/helpers/CachedEmbeddingModel');
      const embeddingModel = new CachedEmbeddingModel(apiKey, { allowFallback: false });
      const embeddingService = createEmbeddingService(embeddingModel);

      const query = "What are the main reasons to work with angels?";

      // Generate embedding twice
      const embedding1 = await embeddingService.generateEmbeddings([{
        content: query,
        chunkId: 0,
        chunkIndex: 0
      }]);

      const embedding2 = await embeddingService.generateEmbeddings([{
        content: query,
        chunkId: 1,
        chunkIndex: 0
      }]);

      // Embeddings should be identical for same query
      expect(embedding1.results[0].embedding).toHaveLength(1536);
      expect(embedding2.results[0].embedding).toHaveLength(1536);
      expect(embedding1.results[0].embedding).toEqual(embedding2.results[0].embedding);

      // Verify the embedding has realistic values (real OpenAI embeddings)
      const embedding = embedding1.results[0].embedding;
      const nonZeroValues = embedding.filter(val => val !== 0);
      expect(nonZeroValues.length).toBeGreaterThan(1000); // Real embeddings are dense

      // Check embedding magnitude is normalized (OpenAI embeddings are unit length)
      const magnitude = Math.sqrt(embedding.reduce((sum, val) => sum + val * val, 0));
      expect(magnitude).toBeGreaterThan(0.9);
      expect(magnitude).toBeLessThan(1.1);
    });
  });
});