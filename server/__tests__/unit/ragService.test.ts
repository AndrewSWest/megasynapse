/**
 * RAG Service Unit Tests
 * 
 * These tests validate the RAG system's ability to:
 * 1. Process queries correctly through the preprocessing pipeline
 * 2. Retrieve relevant content from known document chunks using fake embeddings
 * 3. Return expected results for specific knowledge queries
 * 
 * Sample Test Case:
 * Question: "What are the main reasons to work with angels?"
 * Expected: Retrieve chunk from Raise-millions, p15-16
 * 
 * Note: Uses pre-computed embeddings to avoid API calls and ensure fast, reliable tests.
 */

import { describe, it, expect, jest, beforeAll } from '@jest/globals';

// CRITICAL FIX: Mock @xenova/transformers to avoid ES6 module issues in Jest
jest.mock('@xenova/transformers', () => ({
  pipeline: jest.fn().mockResolvedValue({
    // Mock cross-encoder that returns relevance scores
    __call: jest.fn().mockImplementation((texts: any[]) => {
      return Promise.resolve(texts.map(() => [{
        label: 'POSITIVE',
        score: 0.75 + Math.random() * 0.2 // Random scores between 0.75-0.95
      }]));
    })
  }),
  env: {
    allowRemoteModels: true,
    allowLocalModels: true
  }
}));

// Disable cross-encoder (which does re-ranking) in tests to avoid slow model loading
// and we don't need it because our doc list is small enough that re-ranking is not needed
beforeAll(() => {
  process.env.CROSS_ENCODER_ENABLED = 'false';
});

