/**
 * Chunk parser for RAG-optimized markdown documents with chunk structure
 */
import { MarkdownMetadata } from './markdownParser';

export interface DocumentChunkInfo {
  chunkId: string;
  sourceId: string;
  pages: string;
  content: string;
  metadata: MarkdownMetadata;
}

export interface ParsedChunks {
  metadata: MarkdownMetadata;
  chunks: DocumentChunkInfo[];
  filePath: string;
  fileHash: string;
}

export class ChunkParser {
  /**
   * Parse chunks from RAG-optimized markdown content
   */
  parseChunks(markdownContent: string, filePath: string, fileHash: string, documentMetadata: MarkdownMetadata): ParsedChunks {
    const chunks: DocumentChunkInfo[] = [];
    
    // Find the chunks section - capture to end of document to avoid internal H2 truncation
    const chunksSectionMatch = markdownContent.match(/## Chunks\s*\n([\s\S]*)$/);
    
    if (!chunksSectionMatch) {
      return {
        metadata: documentMetadata,
        chunks: [],
        filePath,
        fileHash
      };
    }
    
    const chunksContent = chunksSectionMatch[1];
    
    // Parse individual chunks using regex - be whitespace-tolerant with multiple newlines
    const chunkRegex = /### Chunk[ \t]+([^\n]+)\s*\n\*\*Page\(s\):\*\*[ \t]*([^\n]+)\s*\n\*\*Source ID:\*\*[ \t]*([^\n]+)\s*\n([\s\S]*?)(?=\n+### Chunk[ \t]+|$)/g;
    
    let match;
    while ((match = chunkRegex.exec(chunksContent)) !== null) {
      const [, chunkId, pages, sourceId, content] = match;
      
      chunks.push({
        chunkId: chunkId.trim(),
        sourceId: sourceId.trim(),
        pages: pages.trim(),
        content: content.trim(),
        metadata: documentMetadata
      });
    }
    
    
    return {
      metadata: documentMetadata,
      chunks,
      filePath,
      fileHash
    };
  }

  /**
   * Create a complete chunk text including metadata for embedding and search
   */
  formatChunkForEmbedding(chunk: DocumentChunkInfo): string {
    return `### Chunk ${chunk.chunkId}
**Page(s):** ${chunk.pages}
**Source ID:** ${chunk.sourceId}

${chunk.content}`;
  }

  /**
   * Create chunk text for BM25 keyword search (content only for better matching)
   */
  formatChunkForKeywordSearch(chunk: DocumentChunkInfo): string {
    return chunk.content;
  }

  /**
   * Create chunk text to pass to the model (includes all metadata as requested)
   */
  formatChunkForModel(chunk: DocumentChunkInfo): string {
    return this.formatChunkForEmbedding(chunk);
  }
}

export const chunkParser = new ChunkParser();