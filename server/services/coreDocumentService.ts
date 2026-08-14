import path from 'path';
import { markdownParser, type ParsedMarkdown } from './markdownParser.js';
import { chunkParser, type ParsedChunks, type DocumentChunkInfo } from './chunkParser.js';
import { bm25Search } from './bm25Search.js';
import { storage } from '../storage.js';
import type { EmbeddingJobService } from './embeddingJobService';
import { estimateTokenCount } from './openai.js';
import type { Document } from '../../shared/schema.js';
import { logger } from '../utils/logger';

export class CoreDocumentService {
  private readonly coreDocumentsPath: string;
  private isProcessing = false;
  private embeddingJobService: EmbeddingJobService;

  constructor(embeddingJobService: EmbeddingJobService) {
    this.coreDocumentsPath = path.join(process.cwd(), 'core-documents');
    this.embeddingJobService = embeddingJobService;
  }

  /**
   * Initialize core documents - scan files and process new/updated ones
   */
  async initialize(): Promise<void> {
    if (this.isProcessing) {
      return;
    }

    this.isProcessing = true;

    try {
      // Scan for markdown files
      const markdownFiles = await markdownParser.scanMarkdownFiles(this.coreDocumentsPath);

      // Clean up orphaned documents (records for files that no longer exist)
      await this.cleanupOrphanedDocuments(markdownFiles);

      if (markdownFiles.length === 0) {
        return;
      }

      // Process each file
      let newCount = 0;
      let updatedCount = 0;
      let errorCount = 0;

      for (const filePath of markdownFiles) {
        try {
          const relativePath = path.relative(process.cwd(), filePath);
          const result = await this.processMarkdownFile(relativePath);
          
          if (result.action === 'created') {
            newCount++;
          } else if (result.action === 'updated') {
            updatedCount++;
          }
        } catch (error) {
          logger.error(`[CoreDocuments] Error processing ${filePath}:`, error);
          errorCount++;
        }
      }

    } catch (error) {
      logger.error('[CoreDocuments] Error during initialization:', error);
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Process a single markdown file - create or update document with chunks
   */
  private async processMarkdownFile(relativePath: string): Promise<{ action: 'created' | 'updated' | 'skipped' }> {
    try {
      // Parse the markdown file
      const parsed = await markdownParser.parseFile(relativePath);
      
      // Parse chunks from the markdown content
      const parsedChunks = chunkParser.parseChunks(parsed.content, parsed.filePath, parsed.fileHash, parsed.metadata);
      
      if (parsedChunks.chunks.length === 0) {
        return { action: 'skipped' };
      }
      
      // Check if document already exists in database
      const existingDocument = await storage.getSystemDocumentByPath(relativePath);
      
      if (existingDocument) {
        // Check if file has been modified
        if (existingDocument.fileHash === parsed.fileHash) {
          // File hasn't changed, but check if chunks and embeddings exist
          const chunks = await storage.getDocumentChunks(existingDocument.id);
          if (chunks.length === 0) {
            await this.createChunksForDocument(existingDocument, parsedChunks.chunks);
            return { action: 'updated' };
          }
          
          // Check if embeddings exist for the chunks
          const embeddings = await storage.getDocumentEmbeddings(existingDocument.id);
          if (embeddings.length === 0) {
            // Chunks exist but no embeddings - create embedding job
            await this.embeddingJobService.enqueueJob(existingDocument.id, null, 'new_document');
            return { action: 'updated' };
          }
          
          return { action: 'skipped' };
        }
        
        // File has changed, update existing document with new chunks
        await this.updateExistingDocumentWithChunks(existingDocument, parsed, parsedChunks);
        return { action: 'updated' };
      } else {
        // New file, create document with chunks
        await this.createNewDocumentWithChunks(parsed, parsedChunks);
        return { action: 'created' };
      }
    } catch (error) {
      logger.error(`[CoreDocuments] Error processing file ${relativePath}:`, error);
      throw error;
    }
  }

  /**
   * Create a new system document with chunks from parsed markdown
   */
  private async createNewDocumentWithChunks(parsed: ParsedMarkdown, parsedChunks: ParsedChunks): Promise<void> {
    
    const tokenCount = estimateTokenCount(parsed.content);
    
    // Create document record (store minimal content, main content is in chunks)
    const document = await storage.createDocument({
      userId: null, // System documents don't belong to a user
      type: parsed.metadata.category || 'reference',
      title: parsed.metadata.title,
      content: `Document with ${parsedChunks.chunks.length} chunks`, // Minimal content
      status: 'generated',
      isSystemDocument: true,
      filePath: parsed.filePath,
      fileHash: parsed.fileHash,
      tokenCount,
    });

    // Create individual chunks
    await this.createChunksForDocument(document, parsedChunks.chunks);
    
  }

  /**
   * Update existing system document with new chunks
   */
  private async updateExistingDocumentWithChunks(existingDocument: Document, parsed: ParsedMarkdown, parsedChunks: ParsedChunks): Promise<void> {
    
    const tokenCount = estimateTokenCount(parsed.content);
    
    // Update document record
    const updatedDocument = await storage.updateDocument(existingDocument.id, {
      title: parsed.metadata.title,
      type: parsed.metadata.category || existingDocument.type,
      content: `Document with ${parsedChunks.chunks.length} chunks`, // Minimal content
      fileHash: parsed.fileHash,
      tokenCount,
    });

    if (!updatedDocument) {
      throw new Error(`Failed to update document ${existingDocument.id}`);
    }

    // Remove old chunks and embeddings
    await this.removeExistingChunks(updatedDocument.id);
    
    // Create new chunks
    await this.createChunksForDocument(updatedDocument, parsedChunks.chunks);
    
  }

  /**
   * Create chunks for a document and add them to BM25 index
   */
  private async createChunksForDocument(document: Document, chunks: DocumentChunkInfo[]): Promise<void> {
    try {
      // Prepare chunks for batch creation
      const chunkRecords = chunks.map((chunk, i) => {
        const chunkContent = chunkParser.formatChunkForEmbedding(chunk);
        const tokenCount = estimateTokenCount(chunkContent);
        
        return {
          documentId: document.id,
          chunkIndex: i,
          content: chunkContent,
          metadata: {
            chunkId: chunk.chunkId,
            sourceId: chunk.sourceId,
            pages: chunk.pages,
            originalContent: chunk.content
          },
          tokenCount,
        };
      });
      
      // Create all chunks in database at once
      const dbChunks = await storage.createDocumentChunks(chunkRecords);
      
      // Add to BM25 index for keyword search
      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const dbChunk = dbChunks[i];
        const keywordContent = chunkParser.formatChunkForKeywordSearch(chunk);
        bm25Search.addDocument(dbChunk.id, keywordContent);
      }
      
      // Create embedding job for the document (will process all chunks)
      await this.embeddingJobService.enqueueJob(document.id, null, 'new_document');
      
    } catch (error) {
      logger.error(`[CoreDocuments] Error creating chunks for document ${document.id}:`, error);
      throw error;
    }
  }

  /**
   * Remove existing chunks and clear from BM25 index
   */
  private async removeExistingChunks(documentId: number): Promise<void> {
    try {
      // Get existing chunks to remove from BM25 index
      const existingChunks = await storage.getDocumentChunks(documentId);
      
      if (existingChunks.length > 0) {
        // Remove from BM25 index
        for (const chunk of existingChunks) {
          bm25Search.removeDocument(chunk.id);
        }
        
        // Mark embeddings as stale
        const chunkIds = existingChunks.map(chunk => chunk.id);
        await storage.markEmbeddingsStale(chunkIds);
        
        // Delete chunks from database
        await storage.deleteDocumentChunks(documentId);
        
      }
    } catch (error) {
      logger.error(`[CoreDocuments] Error removing existing chunks for document ${documentId}:`, error);
      throw error;
    }
  }

  /**
   * Clean up orphaned system documents that no longer have corresponding files
   */
  private async cleanupOrphanedDocuments(existingFiles: string[]): Promise<void> {
    try {
      // Get all system documents from database
      const systemDocuments = await storage.getSystemDocuments();
      
      // Convert file paths to relative paths for comparison
      const existingRelativePaths = existingFiles.map(filePath => 
        path.relative(process.cwd(), filePath)
      );

      let cleanupCount = 0;
      
      for (const document of systemDocuments) {
        // Check if the file still exists on disk
        if (!existingRelativePaths.includes(document.filePath!)) {
          // File no longer exists, clean up the orphaned record
          await this.removeOrphanedDocument(document);
          cleanupCount++;
        }
      }

      if (cleanupCount > 0) {
        logger.info(`[CoreDocuments] Cleaned up ${cleanupCount} orphaned system document(s)`);
      }
    } catch (error) {
      logger.error('[CoreDocuments] Error during orphan cleanup:', error);
      // Don't throw - continue with processing existing files
    }
  }

  /**
   * Remove an orphaned system document and all its associated data
   */
  private async removeOrphanedDocument(document: Document): Promise<void> {
    try {
      logger.info(`[CoreDocuments] Removing orphaned document: "${document.title}" (${document.filePath})`);
      
      // Remove chunks from BM25 index and database
      await this.removeExistingChunks(document.id);
      
      // Remove the document record
      await storage.deleteDocument(document.id);
      
    } catch (error) {
      logger.error(`[CoreDocuments] Error removing orphaned document ${document.id}:`, error);
      throw error;
    }
  }

  /**
   * Get statistics about core documents
   */
  async getStats(): Promise<{
    totalDocuments: number;
    documentsWithEmbeddings: number;
    pendingJobs: number;
  }> {
    try {
      const stats = await storage.getCoreDocumentStats();
      return stats;
    } catch (error) {
      logger.error('[CoreDocuments] Error getting stats:', error);
      return {
        totalDocuments: 0,
        documentsWithEmbeddings: 0,
        pendingJobs: 0,
      };
    }
  }

  /**
   * Manually refresh core documents (for development/admin use)
   */
  async refresh(): Promise<void> {
    await this.initialize();
  }
}

export const coreDocumentService = new CoreDocumentService();