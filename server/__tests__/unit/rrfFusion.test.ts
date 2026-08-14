/**
 * RRF (Reciprocal Rank Fusion) Unit Tests
 * 
 * Pure unit tests for the RRF algorithm that combines multiple search result rankings.
 * Tests fusion calculations, rank scoring, and result merging logic.
 * All tests are isolated with no external dependencies.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

// Import the service under test
import { rrfFusion } from '../../services/rrfFusion';

// Define interfaces for testing
interface RankedItem {
  id: string;
  item: any;
  rank: number;
  originalScore?: number;
}

interface FusedItem {
  id: string;
  item: any;
  rrfScore: number;
  ranks: { [source: string]: number };
  originalScores: { [source: string]: number };
}

describe('RRFFusion', () => {
  // Using the singleton instance from the service
  
  beforeEach(() => {
    // No setup needed - using exported instance
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Basic Fusion Operations', () => {
    it('should fuse results from multiple rankings', () => {
      // Arrange
      const semanticResults: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.9 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 0.8 },
        { id: '3', item: { chunkId: 3 }, rank: 0, originalScore: 0.7 }
      ];
      
      const bm25Results: RankedItem[] = [
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 10.5 },
        { id: '4', item: { chunkId: 4 }, rank: 0, originalScore: 9.2 },
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 8.1 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({
        semantic: semanticResults,
        bm25: bm25Results
      });

      // Assert
      expect(Array.isArray(fusedResults)).toBe(true);
      expect(fusedResults.length).toBeGreaterThan(0);
      
      // All results should have proper structure
      fusedResults.forEach(result => {
        expect(result).toHaveProperty('id');
        expect(result).toHaveProperty('rrfScore');
        expect(result).toHaveProperty('ranks');
        expect(result).toHaveProperty('originalScores');
        expect(typeof result.id).toBe('string');
        expect(typeof result.rrfScore).toBe('number');
      });
    });

    it('should handle single ranking input', () => {
      // Arrange
      const singleRanking: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.9 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 0.8 },
        { id: '3', item: { chunkId: 3 }, rank: 0, originalScore: 0.7 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({ single: singleRanking });

      // Assert
      expect(fusedResults.length).toBe(3);
      expect(fusedResults[0].id).toBe('1');
      expect(fusedResults[0].rrfScore).toBeGreaterThan(0);
    });

    it('should handle empty ranking inputs', () => {
      // Act
      const fusedResults = rrfFusion.fuse({});

      // Assert
      expect(Array.isArray(fusedResults)).toBe(true);
      expect(fusedResults.length).toBe(0);
    });

    it('should handle rankings with empty arrays', () => {
      // Arrange
      const emptyRanking: RankedItem[] = [];
      const validRanking: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.9 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({ 
        empty: emptyRanking, 
        valid: validRanking 
      });

      // Assert
      expect(fusedResults.length).toBe(1);
      expect(fusedResults[0].id).toBe('1');
    });
  });

  describe('Ranking and Scoring', () => {
    it('should prioritize documents appearing in multiple rankings', () => {
      // Arrange - Document 1 appears in both rankings, others appear in only one
      const ranking1: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.9 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 0.8 }
      ];
      
      const ranking2: RankedItem[] = [
        { id: '3', item: { chunkId: 3 }, rank: 0, originalScore: 10.0 },
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 9.0 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({
        ranking1: ranking1,
        ranking2: ranking2
      });

      // Assert
      expect(fusedResults.length).toBe(3);
      
      // Document 1 should be ranked higher due to appearing in both rankings
      const doc1 = fusedResults.find(r => r.id === '1');
      const doc2 = fusedResults.find(r => r.id === '2');
      const doc3 = fusedResults.find(r => r.id === '3');
      
      expect(doc1).toBeDefined();
      expect(doc2).toBeDefined();
      expect(doc3).toBeDefined();
      
      // Document appearing in both rankings should have higher RRF score
      expect(doc1!.rrfScore).toBeGreaterThan(Math.min(doc2!.rrfScore, doc3!.rrfScore));
    });

    it('should sort results by fused score in descending order', () => {
      // Arrange
      const ranking1: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.5 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 0.9 },
        { id: '3', item: { chunkId: 3 }, rank: 0, originalScore: 0.1 }
      ];
      
      const ranking2: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 8.0 },
        { id: '4', item: { chunkId: 4 }, rank: 0, originalScore: 10.0 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 2.0 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({
        ranking1: ranking1,
        ranking2: ranking2
      });

      // Assert
      expect(fusedResults.length).toBe(4);
      
      // Check that results are sorted by RRF score descending
      for (let i = 1; i < fusedResults.length; i++) {
        expect(fusedResults[i-1].rrfScore).toBeGreaterThanOrEqual(fusedResults[i].rrfScore);
      }
    });

    it('should handle identical documents across rankings', () => {
      // Arrange - Same documents in both rankings
      const ranking1: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.9 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 0.8 }
      ];
      
      const ranking2: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 10.0 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 9.0 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({
        ranking1: ranking1,
        ranking2: ranking2
      });

      // Assert
      expect(fusedResults.length).toBe(2);
      expect(fusedResults[0].id).toBe('1'); // Should maintain relative order
      expect(fusedResults[1].id).toBe('2');
    });
  });

  describe('RRF Algorithm Parameters', () => {
    it('should use default k value for RRF calculation', () => {
      // Arrange
      const ranking: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 1.0 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({ single: ranking });

      // Assert - Should calculate RRF score using default k (typically 60)
      expect(fusedResults[0].rrfScore).toBeGreaterThan(0);
      expect(fusedResults[0].rrfScore).toBeLessThan(1); // RRF scores are typically < 1
    });

    it('should handle consistent scoring', () => {
      // Arrange
      const ranking: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 1.0 }
      ];

      // Act - Test with multiple calls
      const fusedResults1 = rrfFusion.fuse({ single: ranking });
      const fusedResults2 = rrfFusion.fuse({ single: ranking });

      // Assert - Results should be consistent
      expect(fusedResults1[0].rrfScore).toBeCloseTo(fusedResults2[0].rrfScore, 6);
    });

    it('should handle rank position calculations correctly', () => {
      // Arrange - Test specific rank positions
      const ranking: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 10.0 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 9.0 },
        { id: '3', item: { chunkId: 3 }, rank: 0, originalScore: 8.0 },
        { id: '4', item: { chunkId: 4 }, rank: 0, originalScore: 7.0 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({ single: ranking });

      // Assert - Higher ranked items should have higher RRF scores
      expect(fusedResults[0].rrfScore).toBeGreaterThan(fusedResults[1].rrfScore);
      expect(fusedResults[1].rrfScore).toBeGreaterThan(fusedResults[2].rrfScore);
      expect(fusedResults[2].rrfScore).toBeGreaterThan(fusedResults[3].rrfScore);
    });
  });

  describe('Edge Cases and Robustness', () => {
    it('should handle rankings with duplicate IDs', () => {
      // Arrange
      const ranking: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.9 },
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.8 }, // Duplicate ID
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 0.7 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({ single: ranking });

      // Assert - Should handle duplicates (likely takes last occurrence)
      expect(fusedResults.length).toBeLessThanOrEqual(2);
      
      // Should not contain duplicate IDs in final result
      const ids = fusedResults.map(r => r.id);
      const uniqueIds = [...new Set(ids)];
      expect(ids.length).toBe(uniqueIds.length);
    });

    it('should handle very large score differences', () => {
      // Arrange
      const ranking1: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.001 }
      ];
      
      const ranking2: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 1000000 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({
        ranking1: ranking1,
        ranking2: ranking2
      });

      // Assert - Should handle large score differences without overflow
      expect(fusedResults.length).toBe(1);
      expect(fusedResults[0].rrfScore).toBeGreaterThan(0);
      expect(Number.isFinite(fusedResults[0].rrfScore)).toBe(true);
    });

    it('should handle negative scores', () => {
      // Arrange
      const ranking: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: -5.0 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 3.0 },
        { id: '3', item: { chunkId: 3 }, rank: 0, originalScore: -1.0 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({ single: ranking });

      // Assert - Should handle negative scores (RRF uses rank position, not raw scores)
      expect(fusedResults.length).toBe(3);
      fusedResults.forEach(result => {
        expect(result.rrfScore).toBeGreaterThan(0); // RRF scores should be positive
      });
    });

    it('should handle zero scores', () => {
      // Arrange - RRF uses array position, not original scores
      const ranking: RankedItem[] = [
        { id: '3', item: { chunkId: 3 }, rank: 0, originalScore: 1.0 }, // First position
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.0 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 0.0 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({ single: ranking });

      // Assert
      expect(fusedResults.length).toBe(3);
      expect(fusedResults[0].id).toBe('3'); // First in array should rank first
    });

    it('should handle many rankings simultaneously', () => {
      // Arrange - Create multiple rankings with correct format
      const rankings: { [source: string]: RankedItem[] } = {};
      for (let i = 0; i < 5; i++) {
        rankings[`source${i}`] = [
          { id: `${i + 1}`, item: { chunkId: i + 1 }, rank: 0, originalScore: Math.random() },
          { id: `${(i + 1) * 2}`, item: { chunkId: (i + 1) * 2 }, rank: 0, originalScore: Math.random() }
        ];
      }

      // Act
      const fusedResults = rrfFusion.fuse(rankings);

      // Assert
      expect(fusedResults.length).toBeGreaterThan(0);
      expect(fusedResults.length).toBeLessThanOrEqual(10); // Max possible unique documents
      
      // All results should have valid structure
      fusedResults.forEach(result => {
        expect(result.item.chunkId).toBeGreaterThan(0);
        expect(result.rrfScore).toBeGreaterThan(0);
      });
    });

    it('should handle reasonably long rankings', () => {
      // Arrange - Create a manageable long ranking
      const longRanking: RankedItem[] = [];
      for (let i = 1; i <= 50; i++) {
        longRanking.push({ 
          id: `${i}`, 
          item: { chunkId: i }, 
          rank: 0, 
          originalScore: 1000 - i 
        });
      }

      // Act
      const start = Date.now();
      const fusedResults = rrfFusion.fuse({ long: longRanking });
      const duration = Date.now() - start;

      // Assert
      expect(fusedResults.length).toBe(50);
      expect(duration).toBeLessThan(1000); // Should complete within 1 second
      expect(fusedResults[0].id).toBe('1'); // First in array should rank first
    });
  });

  describe('Integration Scenarios', () => {
    it('should handle realistic semantic + BM25 fusion', () => {
      // Arrange - Simulate real semantic and BM25 results
      const semanticResults: RankedItem[] = [
        { id: '101', item: { chunkId: 101 }, rank: 0, originalScore: 0.95 },
        { id: '102', item: { chunkId: 102 }, rank: 0, originalScore: 0.87 },
        { id: '103', item: { chunkId: 103 }, rank: 0, originalScore: 0.82 },
        { id: '104', item: { chunkId: 104 }, rank: 0, originalScore: 0.79 }
      ];
      
      const bm25Results: RankedItem[] = [
        { id: '105', item: { chunkId: 105 }, rank: 0, originalScore: 15.2 },
        { id: '101', item: { chunkId: 101 }, rank: 0, originalScore: 12.8 }, // Also in semantic
        { id: '106', item: { chunkId: 106 }, rank: 0, originalScore: 10.1 },
        { id: '102', item: { chunkId: 102 }, rank: 0, originalScore: 8.9 }   // Also in semantic
      ];

      // Act
      const fusedResults = rrfFusion.fuse({
        semantic: semanticResults,
        bm25: bm25Results
      });

      // Assert
      expect(fusedResults.length).toBe(6); // All unique documents
      
      // Documents appearing in both rankings should benefit from fusion
      const doc101 = fusedResults.find(r => r.id === '101');
      const doc102 = fusedResults.find(r => r.id === '102');
      
      expect(doc101).toBeDefined();
      expect(doc102).toBeDefined();
      
      // These should likely rank in top positions due to multi-ranking presence
      const topRankings = fusedResults.slice(0, 3);
      const topIds = topRankings.map(r => r.id);
      expect(topIds).toContain('101');
      expect(topIds).toContain('102');
    });

    it('should provide consistent results for identical inputs', () => {
      // Arrange
      const ranking1: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.9 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 0.7 }
      ];
      
      const ranking2: RankedItem[] = [
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 8.0 },
        { id: '3', item: { chunkId: 3 }, rank: 0, originalScore: 6.0 }
      ];

      // Act - Run multiple times with same input
      const results1 = rrfFusion.fuse({ ranking1, ranking2 });
      const results2 = rrfFusion.fuse({ ranking1, ranking2 });

      // Assert - Results should be identical
      expect(results1.length).toBe(results2.length);
      
      for (let i = 0; i < results1.length; i++) {
        expect(results1[i].id).toBe(results2[i].id);
        expect(results1[i].rrfScore).toBeCloseTo(results2[i].rrfScore, 10);
      }
    });

    it('should handle mixed result types from different search algorithms', () => {
      // Arrange - Simulate different types of search results
      const vectorResults: RankedItem[] = [
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 0.923 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 0.856 }
      ];
      
      const keywordResults: RankedItem[] = [
        { id: '3', item: { chunkId: 3 }, rank: 0, originalScore: 23.7 },
        { id: '1', item: { chunkId: 1 }, rank: 0, originalScore: 18.2 }
      ];
      
      const hybridResults: RankedItem[] = [
        { id: '4', item: { chunkId: 4 }, rank: 0, originalScore: 1.45 },
        { id: '2', item: { chunkId: 2 }, rank: 0, originalScore: 1.23 }
      ];

      // Act
      const fusedResults = rrfFusion.fuse({
        vector: vectorResults,
        keyword: keywordResults,
        hybrid: hybridResults
      });

      // Assert
      expect(fusedResults.length).toBe(4);
      
      // Should handle different score scales properly (RRF uses rank positions)
      fusedResults.forEach((result, index) => {
        if (index > 0) {
          expect(result.rrfScore).toBeLessThanOrEqual(fusedResults[index - 1].rrfScore);
        }
      });
    });
  });
});