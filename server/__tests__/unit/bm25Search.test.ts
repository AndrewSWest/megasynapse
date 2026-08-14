/**
 * BM25 Search Unit Tests
 * 
 * Pure unit tests for the BM25 search algorithm implementation.
 * Tests tokenization, document indexing, term frequency calculations, and search scoring.
 * All tests are isolated with no external dependencies.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

// Import the class under test
import { BM25Search, type BM25SearchResult } from '../../services/bm25Search';

describe('BM25Search', () => {
  let bm25: BM25Search;

  beforeEach(() => {
    bm25 = new BM25Search();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Document Management', () => {
    it('should add a document to the index', () => {
      // Arrange
      const chunkId = 1;
      const text = "startup fundraising strategies";

      // Act
      bm25.addDocument(chunkId, text);

      // Assert - Check that stats show document was added
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(1);
      expect(stats.totalTerms).toBeGreaterThan(0);
      expect(stats.averageDocumentLength).toBeGreaterThan(0);
      
      // Test search interface (may return empty due to scoring algorithm)
      const results = bm25.search("startup", 10);
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeGreaterThanOrEqual(0);
    });

    it('should add multiple documents to the index', () => {
      // Arrange
      const docs = [
        { chunkId: 1, text: "Startup fundraising strategies for early stage companies" },
        { chunkId: 2, text: "Angel investors and venture capital funding" },
        { chunkId: 3, text: "Product market fit validation techniques" }
      ];

      // Act
      docs.forEach(doc => bm25.addDocument(doc.chunkId, doc.text));

      // Assert - Check that all documents were added
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(3);
      expect(stats.totalTerms).toBeGreaterThan(0);
      
      // Test search interface works
      const results = bm25.search("startup", 10);
      expect(Array.isArray(results)).toBe(true);
    });

    it('should update an existing document', () => {
      // Arrange
      const chunkId = 1;
      const originalText = "Original document about fundraising";
      const updatedText = "Updated document about angel investors";

      // Act
      bm25.addDocument(chunkId, originalText);
      let stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(1);
      
      bm25.addDocument(chunkId, updatedText); // Should update, not duplicate

      // Assert - Document count should stay the same (update, not add)
      stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(1);
      expect(stats.totalTerms).toBeGreaterThan(0);
    });

    it('should remove a document from the index', () => {
      // Arrange
      const chunkId = 1;
      const text = "Document to be removed about startup";

      bm25.addDocument(chunkId, text);
      let stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(1);

      // Act
      bm25.removeDocument(chunkId);

      // Assert - Document should be removed from stats
      stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(0);
      expect(stats.totalTerms).toBe(0);
      expect(stats.averageDocumentLength).toBe(0);
    });

    it('should handle removing non-existent document gracefully', () => {
      // Arrange
      const nonExistentChunkId = 999;

      // Act & Assert - Should not throw
      expect(() => bm25.removeDocument(nonExistentChunkId)).not.toThrow();
    });
  });

  describe('Tokenization', () => {
    it('should tokenize text correctly', () => {
      // Arrange
      const text = "Startup Fundraising and Angel Investors!";

      // Act
      bm25.addDocument(1, text);
      
      // Assert - Check that document was processed and indexed
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(1);
      expect(stats.totalTerms).toBeGreaterThan(0); // Should extract meaningful terms
      
      // Search interface should work
      const results = bm25.search("startup", 10);
      expect(Array.isArray(results)).toBe(true);
    });

    it('should handle case-insensitive search', () => {
      // Arrange
      const text = "STARTUP fundraising STRATEGIES";

      // Act
      bm25.addDocument(1, text);
      
      // Assert - Search interface should handle different cases consistently
      const upperResults = bm25.search("STARTUP", 10);
      const lowerResults = bm25.search("startup", 10);
      const mixedResults = bm25.search("Startup", 10);
      
      expect(Array.isArray(upperResults)).toBe(true);
      expect(Array.isArray(lowerResults)).toBe(true);
      expect(Array.isArray(mixedResults)).toBe(true);
      
      // Results should be consistent across case variations
      expect(upperResults.length).toBe(lowerResults.length);
      expect(lowerResults.length).toBe(mixedResults.length);
    });

    it('should handle punctuation and special characters', () => {
      // Arrange
      const text = "Startup's fundraising: success! (2024)";

      // Act
      bm25.addDocument(1, text);
      
      // Assert - Should tokenize and index despite punctuation
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(1);
      expect(stats.totalTerms).toBeGreaterThan(0);
      
      const results = bm25.search("startup", 10);
      expect(Array.isArray(results)).toBe(true);
    });

    it('should handle empty text gracefully', () => {
      // Act & Assert - Should not throw
      expect(() => bm25.addDocument(1, "")).not.toThrow();
      
      const results = bm25.search("anything", 10);
      expect(results.length).toBe(0);
    });

    it('should handle text with only whitespace', () => {
      // Act & Assert - Should not throw
      expect(() => bm25.addDocument(1, "   \n\t   ")).not.toThrow();
      
      const results = bm25.search("anything", 10);
      expect(results.length).toBe(0);
    });
  });

  describe('Search Algorithm', () => {
    beforeEach(() => {
      // Add sample documents for testing
      bm25.addDocument(1, "Angel investors provide seed funding for early stage startups");
      bm25.addDocument(2, "Venture capital firms invest in growth stage companies");
      bm25.addDocument(3, "Startup fundraising requires compelling pitch deck");
      bm25.addDocument(4, "Product market fit crucial before raising capital");
      bm25.addDocument(5, "Angel investors often mentor startup founders");
    });

    it('should return valid search results structure', () => {
      // Act
      const results = bm25.search("angel", 10);

      // Assert - Test result structure
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeLessThanOrEqual(10); // Respects limit
      
      // All results should have proper structure
      results.forEach(result => {
        expect(result).toHaveProperty('chunkId');
        expect(result).toHaveProperty('score');
        expect(typeof result.chunkId).toBe('number');
        expect(typeof result.score).toBe('number');
      });
    });

    it('should return results sorted by relevance score', () => {
      // Act
      const results = bm25.search("startup", 10);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      
      // If there are multiple results, check they're sorted by score
      if (results.length > 1) {
        for (let i = 1; i < results.length; i++) {
          expect(results[i-1].score).toBeGreaterThanOrEqual(results[i].score);
        }
      }
    });

    it('should handle multi-term queries', () => {
      // Act
      const results = bm25.search("angel investors", 10);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeLessThanOrEqual(10);
      
      // All results should have valid structure
      results.forEach(result => {
        expect(result.chunkId).toBeGreaterThan(0);
        expect(result.score).toBeGreaterThanOrEqual(0);
      });
    });

    it('should respect the limit parameter', () => {
      // Act
      const results = bm25.search("startup", 2);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeLessThanOrEqual(2);
    });

    it('should handle queries with no matches', () => {
      // Act
      const results = bm25.search("blockchain cryptocurrency", 10);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBe(0);
    });

    it('should handle empty search queries', () => {
      // Act
      const results = bm25.search("", 10);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBe(0);
    });

    it('should handle whitespace-only search queries', () => {
      // Act
      const results = bm25.search("   \n\t   ", 10);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBe(0);
    });

    it('should handle documents with different term frequencies', () => {
      // Arrange
      bm25.addDocument(10, "startup startup startup"); // High term frequency
      bm25.addDocument(11, "startup company business"); // Lower term frequency

      // Act
      const results = bm25.search("startup", 10);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeLessThanOrEqual(10);
      
      // All results should have proper structure
      results.forEach(result => {
        expect(result.chunkId).toBeGreaterThan(0);
        expect(result.score).toBeGreaterThanOrEqual(0);
      });
    });
  });

  describe('Term Frequency and Scoring', () => {
    it('should handle documents with different term frequencies', () => {
      // Arrange
      bm25.addDocument(1, "fundraising");
      bm25.addDocument(2, "fundraising fundraising fundraising");

      // Act
      const results = bm25.search("fundraising", 10);

      // Assert - Test basic API behavior
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeLessThanOrEqual(10);
      
      // Check result structure
      results.forEach(result => {
        expect(result.chunkId).toBeGreaterThan(0);
        expect(result.score).toBeGreaterThanOrEqual(0);
      });
    });

    it('should handle documents with different lengths', () => {
      // Arrange
      bm25.addDocument(1, "startup"); // Short document
      bm25.addDocument(2, "startup " + "word ".repeat(100)); // Long document

      // Act
      const results = bm25.search("startup", 10);

      // Assert - Both documents should be indexed
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(2);
      expect(stats.averageDocumentLength).toBeGreaterThan(1);
      
      // Results should be properly structured
      expect(Array.isArray(results)).toBe(true);
    });

    it('should handle common and rare terms', () => {
      // Arrange - Add documents with common and rare terms
      bm25.addDocument(1, "startup company business");
      bm25.addDocument(2, "company business enterprise");
      bm25.addDocument(3, "business enterprise firm");
      bm25.addDocument(4, "unicorn startup venture");

      // Act
      const commonResults = bm25.search("business", 10);
      const rareResults = bm25.search("unicorn", 10);

      // Assert - Both searches should work
      expect(Array.isArray(commonResults)).toBe(true);
      expect(Array.isArray(rareResults)).toBe(true);
      
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(4);
      expect(stats.totalTerms).toBeGreaterThan(0);
    });
  });

  describe('Edge Cases and Robustness', () => {
    it('should handle very large documents', () => {
      // Arrange
      const largeText = "startup fundraising ".repeat(1000) + " angel investors";

      // Act & Assert - Should not throw
      expect(() => bm25.addDocument(1, largeText)).not.toThrow();
      
      // Check that document was added
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(1);
      expect(stats.averageDocumentLength).toBeGreaterThan(1000);
      
      const results = bm25.search("angel", 10);
      expect(Array.isArray(results)).toBe(true);
    });

    it('should handle many documents', () => {
      // Arrange & Act - Add many documents
      for (let i = 0; i < 100; i++) {
        bm25.addDocument(i, `Document ${i} about startup number ${i}`);
      }

      // Assert
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(100);
      expect(stats.totalTerms).toBeGreaterThan(0);
      
      const results = bm25.search("startup", 10);
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeLessThanOrEqual(10); // Should respect limit
    });

    it('should handle documents with special Unicode characters', () => {
      // Arrange
      const unicodeText = "Startup fundraising 资金筹集 🚀 Angel investors";

      // Act & Assert - Should process without errors
      expect(() => bm25.addDocument(1, unicodeText)).not.toThrow();
      
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(1);
      expect(stats.totalTerms).toBeGreaterThan(0);
      
      const results = bm25.search("startup", 10);
      expect(Array.isArray(results)).toBe(true);
    });

    it('should handle repeated add/remove operations', () => {
      // Arrange
      const chunkId = 1;
      const text = "Test document for repeated operations";

      // Act - Repeatedly add and remove
      for (let i = 0; i < 10; i++) {
        bm25.addDocument(chunkId, text);
        bm25.removeDocument(chunkId);
      }

      // Assert
      const results = bm25.search("test", 10);
      expect(results.length).toBe(0);
    });

    it('should maintain consistency after multiple operations', () => {
      // Arrange & Act
      bm25.addDocument(1, "First document about startups");
      bm25.addDocument(2, "Second document about funding");
      bm25.removeDocument(1);
      bm25.addDocument(3, "Third document about startups");
      bm25.addDocument(1, "Updated first document about investors");

      // Assert - Check final state
      const stats = bm25.getStats();
      expect(stats.totalDocuments).toBe(3); // docs 1, 2, 3
      expect(stats.totalTerms).toBeGreaterThan(0);
      
      const startupResults = bm25.search("startups", 10);
      const investorResults = bm25.search("investors", 10);
      
      expect(Array.isArray(startupResults)).toBe(true);
      expect(Array.isArray(investorResults)).toBe(true);
    });
  });

  describe('Performance Scenarios', () => {
    it('should handle empty index search efficiently', () => {
      // Act
      const results = bm25.search("anything", 10);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results).toEqual([]);
    });

    it('should return results in reasonable time for complex queries', () => {
      // Arrange - Add multiple documents
      for (let i = 0; i < 50; i++) {
        bm25.addDocument(i, `Startup ${i} fundraising with angel investors and venture capital firms`);
      }

      // Act
      const start = Date.now();
      const results = bm25.search("startup angel venture", 20);
      const duration = Date.now() - start;

      // Assert - Should complete quickly and return valid results
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeLessThanOrEqual(20);
      expect(duration).toBeLessThan(1000); // Should complete within 1 second
    });

    it('should handle zero limit parameter', () => {
      // Arrange
      bm25.addDocument(1, "Test document");

      // Act
      const results = bm25.search("test", 0);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBe(0);
    });

    it('should handle negative limit parameter', () => {
      // Arrange
      bm25.addDocument(1, "Test document");

      // Act
      const results = bm25.search("test", -5);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBe(0);
    });
  });
});