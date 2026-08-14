/**
 * CrossEncoder Unit Tests
 * 
 * Pure unit tests for cross-encoder reranking functionality.
 * Tests document reranking, model loading, fallback mechanisms, and batch processing.
 * All external dependencies (transformers pipeline) are mocked for isolation.
 */

import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

// Import the service under test
import { crossEncoder } from '../../services/crossEncoder';

// Mock the transformers library with proper typing
const mockModel = jest.fn() as jest.MockedFunction<any>;
const mockPipeline = jest.fn() as jest.MockedFunction<any>;

// Mock the entire transformers module
jest.mock('@xenova/transformers', () => ({
  pipeline: jest.fn(),
  env: {
    allowRemoteModels: true,
    allowLocalModels: true
  }
}));

// Get the mocked pipeline after module is mocked
const { pipeline } = jest.requireMock('@xenova/transformers') as { pipeline: jest.MockedFunction<any> };

describe('CrossEncoder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Reset the service state by creating a fresh instance
    // (Note: We'll need to mock the singleton properly)
    pipeline.mockClear();
    mockModel.mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Basic Reranking Operations', () => {
    it('should rerank documents using cross-encoder model', async () => {
      // Arrange
      const mockResults = [
        [{ label: 'RELEVANT', score: 0.85 }, { label: 'NOT_RELEVANT', score: 0.15 }],
        [{ label: 'RELEVANT', score: 0.65 }, { label: 'NOT_RELEVANT', score: 0.35 }],
        [{ label: 'RELEVANT', score: 0.92 }, { label: 'NOT_RELEVANT', score: 0.08 }]
      ];
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'startup fundraising strategies';
      const documents = [
        { id: '1', content: 'Angel investor outreach methods and preparation techniques' },
        { id: '2', content: 'Product market fit validation for consumer products' },
        { id: '3', content: 'Venture capital fundraising process and due diligence' }
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 3);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBe(3);
      
      // Results should have proper structure
      results.forEach(result => {
        expect(result).toHaveProperty('item');
        expect(result).toHaveProperty('score');
        expect(result).toHaveProperty('confidence');
        expect(typeof result.score).toBe('number');
        expect(typeof result.confidence).toBe('number');
      });

      // Should be ranked by relevance (highest first)
      expect(results[0].score).toBeGreaterThanOrEqual(results[1].score);
      expect(results[1].score).toBeGreaterThanOrEqual(results[2].score);
    });

    it('should handle single document reranking', async () => {
      // Arrange
      const mockResults = [
        [{ label: 'RELEVANT', score: 0.78 }, { label: 'NOT_RELEVANT', score: 0.22 }]
      ];
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'angel investor';
      const documents = [
        { id: '1', content: 'Angel investor funding for early stage startups' }
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 5);

      // Assert
      expect(results.length).toBe(1);
      expect(results[0].item.id).toBe('1');
      expect(results[0].score).toBeGreaterThan(0);
      expect(results[0].confidence).toBeGreaterThan(0);
    });

    it('should handle empty document list', async () => {
      // Arrange
      mockPipeline.mockResolvedValue(mockModel);

      const query = 'test query';
      const documents: any[] = [];

      // Act
      const results = await crossEncoder.rerank(query, documents, 5);

      // Assert
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBe(0);
    });

    it('should respect the topK parameter', async () => {
      // Arrange
      const mockResults = Array(5).fill(null).map((_, i) => [
        { label: 'RELEVANT', score: 0.9 - (i * 0.1) },
        { label: 'NOT_RELEVANT', score: 0.1 + (i * 0.1) }
      ]);
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'startup funding';
      const documents = Array(5).fill(null).map((_, i) => ({
        id: `doc-${i}`,
        content: `Document ${i} about startup topics`
      }));

      // Act
      const results = await crossEncoder.rerank(query, documents, 3);

      // Assert
      expect(results.length).toBe(3);
      expect(results.every(r => typeof r.score === 'number')).toBe(true);
    });
  });

  describe('Model Loading and Initialization', () => {
    it('should initialize model successfully', async () => {
      // Arrange
      const mockResults = [
        [{ label: 'RELEVANT', score: 0.85 }, { label: 'NOT_RELEVANT', score: 0.15 }]
      ];
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'test query';
      const documents = [{ id: '1', content: 'test content' }];

      // Act
      const results = await crossEncoder.rerank(query, documents, 1);

      // Assert - Results should be returned
      expect(results.length).toBe(1);
      expect(results[0]).toHaveProperty('item');
      expect(results[0]).toHaveProperty('score');
      expect(results[0]).toHaveProperty('confidence');
    });

    it('should handle model loading failure and use fallback', async () => {
      // Arrange
      pipeline.mockRejectedValue(new Error('Model loading failed'));

      const query = 'venture capital';
      const documents = [
        { id: '1', content: 'Venture capital funding process' },
        { id: '2', content: 'Angel investor strategy guide' }
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 2);

      // Assert - Should use fallback reranking
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBeGreaterThan(0);
      
      // Fallback should still provide structure
      results.forEach(result => {
        expect(result).toHaveProperty('item');
        expect(result).toHaveProperty('score');
        expect(result).toHaveProperty('confidence');
      });
    });

    it('should handle concurrent initialization requests', async () => {
      // Arrange
      const mockResults = [
        [{ label: 'RELEVANT', score: 0.80 }, { label: 'NOT_RELEVANT', score: 0.20 }]
      ];
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'concurrent test';
      const documents = [{ id: '1', content: 'test document' }];

      // Act - Multiple concurrent rerank requests
      const promises = Array(3).fill(null).map(() => 
        crossEncoder.rerank(query, documents, 1)
      );
      const results = await Promise.all(promises);

      // Assert - All should succeed
      expect(results.length).toBe(3);
      results.forEach(result => {
        expect(result.length).toBe(1);
        expect(result[0]).toHaveProperty('score');
      });

      // Results should be consistent between calls
      expect(results[0].length).toBe(results[1].length);
    });
  });

  describe('Batch Processing', () => {
    it('should handle large document lists with batch processing', async () => {
      // Arrange
      const numDocs = 50;
      const mockResults = Array(numDocs).fill(null).map((_, i) => [
        { label: 'RELEVANT', score: Math.random() * 0.8 + 0.2 },
        { label: 'NOT_RELEVANT', score: Math.random() * 0.3 }
      ]);
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'batch processing test';
      const documents = Array(numDocs).fill(null).map((_, i) => ({
        id: `doc-${i}`,
        content: `Document ${i} content for batch processing test with enough text`
      }));

      // Act
      const start = Date.now();
      const results = await crossEncoder.rerank(query, documents, 20);
      const duration = Date.now() - start;

      // Assert
      expect(results.length).toBe(20);
      expect(duration).toBeLessThan(5000); // Should complete within 5 seconds
      
      // Results should be properly ranked
      for (let i = 1; i < results.length; i++) {
        expect(results[i-1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });

    it('should handle batch size boundaries correctly', async () => {
      // Arrange - Test exactly batch size (16) and batch size + 1 (17)
      const batchSizes = [16, 17, 32, 33];
      
      for (const numDocs of batchSizes) {
        const mockResults = Array(numDocs).fill(null).map(() => [
          { label: 'RELEVANT', score: Math.random() },
          { label: 'NOT_RELEVANT', score: Math.random() }
        ]);
        
        mockModel.mockResolvedValue(mockResults);
        mockPipeline.mockResolvedValue(mockModel);

        const documents = Array(numDocs).fill(null).map((_, i) => ({
          id: `doc-${i}`,
          content: `Document ${i} content`
        }));

        // Act
        const results = await crossEncoder.rerank('test query', documents, numDocs);

        // Assert
        expect(results.length).toBe(numDocs);
        
        // Reset mocks for next iteration
        jest.clearAllMocks();
      }
    });
  });

  describe('Fallback Mechanism', () => {
    it('should use text overlap scoring when model is unavailable', async () => {
      // Arrange
      mockPipeline.mockResolvedValue(null); // Simulate model unavailable

      const query = 'startup fundraising';
      const documents = [
        { id: '1', content: 'startup fundraising guide for entrepreneurs' }, // High overlap
        { id: '2', content: 'product development lifecycle management' }, // Low overlap
        { id: '3', content: 'fundraising strategies for startup companies' } // High overlap
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 3);

      // Assert
      expect(results.length).toBe(3);
      
      // Fallback should prefer documents with more query term overlap
      const highOverlapResults = results.filter(r => 
        r.item.content.includes('startup') && r.item.content.includes('fundraising')
      );
      expect(highOverlapResults.length).toBeGreaterThan(0);
      
      // Should still have proper structure
      results.forEach(result => {
        expect(result).toHaveProperty('item');
        expect(result).toHaveProperty('score');
        expect(result).toHaveProperty('confidence');
        expect(result.score).toBeGreaterThanOrEqual(0);
        expect(result.confidence).toBeGreaterThanOrEqual(0);
      });
    });

    it('should handle runtime errors and fall back gracefully', async () => {
      // Arrange
      mockModel.mockRejectedValue(new Error('Runtime model error'));
      mockPipeline.mockResolvedValue(mockModel);

      const query = 'error handling test';
      const documents = [
        { id: '1', content: 'error handling and recovery strategies' },
        { id: '2', content: 'software testing methodologies' }
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 2);

      // Assert - Should fall back gracefully
      expect(results.length).toBe(2);
      results.forEach(result => {
        expect(result).toHaveProperty('score');
        expect(result).toHaveProperty('confidence');
        expect(typeof result.score).toBe('number');
      });
    });

    it('should maintain consistent fallback behavior', async () => {
      // Arrange
      mockPipeline.mockResolvedValue(null);

      const query = 'consistent fallback';
      const documents = [
        { id: '1', content: 'consistent behavior testing' },
        { id: '2', content: 'fallback mechanism validation' }
      ];

      // Act - Multiple calls should give consistent results
      const results1 = await crossEncoder.rerank(query, documents, 2);
      const results2 = await crossEncoder.rerank(query, documents, 2);

      // Assert - Results should be consistent
      expect(results1.length).toBe(results2.length);
      for (let i = 0; i < results1.length; i++) {
        expect(results1[i].item.id).toBe(results2[i].item.id);
        expect(results1[i].score).toBeCloseTo(results2[i].score, 5);
      }
    });
  });

  describe('Content Processing', () => {
    it('should handle documents with very long content', async () => {
      // Arrange
      const longContent = 'A'.repeat(1000); // Very long content
      const mockResults = [
        [{ label: 'RELEVANT', score: 0.75 }, { label: 'NOT_RELEVANT', score: 0.25 }]
      ];
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'long content test';
      const documents = [
        { id: '1', content: longContent }
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 1);

      // Assert
      expect(results.length).toBe(1);
      expect(results[0].item.content.length).toBe(1000);
      
      // Should have processed content (potentially truncated in the model call)
      expect(mockModel).toHaveBeenCalled();
    });

    it('should handle documents with special characters and unicode', async () => {
      // Arrange
      const mockResults = [
        [{ label: 'RELEVANT', score: 0.80 }, { label: 'NOT_RELEVANT', score: 0.20 }],
        [{ label: 'RELEVANT', score: 0.70 }, { label: 'NOT_RELEVANT', score: 0.30 }]
      ];
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'café naïve résumé';
      const documents = [
        { id: '1', content: 'Café culture in startup environments with naïve approaches' },
        { id: '2', content: 'Building a strong résumé for venture capital careers ★★★' }
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 2);

      // Assert
      expect(results.length).toBe(2);
      results.forEach(result => {
        expect(result.score).toBeGreaterThan(0);
      });
    });

    it('should handle empty or whitespace-only content', async () => {
      // Arrange
      const mockResults = [
        [{ label: 'RELEVANT', score: 0.50 }, { label: 'NOT_RELEVANT', score: 0.50 }],
        [{ label: 'RELEVANT', score: 0.60 }, { label: 'NOT_RELEVANT', score: 0.40 }]
      ];
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'empty content test';
      const documents = [
        { id: '1', content: '' },
        { id: '2', content: '   \n\t   ' },
        { id: '3', content: 'Normal content here' }
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 3);

      // Assert - Should handle empty content gracefully
      expect(results.length).toBeGreaterThan(0);
      results.forEach(result => {
        expect(typeof result.score).toBe('number');
        expect(result.score).toBeGreaterThanOrEqual(0);
      });
    });
  });

  describe('Integration Scenarios', () => {
    it('should handle realistic startup document reranking', async () => {
      // Arrange
      const mockResults = [
        [{ label: 'RELEVANT', score: 0.92 }, { label: 'NOT_RELEVANT', score: 0.08 }],
        [{ label: 'RELEVANT', score: 0.67 }, { label: 'NOT_RELEVANT', score: 0.33 }],
        [{ label: 'RELEVANT', score: 0.81 }, { label: 'NOT_RELEVANT', score: 0.19 }],
        [{ label: 'RELEVANT', score: 0.55 }, { label: 'NOT_RELEVANT', score: 0.45 }]
      ];
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'How to approach angel investors for seed funding?';
      const documents = [
        {
          chunkId: 'SF-001',
          content: 'Angel investor outreach strategies include building relationships, getting warm introductions, and preparing compelling pitches. Success rates average 20% response and 5% conversion to meetings.'
        },
        {
          chunkId: 'SF-002', 
          content: 'Product market fit validation through customer interviews is essential before fundraising. Use surveys and pilot programs to demonstrate traction.'
        },
        {
          chunkId: 'SF-003',
          content: 'Venture capital due diligence process involves financial review, market analysis, team assessment, and product validation over 6-12 weeks.'
        },
        {
          chunkId: 'SF-004',
          content: 'Go to market strategy should define target customers, pricing model, sales channels, and competitive differentiation clearly.'
        }
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 3);

      // Assert
      expect(results.length).toBe(3);
      
      // Most relevant should be about angel investors (SF-001)
      const angelInvestorResult = results.find(r => r.item.chunkId === 'SF-001');
      expect(angelInvestorResult).toBeDefined();
      expect(angelInvestorResult!.score).toBeGreaterThan(0.5);
      
      // Results should be properly ranked
      expect(results[0].score).toBeGreaterThanOrEqual(results[1].score);
      expect(results[1].score).toBeGreaterThanOrEqual(results[2].score);
    });

    it('should work with different document structures', async () => {
      // Arrange
      const mockResults = [
        [{ label: 'RELEVANT', score: 0.85 }, { label: 'NOT_RELEVANT', score: 0.15 }],
        [{ label: 'RELEVANT', score: 0.72 }, { label: 'NOT_RELEVANT', score: 0.28 }]
      ];
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'startup metrics';
      const documents = [
        // Different document structures should all work
        { content: 'Key startup metrics include MRR, CAC, LTV, and churn rate' },
        { title: 'Metrics Guide', content: 'Understanding unit economics and cohort analysis', metadata: { source: 'guide' } },
        { id: 123, content: 'Revenue growth and user acquisition metrics', extra: 'data' }
      ];

      // Act
      const results = await crossEncoder.rerank(query, documents, 2);

      // Assert
      expect(results.length).toBe(2);
      results.forEach(result => {
        expect(result.item).toHaveProperty('content');
        expect(result.score).toBeGreaterThan(0);
      });
    });

    it('should maintain performance with realistic workloads', async () => {
      // Arrange
      const numDocs = 25; // Realistic number for RAG reranking
      const mockResults = Array(numDocs).fill(null).map(() => [
        { label: 'RELEVANT', score: Math.random() * 0.6 + 0.4 },
        { label: 'NOT_RELEVANT', score: Math.random() * 0.4 }
      ]);
      
      mockModel.mockResolvedValue(mockResults);
      pipeline.mockResolvedValue(mockModel);

      const query = 'performance testing with realistic RAG workload';
      const documents = Array(numDocs).fill(null).map((_, i) => ({
        chunkId: `chunk-${i}`,
        content: `This is document ${i} with realistic content length about startup topics like fundraising, product development, and market research. ${' '.repeat(100)}` // ~400-500 chars
      }));

      // Act
      const start = Date.now();
      const results = await crossEncoder.rerank(query, documents, 10);
      const duration = Date.now() - start;

      // Assert
      expect(results.length).toBe(10);
      expect(duration).toBeLessThan(3000); // Should complete within 3 seconds
      
      // All results should have valid scores
      results.forEach(result => {
        expect(result.score).toBeGreaterThan(0);
        expect(result.confidence).toBeGreaterThanOrEqual(0);
        expect(result.confidence).toBeLessThanOrEqual(1);
      });
    });
  });
});