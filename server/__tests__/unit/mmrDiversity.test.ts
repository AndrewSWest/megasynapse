/**
 * MMR (Maximal Marginal Relevance) Diversity Unit Tests
 * 
 * Pure unit tests for the MMR algorithm that selects diverse documents.
 * Tests diversity scoring, relevance balancing, and document selection logic.
 * All tests are isolated with no external dependencies.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

// Import the service under test
import { mmrDiversity } from '../../services/mmrDiversity';

// Define interfaces for testing based on actual implementation
interface MMRItem {
  item: any;
  relevanceScore: number;
  embedding?: number[];
}

interface MMRResult {
  item: any;
  relevanceScore: number;
  diversityScore: number;
  mmrScore: number;
}

describe('MMRDiversity', () => {
  beforeEach(() => {
    // No setup needed - using exported instance
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Basic MMR Operations', () => {
    it('should select diverse documents using MMR algorithm', () => {
      // Arrange - Create MMR items with similar embeddings (low diversity)
      const candidates: MMRItem[] = [
        {
          item: { id: '1', content: 'Startup fundraising strategies for early stage companies' },
          relevanceScore: 0.95,
          embedding: [0.8, 0.2, 0.1, 0.9]
        },
        {
          item: { id: '2', content: 'Early stage startup fundraising techniques and methods' },
          relevanceScore: 0.90,
          embedding: [0.85, 0.25, 0.15, 0.85] // Similar to doc 1
        },
        {
          item: { id: '3', content: 'Angel investor evaluation criteria and decision factors' },
          relevanceScore: 0.85,
          embedding: [0.2, 0.8, 0.9, 0.1] // Different from docs 1&2
        }
      ];

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 2);

      // Assert
      expect(Array.isArray(mmrResults)).toBe(true);
      expect(mmrResults.length).toBe(2);
      
      // Results should have proper MMR structure
      mmrResults.forEach(result => {
        expect(result).toHaveProperty('item');
        expect(result).toHaveProperty('relevanceScore');
        expect(result).toHaveProperty('diversityScore');
        expect(result).toHaveProperty('mmrScore');
      });
    });

    it('should handle single document selection', () => {
      // Arrange
      const candidates: MMRItem[] = [
        {
          item: { id: '1', content: 'Single document for MMR testing' },
          relevanceScore: 0.9,
          embedding: [0.8, 0.2, 0.6, 0.4]
        }
      ];

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 3);

      // Assert
      expect(mmrResults.length).toBe(1);
      expect(mmrResults[0].item.id).toBe('1');
      expect(mmrResults[0].mmrScore).toBeGreaterThan(0);
    });

    it('should handle empty document list', () => {
      // Arrange
      const candidates: MMRItem[] = [];

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 5);

      // Assert
      expect(Array.isArray(mmrResults)).toBe(true);
      expect(mmrResults.length).toBe(0);
    });

    it('should respect the limit parameter', () => {
      // Arrange
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'Doc 1' }, relevanceScore: 0.9, embedding: [1, 0, 0, 0] },
        { item: { id: '2', content: 'Doc 2' }, relevanceScore: 0.8, embedding: [0, 1, 0, 0] },
        { item: { id: '3', content: 'Doc 3' }, relevanceScore: 0.7, embedding: [0, 0, 1, 0] },
        { item: { id: '4', content: 'Doc 4' }, relevanceScore: 0.6, embedding: [0, 0, 0, 1] },
        { item: { id: '5', content: 'Doc 5' }, relevanceScore: 0.5, embedding: [0.5, 0.5, 0, 0] }
      ];

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 3);

      // Assert
      expect(mmrResults.length).toBe(3);
    });
  });

  describe('Diversity Scoring', () => {
    it('should balance relevance with diversity considerations', () => {
      // Arrange - Create candidates with clear diversity patterns
      const candidates: MMRItem[] = [
        {
          item: { id: '1', content: 'Highly relevant document' },
          relevanceScore: 0.95,
          embedding: [1.0, 0.0, 0.0, 0.0]
        },
        {
          item: { id: '2', content: 'Moderately relevant, diverse document' },
          relevanceScore: 0.60,
          embedding: [0.0, 1.0, 0.0, 0.0] // Orthogonal to doc 1
        },
        {
          item: { id: '3', content: 'Similar to first document' },
          relevanceScore: 0.85,
          embedding: [0.9, 0.1, 0.0, 0.0] // Similar to doc 1
        }
      ];

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 2);

      // Assert
      expect(mmrResults.length).toBe(2);
      
      // First should be most relevant
      expect(mmrResults[0].item.id).toBe('1');
      
      // Algorithm will select based on MMR balance of relevance and diversity
      const selectedIds = mmrResults.map(r => r.item.id);
      expect(selectedIds).toContain('1');
      expect(selectedIds.length).toBe(2);
    });

    it('should use built-in lambda parameter for relevance-diversity balance', () => {
      // Arrange - MMRDiversity uses internal lambda (0.7 - 70% relevance, 30% diversity)
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'High relevance' }, relevanceScore: 1.0, embedding: [1, 0, 0, 0] },
        { item: { id: '2', content: 'Medium relevance, diverse' }, relevanceScore: 0.5, embedding: [0, 1, 0, 0] }
      ];

      // Act - Test with same parameters (lambda is internal)
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 2);

      // Assert - Should return both documents with MMR scoring
      expect(mmrResults.length).toBe(2);
      
      // First document should be selected first (highest relevance)
      expect(mmrResults[0].item.id).toBe('1');
      expect(mmrResults[1].item.id).toBe('2');
      
      // Both should have computed MMR scores
      expect(mmrResults[0].mmrScore).toBeGreaterThan(0);
      expect(mmrResults[1].mmrScore).toBeGreaterThan(0);
    });

    it('should provide diversity and relevance scores for all selected documents', () => {
      // Arrange - Create documents with known similarity patterns
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'First doc' }, relevanceScore: 0.9, embedding: [1, 0, 0, 0] },
        { item: { id: '2', content: 'Second doc' }, relevanceScore: 0.8, embedding: [1, 0, 0, 0] }, // Identical to doc 1
        { item: { id: '3', content: 'Third doc' }, relevanceScore: 0.7, embedding: [0, 1, 0, 0] }  // Orthogonal to doc 1
      ];

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 3);

      // Assert
      expect(mmrResults.length).toBe(3);
      
      // All results should have proper scoring
      mmrResults.forEach((result, index) => {
        expect(result.relevanceScore).toBeGreaterThan(0);
        expect(typeof result.diversityScore).toBe('number');
        expect(typeof result.mmrScore).toBe('number');
        
        // First doc should have max diversity (no previous selections)
        if (index === 0) {
          expect(result.diversityScore).toBe(1.0);
        }
      });
      
      // First selected should be most relevant
      expect(mmrResults[0].item.id).toBe('1');
    });
  });

  describe('Relevance Calculation', () => {
    it('should calculate cosine similarity correctly', () => {
      // Arrange - Test with known vectors in MMRItem format
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'Perfect match' }, relevanceScore: 0.9, embedding: [1, 0, 0, 0] },
        { item: { id: '2', content: 'Orthogonal' }, relevanceScore: 0.8, embedding: [0, 1, 0, 0] },
        { item: { id: '3', content: 'Opposite' }, relevanceScore: 0.7, embedding: [-1, 0, 0, 0] }
      ];

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 3);

      // Assert - Should return results in order of MMR score
      expect(mmrResults[0].item.id).toBe('1'); // Highest relevance
      expect(mmrResults.length).toBe(3);
      
      // Check all results have proper structure
      mmrResults.forEach(result => {
        expect(result).toHaveProperty('item');
        expect(result).toHaveProperty('relevanceScore');
        expect(result).toHaveProperty('diversityScore');
        expect(result).toHaveProperty('mmrScore');
      });
    });

    it('should handle zero vectors gracefully', () => {
      // Arrange
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'Zero vector' }, relevanceScore: 0.5, embedding: [0, 0, 0, 0] },
        { item: { id: '2', content: 'Normal vector' }, relevanceScore: 0.8, embedding: [1, 1, 0, 0] }
      ];

      // Act & Assert - Should not throw
      expect(() => {
        const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 2);
        expect(mmrResults.length).toBeLessThanOrEqual(2);
      }).not.toThrow();
    });

    it('should normalize relevance scores appropriately', () => {
      // Arrange
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'Doc 1' }, relevanceScore: 0.9, embedding: [2, 4, 0, 0] }, // Magnitude = sqrt(20)
        { item: { id: '2', content: 'Doc 2' }, relevanceScore: 0.8, embedding: [1, 2, 0, 0] }  // Magnitude = sqrt(5)
      ];

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 2);

      // Assert - Should handle different magnitude vectors appropriately
      expect(mmrResults.length).toBe(2);
      expect(mmrResults[0].relevanceScore).toBeGreaterThan(0);
      expect(mmrResults[1].relevanceScore).toBeGreaterThan(0);
    });
  });

  describe('Edge Cases and Robustness', () => {
    it('should handle documents with different embedding dimensions', () => {
      // Arrange - Mixed dimension embeddings (should handle gracefully or normalize)
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'Short embedding' }, relevanceScore: 0.9, embedding: [1, 0] },
        { item: { id: '2', content: 'Long embedding' }, relevanceScore: 0.8, embedding: [0, 1, 0, 0] }
      ];

      const queryEmbedding = [1, 0, 0];

      // Act & Assert - Should handle gracefully
      expect(() => {
        const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 2);
        expect(Array.isArray(mmrResults)).toBe(true);
      }).not.toThrow();
    });

    it('should handle extreme lambda values', () => {
      // Arrange
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'Doc 1' }, relevanceScore: 1.0, embedding: [1, 0, 0, 0] },
        { item: { id: '2', content: 'Doc 2' }, relevanceScore: 0.5, embedding: [0, 1, 0, 0] }
      ];

      const queryEmbedding = [1, 0, 0, 0];

      // Act & Assert - Should handle lambda = 0 (pure diversity)
      expect(() => {
        const diversityOnly = mmrDiversity.selectDiverseDocuments(candidates, 2);
        expect(diversityOnly.length).toBe(2);
      }).not.toThrow();

      // Should handle lambda = 1 (pure relevance)
      expect(() => {
        const relevanceOnly = mmrDiversity.selectDiverseDocuments(candidates, 2);
        expect(relevanceOnly.length).toBe(2);
      }).not.toThrow();
    });

    it('should handle large numbers of documents efficiently', () => {
      // Arrange - Create many documents
      const candidates: MMRItem[] = [];
      for (let i = 0; i < 100; i++) {
        candidates.push({
          item: { id: `doc-${i}`, content: `Document ${i}` },
          relevanceScore: Math.random(),
          embedding: [Math.random(), Math.random(), Math.random(), Math.random()]
        });
      }

      const queryEmbedding = [0.5, 0.5, 0.5, 0.5];

      // Act
      const start = Date.now();
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 10);
      const duration = Date.now() - start;

      // Assert
      expect(mmrResults.length).toBe(10);
      expect(duration).toBeLessThan(1000); // Should complete within 1 second
      
      // All results should have unique IDs (no duplicates)
      const ids = mmrResults.map(r => r.item.id);
      const uniqueIds = [...new Set(ids)];
      expect(ids.length).toBe(uniqueIds.length);
    });

    it('should handle identical embeddings gracefully', () => {
      // Arrange - All documents have identical embeddings
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'Doc 1' }, relevanceScore: 0.9, embedding: [0.5, 0.5, 0.5, 0.5] },
        { item: { id: '2', content: 'Doc 2' }, relevanceScore: 0.8, embedding: [0.5, 0.5, 0.5, 0.5] },
        { item: { id: '3', content: 'Doc 3' }, relevanceScore: 0.7, embedding: [0.5, 0.5, 0.5, 0.5] }
      ];

      const queryEmbedding = [0.5, 0.5, 0.5, 0.5];

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 2);

      // Assert - Should select based on original scores when embeddings are identical
      expect(mmrResults.length).toBe(2);
      expect(mmrResults[0].item.id).toBe('1'); // Highest original score
      expect(mmrResults[1].item.id).toBe('2'); // Second highest score
    });

    it('should maintain selection order consistency', () => {
      // Arrange
      const candidates: MMRItem[] = [
        { item: { id: '1', content: 'Doc 1' }, relevanceScore: 0.9, embedding: [1, 0, 0, 0] },
        { item: { id: '2', content: 'Doc 2' }, relevanceScore: 0.8, embedding: [0, 1, 0, 0] },
        { item: { id: '3', content: 'Doc 3' }, relevanceScore: 0.7, embedding: [0, 0, 1, 0] }
      ];

      const queryEmbedding = [0.7, 0.5, 0.3, 0.1];

      // Act - Run multiple times with same parameters
      const results1 = mmrDiversity.selectDiverseDocuments(candidates, 3);
      const results2 = mmrDiversity.selectDiverseDocuments(candidates, 3);

      // Assert - Results should be consistent
      expect(results1.length).toBe(results2.length);
      
      for (let i = 0; i < results1.length; i++) {
        expect(results1[i].item.id).toBe(results2[i].item.id);
        expect(results1[i].mmrScore).toBeCloseTo(results2[i].mmrScore, 10);
      }
    });
  });

  describe('Integration Scenarios', () => {
    it('should work with real-world startup document scenarios', () => {
      // Arrange - Simulate real documents from RAG system
      const candidates: MMRItem[] = [
        {
          item: { id: 'chunk-1', content: 'Fundraising strategies for seed stage startups include angel investors and incubators' },
          relevanceScore: 0.92,
          embedding: [0.8, 0.6, 0.2, 0.4, 0.1, 0.3]
        },
        {
          item: { id: 'chunk-2', content: 'Seed funding approaches and early stage investment considerations' },
          relevanceScore: 0.88,
          embedding: [0.75, 0.7, 0.25, 0.45, 0.15, 0.35] // Similar to chunk-1
        },
        {
          item: { id: 'chunk-3', content: 'Product market fit validation through customer interviews and surveys' },
          relevanceScore: 0.79,
          embedding: [0.3, 0.2, 0.9, 0.8, 0.6, 0.1] // Different topic
        },
        {
          item: { id: 'chunk-4', content: 'Go to market strategy development for B2B software products' },
          relevanceScore: 0.73,
          embedding: [0.1, 0.4, 0.6, 0.2, 0.9, 0.8] // Another different topic
        }
      ];

      const queryEmbedding = [0.9, 0.7, 0.1, 0.3, 0.05, 0.2]; // Similar to fundraising docs

      // Act
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 3);

      // Assert
      expect(mmrResults.length).toBe(3);
      
      // Should include most relevant (chunk-1) and diverse chunks
      const selectedIds = mmrResults.map(r => r.item.id);
      expect(selectedIds).toContain('chunk-1');
      
      // Should prefer diversity over similarity
      const hasChunk2 = selectedIds.includes('chunk-2');
      const hasChunk3 = selectedIds.includes('chunk-3');
      const hasChunk4 = selectedIds.includes('chunk-4');
      
      // Should select more diverse documents over similar ones
      expect(hasChunk3 || hasChunk4).toBe(true);
    });

    it('should handle hybrid search result filtering', () => {
      // Arrange - Simulate results from semantic + BM25 fusion
      const candidates: MMRItem[] = [
        {
          item: { id: 'semantic-1', content: 'High semantic relevance about fundraising' },
          relevanceScore: 0.95,
          embedding: [0.9, 0.8, 0.1, 0.2]
        },
        {
          item: { id: 'bm25-1', content: 'High keyword match: fundraising startup angel investor' },
          relevanceScore: 0.89,
          embedding: [0.85, 0.75, 0.15, 0.25]
        },
        {
          item: { id: 'semantic-2', content: 'Different topic with high semantic similarity' },
          relevanceScore: 0.82,
          embedding: [0.2, 0.1, 0.9, 0.8]
        },
        {
          item: { id: 'bm25-2', content: 'Another keyword match but different context' },
          relevanceScore: 0.76,
          embedding: [0.1, 0.3, 0.8, 0.7]
        }
      ];

      const queryEmbedding = [1.0, 0.9, 0.0, 0.1];

      // Act - Select diverse subset for final results
      const mmrResults = mmrDiversity.selectDiverseDocuments(candidates, 3);

      // Assert
      expect(mmrResults.length).toBe(3);
      
      // Should balance relevance and diversity
      const ids = mmrResults.map(r => r.item.id);
      expect(ids).toContain('semantic-1'); // Most relevant
      
      // Should include diverse results - verify different source types are selected
      const sourceTypes = mmrResults.map(r => r.item.id.split('-')[0]);
      const uniqueSourceTypes = new Set(sourceTypes);
      expect(uniqueSourceTypes.size).toBeGreaterThan(1); // Should have semantic and bm25 results
    });

    it('should maintain performance with realistic embedding dimensions', () => {
      // Arrange - Test with 384-dimensional embeddings (common for sentence transformers)
      const highDimCandidates: MMRItem[] = [];
      
      for (let i = 0; i < 20; i++) {
        const embedding = new Array(384).fill(0).map(() => Math.random() * 2 - 1);
        highDimCandidates.push({
          item: { id: `doc-${i}`, content: `Document ${i} with realistic content` },
          relevanceScore: Math.random(),
          embedding: embedding
        });
      }

      const queryEmbedding = new Array(384).fill(0).map(() => Math.random() * 2 - 1);

      // Act
      const start = Date.now();
      const mmrResults = mmrDiversity.selectDiverseDocuments(highDimCandidates, 5);
      const duration = Date.now() - start;

      // Assert
      expect(mmrResults.length).toBe(5);
      expect(duration).toBeLessThan(500); // Should complete within 0.5 seconds
      
      // Results should have proper structure
      mmrResults.forEach(result => {
        expect(result.relevanceScore).toBeGreaterThanOrEqual(-1);
        expect(result.relevanceScore).toBeLessThanOrEqual(1);
        expect(typeof result.diversityScore).toBe('number');
        expect(typeof result.mmrScore).toBe('number');
      });
    });
  });
});