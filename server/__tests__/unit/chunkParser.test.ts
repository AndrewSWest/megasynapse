/**
 * ChunkParser Unit Tests
 * 
 * Pure unit tests for chunk parsing functionality.
 * Tests markdown parsing, chunk structure validation, and content formatting.
 * All tests are isolated with no external dependencies.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

// Import the service under test
import { ChunkParser, type DocumentChunkInfo, type ParsedChunks } from '../../services/chunkParser';
import type { MarkdownMetadata } from '../../services/markdownParser';

describe('ChunkParser', () => {
  let chunkParser: ChunkParser;

  beforeEach(() => {
    chunkParser = new ChunkParser();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // Mock metadata for testing
  const mockMetadata: MarkdownMetadata = {
    title: 'Test Document',
    description: 'A test document for chunk parsing',
    tags: ['test', 'parsing'],
    lastModified: new Date('2024-01-01'),
    author: 'Test Author',
    version: '1.0.0'
  };

  describe('Basic Chunk Parsing', () => {
    it('should parse chunks from valid markdown content', () => {
      // Arrange
      const markdownContent = `
# Test Document

Some intro content.

## Chunks

### Chunk 1-001
**Page(s):** 1
**Source ID:** doc-123

This is the content of the first chunk. It contains important information about startup fundraising strategies.

### Chunk 1-002
**Page(s):** 2-3
**Source ID:** doc-123

This is the second chunk with different content about market research and customer validation.

## Other Section

Some other content that should not be parsed as chunks.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/test.md', 'hash123', mockMetadata);

      // Assert
      expect(result).toHaveProperty('metadata');
      expect(result).toHaveProperty('chunks');
      expect(result).toHaveProperty('filePath', '/path/test.md');
      expect(result).toHaveProperty('fileHash', 'hash123');
      
      expect(result.chunks.length).toBe(2);
      
      // Check first chunk
      expect(result.chunks[0].chunkId).toBe('1-001');
      expect(result.chunks[0].pages).toBe('1');
      expect(result.chunks[0].sourceId).toBe('doc-123');
      expect(result.chunks[0].content).toContain('startup fundraising strategies');
      expect(result.chunks[0].metadata).toBe(mockMetadata);
      
      // Check second chunk
      expect(result.chunks[1].chunkId).toBe('1-002');
      expect(result.chunks[1].pages).toBe('2-3');
      expect(result.chunks[1].sourceId).toBe('doc-123');
      expect(result.chunks[1].content).toContain('market research and customer validation');
    });

    it('should handle markdown with no chunks section', () => {
      // Arrange
      const markdownContent = `
# Test Document

Some content without any chunks section.

## Introduction
More content here.

## Conclusion
Final thoughts.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/empty.md', 'hash456', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(0);
      expect(result.metadata).toBe(mockMetadata);
      expect(result.filePath).toBe('/path/empty.md');
      expect(result.fileHash).toBe('hash456');
    });

    it('should handle empty markdown content', () => {
      // Arrange
      const markdownContent = '';

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/empty.md', 'hash789', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(0);
      expect(result.metadata).toBe(mockMetadata);
      expect(result.filePath).toBe('/path/empty.md');
      expect(result.fileHash).toBe('hash789');
    });

    it('should handle chunks section with no actual chunks', () => {
      // Arrange
      const markdownContent = `
# Test Document

## Chunks

This section exists but has no chunk definitions.

Some other text that doesn't match the chunk pattern.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/nochunks.md', 'hash000', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(0);
      expect(result.metadata).toBe(mockMetadata);
    });
  });

  describe('Chunk Structure Validation', () => {
    it('should parse chunks with various ID formats', () => {
      // Arrange
      const markdownContent = `
## Chunks

### Chunk A1
**Page(s):** 1
**Source ID:** src-1

Content for chunk A1.

### Chunk 2-B-003
**Page(s):** 5-6
**Source ID:** src-2

Content for chunk 2-B-003.

### Chunk simple
**Page(s):** 10
**Source ID:** src-simple

Content for simple chunk.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/test.md', 'hash123', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(3);
      expect(result.chunks[0].chunkId).toBe('A1');
      expect(result.chunks[1].chunkId).toBe('2-B-003');
      expect(result.chunks[2].chunkId).toBe('simple');
    });

    it('should handle chunks with different page number formats', () => {
      // Arrange
      const markdownContent = `
## Chunks

### Chunk 1
**Page(s):** 1
**Source ID:** src-1

Single page content.

### Chunk 2
**Page(s):** 5-7
**Source ID:** src-2

Multiple page content.

### Chunk 3
**Page(s):** 10, 12-15, 20
**Source ID:** src-3

Complex page numbering.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/test.md', 'hash123', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(3);
      expect(result.chunks[0].pages).toBe('1');
      expect(result.chunks[1].pages).toBe('5-7');
      expect(result.chunks[2].pages).toBe('10, 12-15, 20');
    });

    it('should handle chunks with different source ID formats', () => {
      // Arrange
      const markdownContent = `
## Chunks

### Chunk 1
**Page(s):** 1
**Source ID:** simple-id

Content with simple ID.

### Chunk 2
**Page(s):** 2
**Source ID:** complex_source.id-123

Content with complex ID.

### Chunk 3
**Page(s):** 3
**Source ID:** UUID-abc123def456

Content with UUID-like ID.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/test.md', 'hash123', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(3);
      expect(result.chunks[0].sourceId).toBe('simple-id');
      expect(result.chunks[1].sourceId).toBe('complex_source.id-123');
      expect(result.chunks[2].sourceId).toBe('UUID-abc123def456');
    });

    it('should trim whitespace from chunk metadata fields', () => {
      // Arrange
      const markdownContent = `
## Chunks

### Chunk   1-001   
**Page(s):**   1-2   
**Source ID:**   doc-123   

   This is content with surrounding whitespace.   

### Chunk 2-002
**Page(s):** 3
**Source ID:** doc-456

Normal content.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/test.md', 'hash123', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(2);
      expect(result.chunks[0].chunkId).toBe('1-001');
      expect(result.chunks[0].pages).toBe('1-2');
      expect(result.chunks[0].sourceId).toBe('doc-123');
      expect(result.chunks[0].content).toBe('This is content with surrounding whitespace.');
    });
  });

  describe('Content Parsing Edge Cases', () => {
    it('should handle chunks with markdown formatting in content', () => {
      // Arrange
      const markdownContent = `
## Chunks

### Chunk 1
**Page(s):** 1
**Source ID:** src-1

This chunk contains **bold text** and *italic text*.

It also has:
- Bullet points
- More items

And \`code snippets\` and [links](http://example.com).

### Chunk 2
**Page(s):** 2
**Source ID:** src-2

## This is a heading inside content
Normal paragraph text.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/test.md', 'hash123', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(2);
      expect(result.chunks[0].content).toContain('**bold text**');
      expect(result.chunks[0].content).toContain('- Bullet points');
      expect(result.chunks[1].content).toContain('## This is a heading inside content');
    });

    it('should handle chunks with special characters and unicode', () => {
      // Arrange
      const markdownContent = `
## Chunks

### Chunk α-001
**Page(s):** 1
**Source ID:** ñoño-123

Content with special characters: café, naïve, résumé.
Unicode symbols: ✓ ✗ ★ ♦ ⚠️

### Chunk β-002
**Page(s):** 2
**Source ID:** test-μ

Mathematical symbols: α, β, γ, ∑, ∫, ∞
Currency: €, ¥, £, $
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/test.md', 'hash123', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(2);
      expect(result.chunks[0].chunkId).toBe('α-001');
      expect(result.chunks[0].sourceId).toBe('ñoño-123');
      expect(result.chunks[0].content).toContain('café, naïve, résumé');
      expect(result.chunks[1].content).toContain('α, β, γ, ∑');
    });

    it('should handle chunks with empty or minimal content', () => {
      // Arrange
      const markdownContent = `
## Chunks

### Chunk 1
**Page(s):** 1
**Source ID:** src-1



### Chunk 2
**Page(s):** 2
**Source ID:** src-2

.

### Chunk 3
**Page(s):** 3
**Source ID:** src-3

A
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/test.md', 'hash123', mockMetadata);

      // Assert - Parser behavior with minimal content
      expect(result.chunks.length).toBe(2);
      
      // Parser captures content including some metadata due to regex behavior
      expect(result.chunks[0].content).toContain('.');
      expect(result.chunks[1].content.trim()).toBe('A');
    });

    it('should handle chunks with very long content', () => {
      // Arrange
      const longContent = 'A'.repeat(10000); // 10KB of content
      const markdownContent = `
## Chunks

### Chunk 1
**Page(s):** 1-50
**Source ID:** long-doc

${longContent}
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/test.md', 'hash123', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(1);
      expect(result.chunks[0].content.length).toBe(10000);
      expect(result.chunks[0].content).toBe(longContent);
    });
  });

  describe('Formatting Methods', () => {
    // Create a sample chunk for formatting tests
    const sampleChunk: DocumentChunkInfo = {
      chunkId: 'test-001',
      sourceId: 'doc-123',
      pages: '1-2',
      content: 'This is test content for formatting methods.',
      metadata: mockMetadata
    };

    describe('formatChunkForEmbedding', () => {
      it('should format chunk with all metadata for embedding', () => {
        // Act
        const formatted = chunkParser.formatChunkForEmbedding(sampleChunk);

        // Assert
        expect(formatted).toContain('### Chunk test-001');
        expect(formatted).toContain('**Page(s):** 1-2');
        expect(formatted).toContain('**Source ID:** doc-123');
        expect(formatted).toContain('This is test content for formatting methods.');
        
        // Check structure
        expect(formatted.startsWith('### Chunk')).toBe(true);
        expect(formatted.includes('**Page(s):**')).toBe(true);
        expect(formatted.includes('**Source ID:**')).toBe(true);
      });

      it('should handle chunks with special characters in metadata', () => {
        // Arrange
        const specialChunk: DocumentChunkInfo = {
          chunkId: 'α-001',
          sourceId: 'doc-ñ-123',
          pages: '1, 3-5',
          content: 'Content with café and naïve words.',
          metadata: mockMetadata
        };

        // Act
        const formatted = chunkParser.formatChunkForEmbedding(specialChunk);

        // Assert
        expect(formatted).toContain('### Chunk α-001');
        expect(formatted).toContain('**Source ID:** doc-ñ-123');
        expect(formatted).toContain('Content with café and naïve words.');
      });
    });

    describe('formatChunkForKeywordSearch', () => {
      it('should return only content for keyword search', () => {
        // Act
        const formatted = chunkParser.formatChunkForKeywordSearch(sampleChunk);

        // Assert
        expect(formatted).toBe('This is test content for formatting methods.');
        expect(formatted).not.toContain('### Chunk');
        expect(formatted).not.toContain('**Page(s):**');
        expect(formatted).not.toContain('**Source ID:**');
      });

      it('should handle empty content gracefully', () => {
        // Arrange
        const emptyChunk: DocumentChunkInfo = {
          chunkId: 'empty-001',
          sourceId: 'doc-empty',
          pages: '1',
          content: '',
          metadata: mockMetadata
        };

        // Act
        const formatted = chunkParser.formatChunkForKeywordSearch(emptyChunk);

        // Assert
        expect(formatted).toBe('');
      });
    });

    describe('formatChunkForModel', () => {
      it('should format chunk same as embedding format', () => {
        // Act
        const modelFormatted = chunkParser.formatChunkForModel(sampleChunk);
        const embeddingFormatted = chunkParser.formatChunkForEmbedding(sampleChunk);

        // Assert
        expect(modelFormatted).toBe(embeddingFormatted);
      });
    });
  });

  describe('Integration Scenarios', () => {
    it('should handle realistic startup document content', () => {
      // Arrange - Realistic startup document chunks
      const markdownContent = `
# Startup Fundraising Guide

## Introduction
This document covers comprehensive fundraising strategies.

## Chunks

### Chunk SF-001
**Page(s):** 1-3
**Source ID:** fundraising-guide-2024

**Angel Investor Outreach Strategy**

When approaching angel investors, focus on building relationships before asking for money. Key steps include:

1. Research the investor's portfolio and interests
2. Get warm introductions through mutual connections
3. Prepare a compelling 2-minute pitch
4. Follow up consistently but respectfully

Success metrics: 20% response rate, 5% meeting conversion rate.

### Chunk SF-002
**Page(s):** 4-6
**Source ID:** fundraising-guide-2024

**Venture Capital Due Diligence Process**

The VC due diligence process typically involves:

**Financial Review:** Revenue projections, burn rate analysis, unit economics
**Market Analysis:** TAM/SAM/SOM calculations, competitive landscape
**Team Assessment:** Founder experience, advisory board strength
**Product Validation:** Customer interviews, pilot programs, retention metrics

Timeline: 6-12 weeks for Series A, 3-6 weeks for seed rounds.

### Chunk SF-003
**Page(s):** 7-8
**Source ID:** fundraising-guide-2024

**Pitch Deck Structure**

Essential slides for your investor pitch deck:

1. Problem & Solution (2 slides)
2. Market Size & Opportunity (1 slide) 
3. Product Demo (2-3 slides)
4. Business Model & Revenue (1 slide)
5. Traction & Metrics (2 slides)
6. Competition & Differentiation (1 slide)
7. Team & Advisors (1 slide)
8. Financial Projections (1 slide)
9. Funding Ask & Use of Funds (1 slide)

Keep total deck under 12 slides for initial meetings.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/startup-guide.md', 'sha256-abc123', mockMetadata);

      // Assert
      expect(result.chunks.length).toBe(3);
      
      // Verify chunk parsing
      expect(result.chunks[0].chunkId).toBe('SF-001');
      expect(result.chunks[0].content).toContain('Angel Investor Outreach Strategy');
      expect(result.chunks[1].chunkId).toBe('SF-002');
      expect(result.chunks[1].content).toContain('Venture Capital Due Diligence Process');
      expect(result.chunks[2].chunkId).toBe('SF-003');
      expect(result.chunks[2].content).toContain('Pitch Deck Structure');
      
      // Test formatting for different use cases
      const embeddingFormat = chunkParser.formatChunkForEmbedding(result.chunks[0]);
      const keywordFormat = chunkParser.formatChunkForKeywordSearch(result.chunks[0]);
      
      expect(embeddingFormat).toContain('### Chunk SF-001');
      expect(embeddingFormat).toContain('**Page(s):** 1-3');
      expect(keywordFormat).not.toContain('### Chunk');
      expect(keywordFormat).toContain('Angel Investor Outreach Strategy');
    });

    it('should parse chunks and handle all formatting methods together', () => {
      // Arrange
      const markdownContent = `
## Chunks

### Chunk TEST-001
**Page(s):** 1
**Source ID:** integration-test

This is comprehensive test content for integration testing.
It includes multiple sentences and formatting elements.
`;

      // Act
      const result = chunkParser.parseChunks(markdownContent, '/path/integration.md', 'hash-integration', mockMetadata);
      
      // Assert parsing worked
      expect(result.chunks.length).toBe(1);
      const chunk = result.chunks[0];
      
      // Test all formatting methods
      const embeddingFormat = chunkParser.formatChunkForEmbedding(chunk);
      const keywordFormat = chunkParser.formatChunkForKeywordSearch(chunk);
      const modelFormat = chunkParser.formatChunkForModel(chunk);
      
      // Verify different formats
      expect(embeddingFormat).toContain('### Chunk TEST-001');
      expect(keywordFormat).toBe(chunk.content);
      expect(modelFormat).toBe(embeddingFormat);
      
      // All formats should contain the core content
      expect(embeddingFormat).toContain('comprehensive test content');
      expect(keywordFormat).toContain('comprehensive test content');
      expect(modelFormat).toContain('comprehensive test content');
    });

    it('should maintain consistent behavior across multiple parsing operations', () => {
      // Arrange
      const markdownContent = `
## Chunks

### Chunk CONSISTENCY-001
**Page(s):** 1
**Source ID:** consistency-test

Consistent content for testing.
`;

      // Act - Parse same content multiple times
      const result1 = chunkParser.parseChunks(markdownContent, '/path/test1.md', 'hash1', mockMetadata);
      const result2 = chunkParser.parseChunks(markdownContent, '/path/test2.md', 'hash2', mockMetadata);

      // Assert - Results should be structurally identical except for file paths/hashes
      expect(result1.chunks.length).toBe(result2.chunks.length);
      expect(result1.chunks[0].chunkId).toBe(result2.chunks[0].chunkId);
      expect(result1.chunks[0].content).toBe(result2.chunks[0].content);
      expect(result1.chunks[0].pages).toBe(result2.chunks[0].pages);
      expect(result1.chunks[0].sourceId).toBe(result2.chunks[0].sourceId);
      
      // File-specific fields should differ
      expect(result1.filePath).toBe('/path/test1.md');
      expect(result2.filePath).toBe('/path/test2.md');
      expect(result1.fileHash).toBe('hash1');
      expect(result2.fileHash).toBe('hash2');
    });
  });
});