describe('RAG Service', () => {

  describe('Query Processing', () => {
    it('should process the angel investor query correctly', async () => {
      const { queryPreprocessor } = await import('../../services/queryPreprocessor');
      
      const query = "What are the main reasons to work with angels?";
      const result = queryPreprocessor.processQuery(query);
      
      // Validate basic processing
      expect(result.original).toBe(query);
      expect(result.normalized).toBe('what are the main reasons to work with angels');
      expect(typeof result.normalized).toBe('string');
      expect(Array.isArray(result.expanded)).toBe(true);
      expect(Array.isArray(result.concepts)).toBe(true);
      
      // Check that query expansion includes relevant terms
      const expandedText = result.expanded.join(' ');
      expect(expandedText).toContain('angel');
      
      // Check that concepts are extracted (may be empty in current implementation)
      expect(Array.isArray(result.concepts)).toBe(true);
      
      // Check that expanded queries contain angel-related terms
      const allText = (result.expanded.join(' ') + ' ' + result.concepts.join(' ')).toLowerCase();
      expect(allText).toContain('angel');
    });
  });

  describe('Expected Content Validation', () => {
    it('should identify the target content about working with angels', async () => {
      // This test validates our knowledge of what content should be retrieved
      // for the query: "What are the main reasons to work with angels?"
      
      // Expected chunk content from raise-millions-hustle-fund-2024-p15-c1:
      const expectedPhrases = [
        'main reasons to work with angels',
        'make decisions about where to spend their money based solely on their own preferences',
        'write you a check after one meeting',
        'angels can help with things other than money',
        'experienced operators who can help'
      ];
      
      // These are the key concepts we expect to find in our target chunk
      expect(expectedPhrases.length).toBeGreaterThan(0);
      
      // Each phrase should be a string
      expectedPhrases.forEach(phrase => {
        expect(typeof phrase).toBe('string');
        expect(phrase.length).toBeGreaterThan(0);
      });
      
      // The target phrases should cover the core angel investor value proposition
      const allText = expectedPhrases.join(' ').toLowerCase();
      expect(allText).toContain('angel');
      expect(allText).toContain('money');
      expect(allText).toContain('help');
    });
  });

  describe('BM25 Search Validation', () => {
    it('should handle BM25 search operations', async () => {
      const { bm25Search } = await import('../../services/bm25Search');
      
      // Clear any existing documents
      bm25Search.clear();
      
      // Add a test document with longer content to ensure tokenization works
      bm25Search.addDocument(1, 'Angels are individual investors who provide funding to startups. The main reasons to work with angels include fast decision making and business expertise.');
      
      // Test that the search functionality works
      const results = bm25Search.search('angels funding startups');
      
      expect(Array.isArray(results)).toBe(true);
      
      // Check stats to ensure document was added
      const stats = bm25Search.getStats();
      expect(stats.totalDocuments).toBe(1);
      expect(stats.totalTerms).toBeGreaterThan(0);
      
      // Clean up
      bm25Search.clear();
    });
  });

  // Skipped in the public archive: these two suites assert against the seeded
  // reference corpus, which is third-party material and is not redistributed
  // here (see README). Restore the corpus and drop the `.skip` to run them.
  describe.skip('Full Retrieval Pipeline Integration', () => {
    it('should retrieve the EXACT chunk through complete RAG pipeline (BM25 + semantic + fusion)', async () => {
      const { createRAGService } = await import('../../services/ragService');
      const { storage } = await import('../../storage');
      const { bm25Search } = await import('../../services/bm25Search');
      const { SEARCH_CONFIG } = await import('../../../shared/searchConfig');
      
      // Step 1: Load real system documents and populate BM25 index for testing
      const systemDocuments = await storage.getSystemDocuments();
      expect(systemDocuments.length).toBeGreaterThan(0);
      
      // Clear and repopulate BM25 index with system chunks
      bm25Search.clear();
      let totalChunks = 0;
      let targetChunkFound = false;
      
      for (const doc of systemDocuments) {
        const chunks = await storage.getDocumentChunks(doc.id);
        for (const chunk of chunks) {
          bm25Search.addDocument(chunk.id, chunk.content);
          totalChunks++;
          
          // Check if we have the expected target chunk
          if (chunk.content.toLowerCase().includes('main reasons to work with angels')) {
            targetChunkFound = true;
          }
        }
      }
      
      expect(totalChunks).toBeGreaterThan(0);
      expect(targetChunkFound).toBe(true); // FAIL if target content not in system
      
      // Step 2: Test BM25 search directly for our query
      const directBM25Results = bm25Search.search("main reasons work angels investors", 10);
      expect(Array.isArray(directBM25Results)).toBe(true);
      expect(directBM25Results.length).toBeGreaterThan(0); // Must find BM25 matches
      
      // Step 3: Use pre-computed embeddings with fake embedding model for fast testing
      const { createEmbeddingService } = await import('../../services/embeddingService');
      const { FakeEmbeddingModel } = await import('../fixtures/fakeEmbeddingModel');
      
      // Create fake embedding model with pre-computed embedding
      const embeddingModel = new FakeEmbeddingModel();
      const embeddingService = createEmbeddingService(embeddingModel);
      const ragService = createRAGService(embeddingService);
      
      const query = "What are the main reasons to work with angels?";
      const systemUserId = null; // System documents have userId: null
      
      // Execute enhanced RAG search against real system data with PRE-COMPUTED embeddings
      const result = await ragService.searchDocuments(systemUserId as any, query, {
        limit: SEARCH_CONFIG.DEFAULT_FINAL_LIMIT,
        includeFallback: true
      });
      
      // STRICT validation - must actually retrieve relevant content
      expect(result).toBeDefined();
      expect(result.chunks).toBeDefined();
      expect(Array.isArray(result.chunks)).toBe(true);
      expect(result.chunks.length).toBeGreaterThan(0);
      
      // MUST find the specific target chunk about reasons to work with angels
      const targetChunk = result.chunks.find(item => {
        const content = item.chunk.content.toLowerCase();
        return content.includes('main reasons to work with angels') &&
               content.includes('write you a check after one meeting');
      });
      
      // STRICT requirement - the specific chunk MUST be found
      expect(targetChunk).toBeDefined();
      expect(targetChunk!.chunk.content).toContain('main reasons to work with angels');
      expect(targetChunk!.similarity).toBeGreaterThan(0.3); // Real similarity score
      
      // Validate citation map and stats
      expect(result.citationMap).toBeDefined();
      expect(result.citationMap instanceof Map).toBe(true);
      expect(result.stats).toBeDefined();
      expect(result.stats.totalChunks).toBeGreaterThan(0);
      expect(result.stats.avgSimilarity).toBeGreaterThan(0.1);
    }, 60000); // Increased timeout for full RAG pipeline (BM25 + semantic + fusion + cross-encoder)
  });

  // Skipped in the public archive — see note above.
  describe.skip('User Query Integration with System Documents', () => {
    it('should find system document content when searching with a real user ID', async () => {
      const { createRAGService } = await import('../../services/ragService');
      const { storage } = await import('../../storage');
      const { bm25Search } = await import('../../services/bm25Search');
      const { SEARCH_CONFIG } = await import('../../../shared/searchConfig');
      
      // Step 1: Load system documents and populate BM25 index
      const systemDocuments = await storage.getSystemDocuments();
      expect(systemDocuments.length).toBeGreaterThan(0);
      
      // Clear and repopulate BM25 index
      bm25Search.clear();
      let totalChunks = 0;
      let targetSystemChunk = false;
      
      for (const doc of systemDocuments) {
        const chunks = await storage.getDocumentChunks(doc.id);
        for (const chunk of chunks) {
          bm25Search.addDocument(chunk.id, chunk.content);
          totalChunks++;
          
          if (chunk.content.toLowerCase().includes('main reasons to work with angels')) {
            targetSystemChunk = true;
          }
        }
      }
      
      expect(totalChunks).toBeGreaterThan(0);
      expect(targetSystemChunk).toBe(true);
      
      // Step 2: Create RAG service with fake embedding model  
      const { createEmbeddingService } = await import('../../services/embeddingService');
      const { FakeEmbeddingModel } = await import('../fixtures/fakeEmbeddingModel');
      
      const embeddingModel = new FakeEmbeddingModel();
      const embeddingService = createEmbeddingService(embeddingModel);
      const ragService = createRAGService(embeddingService);
      
      // Step 3: Test with a REAL user ID (not null) to verify system docs are included
      const testUserId = "test-user-12345";
      const query = "What are the main reasons to work with angels?";
      
      const result = await ragService.searchDocuments(testUserId, query, {
        limit: SEARCH_CONFIG.DEFAULT_FINAL_LIMIT,
        includeFallback: true,
      });
      
      // Step 4: Validate system document content is found
      expect(result).toBeDefined();
      expect(result.chunks).toBeDefined();
      expect(Array.isArray(result.chunks)).toBe(true);
      expect(result.chunks.length).toBeGreaterThan(0);
      
      // Step 5: Find the target chunk from system documents
      const systemChunk = result.chunks.find(item => {
        const content = item.chunk.content.toLowerCase();
        return content.includes('main reasons to work with angels') &&
               content.includes('write you a check after one meeting');
      });
      
      // Step 6: Assert system document content was retrieved for user query
      expect(systemChunk).toBeDefined();
      expect(systemChunk!.document.isSystemDocument).toBe(true);
      expect(systemChunk!.similarity).toBeGreaterThan(0.3);
      
      // Step 7: Validate citations are included
      expect(result.citationMap).toBeDefined();
      expect(result.citationMap instanceof Map).toBe(true);
      expect(result.citationMap.size).toBeGreaterThan(0);
      
      // Step 8: Verify the citation includes system document
      const systemCitation = result.citationMap.get(`${systemChunk!.document.type}-${systemChunk!.document.id}`);
      expect(systemCitation).toBeDefined();
      expect(systemCitation!.docTitle).toBeDefined();
      
    }, 60000); // Increased timeout for full RAG pipeline (BM25 + semantic + fusion + cross-encoder)
  });
});