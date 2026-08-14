import { storage } from "../storage";
import { estimateTokenCount } from "../utils/tokenizer";
import { EmbeddingModel } from "../adapters/interfaces/embeddingModel";
import { Document, DocumentChunk, DocumentEmbedding } from "@shared/schema";
import { queryPreprocessor, ProcessedQuery } from "./queryPreprocessor";
import { bm25Search, BM25SearchResult } from "./bm25Search";
import { crossEncoder } from "./crossEncoder";
import { rrfFusion } from "./rrfFusion";
import { mmrDiversity } from "./mmrDiversity";
import { SEARCH_CONFIG } from "../../shared/searchConfig";
import { logger } from '../utils/logger';

export interface RAGResult {
  chunks: Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>;
  context: string;
  citationMap: Map<string, { docId: number; docTitle: string; docUrl?: string }>;
  stats: {
    totalChunks: number;
    freshChunks: number;
    staleChunks: number;
    avgSimilarity: number;
  };
}

export interface RAGOptions {
  limit?: number;
  similarityThreshold?: number;
  documentIds?: number[];
  includeFallback?: boolean;
  maxContextTokens?: number;
}

class RAGService {
  private embeddingModel: EmbeddingModel;
  private queryEmbeddingCache: Map<string, number[]> = new Map();

  constructor(embeddingModel: EmbeddingModel) {
    this.embeddingModel = embeddingModel;
  }

  /**
   * Generate embeddings for a query text
   * Uses in-memory cache to avoid redundant API calls for identical queries
   */
  async generateQueryEmbedding(query: string): Promise<number[]> {
    // Check cache first
    const cached = this.queryEmbeddingCache.get(query);
    if (cached) {
      logger.info(`[RAGService] Using cached embedding for query: "${query.substring(0, 50)}${query.length > 50 ? '...' : ''}"`);
      return cached;
    }

    try {
      // Use EmbeddingModel adapter for single query embedding
      const embeddingRequest = {
        content: query,
        chunkId: 0, // Not applicable for query embeddings
        chunkIndex: 0 // Not applicable for query embeddings
      };

      const result = await this.embeddingModel.generateEmbeddings([embeddingRequest]);

      if (!result.results?.[0]?.embedding) {
        throw new Error("No embedding returned from embedding model");
      }

      const embedding = result.results[0].embedding;

      // Cache the result for future use
      this.queryEmbeddingCache.set(query, embedding);
      logger.info(`[RAGService] Generated and cached new embedding for query: "${query.substring(0, 50)}${query.length > 50 ? '...' : ''}"`);

      return embedding;
    } catch (error) {
      logger.error("[RAGService] Error generating query embedding:", error);
      throw new Error("Failed to generate query embedding");
    }
  }

  /**
   * Search for relevant document chunks using hybrid search (semantic + BM25 keyword search)
   */
  async searchDocuments(
    userId: string,
    query: string,
    options: RAGOptions = {}
  ): Promise<RAGResult> {
    const {
      limit = 8,
      similarityThreshold = 0.7,
      documentIds,
      includeFallback = true,
      maxContextTokens = 8000,
    } = options;

    try {
      // Check if query preprocessing is enabled
      const enablePreprocessing = process.env.RAG_PREPROCESSING !== 'false';
      
      let searchQueries: string[];
      let processedQuery: ProcessedQuery | undefined = undefined;
      
      if (enablePreprocessing) {
        // Process query for better matching
        processedQuery = queryPreprocessor.processQuery(query);
        searchQueries = queryPreprocessor.createSearchQueries(processedQuery);
        
        if (process.env.NODE_ENV === 'development') {
        }
      } else {
        // Use original query only
        searchQueries = [query];
      }

      // Perform enhanced hybrid search with RRF, MMR, and cross-encoder reranking
      const hybridResults = await this.performEnhancedHybridSearch(
        userId, 
        query,
        searchQueries, 
        {
          limit,
          similarityThreshold,
          documentIds,
          includeFallback
        },
        processedQuery
      );

      // Results are already processed through the complete pipeline
      let results = hybridResults;

      // Log final RAG results for observability
      if (process.env.NODE_ENV === 'development') {
        logger.info(`[RAG] Final results for query: "${query}"`);
        logger.info(`[RAG] Found ${results.length} chunks:`);
        results.forEach((item, index) => {
          // Try to get meaningful chunk ID from metadata
          const metadata = item.chunk.metadata as any;
          const chunkId = metadata?.chunkId || `chunk-${item.chunk.chunkIndex}`;
          logger.info(`  ${index + 1}. ${item.document.isSystemDocument ? '[SYSTEM]' : '[USER]'} "${item.document.title}" (Chunk: ${chunkId}, similarity: ${item.similarity.toFixed(3)})`);
        });
      }

      // Build context string and citation map with token budget
      const { context, citationMap } = this.buildContextAndCitations(results, maxContextTokens);

      // Calculate stats
      const stats = this.calculateStats(results);

      return {
        chunks: results,
        context,
        citationMap,
        stats,
      };
    } catch (error) {
      logger.error("[RAGService] Error searching documents:", error);
      throw new Error("Failed to search documents");
    }
  }

  /**
   * Enhanced hybrid search with SEPARATE pipelines for core docs and user docs.
   * This ensures both sources survive the full ranking process and get representation
   * in final results, even when one source has lower similarity scores.
   */
  private async performEnhancedHybridSearch(
    userId: string,
    originalQuery: string,
    searchQueries: string[],
    options: {
      limit: number;
      similarityThreshold: number;
      documentIds?: number[];
      includeFallback: boolean;
    },
    processedQuery?: ProcessedQuery
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>> {
    const { similarityThreshold, documentIds } = options;

    // Generate BM25-optimized keyword queries
    const bm25Queries = processedQuery
      ? queryPreprocessor.createBM25Queries(processedQuery)
      : queryPreprocessor.createBM25Queries(originalQuery);

    // Step 1: Get semantic candidates from both sources (split search)
    const semanticCandidates = await this.performSemanticSearch(userId, searchQueries, {
      limit: 100,
      similarityThreshold,
      documentIds
    });

    // Split semantic results by document type
    const coreDocCandidates = semanticCandidates.filter(c => c.document.isSystemDocument);
    const userDocCandidates = semanticCandidates.filter(c => !c.document.isSystemDocument);

    // Step 2: Get BM25 candidates (currently only indexes core docs)
    const bm25Candidates = await this.performBM25Search(bm25Queries, SEARCH_CONFIG.BM25_TOP_K);

    // Get query embedding for MMR
    const queryEmbedding = searchQueries.length > 0
      ? await this.generateQueryEmbedding(searchQueries[0])
      : undefined;

    // Step 3: Run SEPARATE ranking pipelines for each source
    const [coreDocResults, userDocResults] = await Promise.all([
      this.rankCandidates(
        coreDocCandidates,
        bm25Candidates, // BM25 only has core docs
        originalQuery,
        queryEmbedding,
        SEARCH_CONFIG.CORE_DOCS_FINAL_SLOTS,
        'core'
      ),
      this.rankCandidates(
        userDocCandidates,
        [], // No BM25 for user docs (not indexed)
        originalQuery,
        queryEmbedding,
        SEARCH_CONFIG.USER_DOCS_FINAL_SLOTS,
        'user'
      ),
    ]);

    // Step 4: Merge results from both pipelines
    const mergedResults = [...coreDocResults, ...userDocResults]
      .sort((a, b) => b.similarity - a.similarity);

    if (process.env.NODE_ENV === 'development') {
      const coreCount = mergedResults.filter(r => r.document.isSystemDocument).length;
      const userCount = mergedResults.filter(r => !r.document.isSystemDocument).length;
      logger.info(`[RAG] Final merged results: ${coreCount} core docs, ${userCount} user docs`);
    }

    return mergedResults;
  }

  /**
   * Run the ranking pipeline (RRF fusion, MMR diversity, cross-encoder) on a set of candidates
   */
  private async rankCandidates(
    semanticCandidates: Array<{ chunk: DocumentChunk; document: Document; embedding: DocumentEmbedding; similarity: number }>,
    bm25Candidates: Array<{ chunk: DocumentChunk; document: Document; embedding: DocumentEmbedding; keywordScore: number }>,
    originalQuery: string,
    queryEmbedding: number[] | undefined,
    limit: number,
    sourceLabel: string
  ): Promise<Array<{ chunk: DocumentChunk; document: Document; embedding: DocumentEmbedding; similarity: number }>> {
    // If no candidates from either source, return empty
    if (semanticCandidates.length === 0 && bm25Candidates.length === 0) {
      return [];
    }

    // RRF Fusion
    const semanticRankedItems = semanticCandidates.map(item =>
      rrfFusion.createRankedItem(item, (item: any) => `chunk_${item.chunk.id}`, item.similarity)
    );

    const bm25RankedItems = bm25Candidates.map(item =>
      rrfFusion.createRankedItem(item, (item: any) => `chunk_${item.chunk.id}`, item.keywordScore)
    );

    const fusedResults = rrfFusion.fuse({
      semantic: semanticRankedItems,
      bm25: bm25RankedItems
    });

    if (fusedResults.length === 0) {
      return [];
    }

    // MMR Diversity Selection
    const mmrCandidates = fusedResults.map(fusedItem => ({
      item: fusedItem.item,
      relevanceScore: fusedItem.rrfScore,
      embedding: this.extractEmbedding(fusedItem.item)
    }));

    const diverseResults = mmrDiversity.selectDiverseDocuments(
      mmrCandidates,
      Math.min(SEARCH_CONFIG.CROSS_ENCODER_TOP_K, fusedResults.length),
      queryEmbedding
    );

    if (diverseResults.length === 0) {
      return [];
    }

    // Cross-Encoder Reranking
    const documentsForReranking = diverseResults.map(result => ({
      content: result.item.chunk.content,
      ...result.item
    }));

    const rerankedResults = await crossEncoder.rerank(
      originalQuery,
      documentsForReranking,
      limit
    );

    // Format final results
    const finalResults = rerankedResults.map(rerankedItem => ({
      chunk: rerankedItem.item.chunk,
      document: rerankedItem.item.document,
      embedding: rerankedItem.item.embedding,
      similarity: rerankedItem.confidence
    }));

    logger.info(`[RAG] ${sourceLabel} pipeline: ${semanticCandidates.length} semantic -> ${fusedResults.length} fused -> ${diverseResults.length} diverse -> ${finalResults.length} final`);

    return finalResults;
  }

  /**
   * Perform split semantic search: parallel search of core docs and user docs with reserved slots
   * This ensures results from BOTH sources are always included, even when similarity varies
   */
  private async performSemanticSearch(
    userId: string,
    searchQueries: string[],
    options: {
      limit: number;
      similarityThreshold: number;
      documentIds?: number[];
    }
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>> {
    const coreDocsResults = new Map<number, any>();
    const userDocsResults = new Map<number, any>();
    const variantCount = Math.min(3, searchQueries.length);

    // Calculate per-variant limits based on reserved slots
    const coreDocsPerVariant = Math.ceil(SEARCH_CONFIG.CORE_DOCS_RESERVED_SLOTS / variantCount);
    const userDocsPerVariant = Math.ceil(SEARCH_CONFIG.USER_DOCS_RESERVED_SLOTS / variantCount);

    for (let i = 0; i < variantCount; i++) {
      const searchQuery = searchQueries[i];
      const queryEmbedding = await this.generateQueryEmbedding(searchQuery);

      // SPLIT SEARCH: Query core docs and user docs in parallel
      const [coreResults, userResults] = await Promise.all([
        storage.searchCoreDocuments(queryEmbedding, {
          limit: coreDocsPerVariant,
          similarityThreshold: 0.0,
          preferFresh: true,
        }),
        storage.searchUserDocuments(userId, queryEmbedding, {
          limit: userDocsPerVariant,
          similarityThreshold: 0.0,
          documentIds: options.documentIds,
          preferFresh: true,
        }),
      ]);

      // Add core docs results (deduplicating by chunk ID, keeping highest similarity)
      coreResults.forEach(result => {
        const existing = coreDocsResults.get(result.chunk.id);
        if (!existing || result.similarity > existing.similarity) {
          coreDocsResults.set(result.chunk.id, result);
        }
      });

      // Add user docs results (deduplicating by chunk ID, keeping highest similarity)
      userResults.forEach(result => {
        const existing = userDocsResults.get(result.chunk.id);
        if (!existing || result.similarity > existing.similarity) {
          userDocsResults.set(result.chunk.id, result);
        }
      });
    }

    // Get top results from each source (up to reserved slots)
    const topCoreDocs = Array.from(coreDocsResults.values())
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, SEARCH_CONFIG.CORE_DOCS_RESERVED_SLOTS);

    const topUserDocs = Array.from(userDocsResults.values())
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, SEARCH_CONFIG.USER_DOCS_RESERVED_SLOTS);

    // Log split search results for observability
    logger.info(`[RAG] Split search: ${topCoreDocs.length} core docs, ${topUserDocs.length} user docs`);

    // Merge results and sort by similarity
    // Both sources get their reserved slots, then combined and sorted
    const mergedResults = [...topCoreDocs, ...topUserDocs]
      .sort((a, b) => b.similarity - a.similarity);

    return mergedResults;
  }

  /**
   * Perform BM25 keyword search  
   */
  private async performBM25Search(
    bm25Queries: string[],
    limit: number
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    keywordScore: number;
  }>> {
    const bm25Results = new Map<number, any>();
    
    for (const bm25Query of bm25Queries.slice(0, 3)) {
      const keywordResults = bm25Search.search(bm25Query, limit);
      
      // Individual fetches (batch methods don't exist in storage)
      for (const result of keywordResults) {
        const existing = bm25Results.get(result.chunkId);
        if (!existing || result.score > existing.keywordScore) {
          try {
            const chunk = await storage.getDocumentChunkById(result.chunkId);
            if (chunk) {
              const document = await storage.getDocument(chunk.documentId);
              if (document) {
                const basicEmbedding = {
                  id: 0,
                  chunkId: chunk.id,
                  embedding: new Array(1536).fill(0),
                  isFresh: true,
                  createdAt: new Date(),
                };

                bm25Results.set(result.chunkId, {
                  chunk,
                  document,
                  embedding: basicEmbedding,
                  keywordScore: result.score
                });
              }
            }
          } catch (error) {
            logger.warn(`[EnhancedRAG] Could not fetch chunk ${result.chunkId}:`, error);
          }
        }
      }
    }

    // CRITICAL FIX: Sort by keywordScore descending for proper RRF ranking
    return Array.from(bm25Results.values())
      .sort((a, b) => b.keywordScore - a.keywordScore);
  }



  /**
   * Extract embedding from item for MMR calculation
   */
  private extractEmbedding(item: any): number[] | undefined {
    // CRITICAL FIX: Handle DocumentEmbedding object structure properly
    if (item.embedding?.embedding && Array.isArray(item.embedding.embedding)) {
      return item.embedding.embedding;
    }
    
    // Handle direct embedding array
    if (Array.isArray(item.embedding)) {
      return item.embedding;
    }
    
    // Handle nested chunk embedding
    if (item.chunk?.embedding && Array.isArray(item.chunk.embedding)) {
      return item.chunk.embedding;
    }
    
    // Handle documentEmbedding structure
    if (item.documentEmbedding?.embedding && Array.isArray(item.documentEmbedding.embedding)) {
      return item.documentEmbedding.embedding;
    }
    
    return undefined;
  }

  /**
   * Log query preprocessing information for observability (development only)
   */
  private logQueryProcessing(processedQuery: ProcessedQuery, searchQueries: string[]): void {
    const queryHash = processedQuery.original.length > 20 ? `${processedQuery.original.substring(0, 20)}...` : processedQuery.original;
    logger.info(`[RAG] 🔄 Query preprocessing: "${queryHash}"`);
    logger.info(`[RAG]   Expanded (${processedQuery.expanded.length}), Concepts (${processedQuery.concepts.length}), Search variants (${searchQueries.length})`);
    
    // Only log detailed info in development
    if (process.env.RAG_VERBOSE_LOGS === 'true') {
      logger.info(`[RAG]   Expanded: [${processedQuery.expanded.slice(0, 3).join(', ')}${processedQuery.expanded.length > 3 ? '...' : ''}]`);
      logger.info(`[RAG]   Concepts: [${processedQuery.concepts.slice(0, 3).join(', ')}${processedQuery.concepts.length > 3 ? '...' : ''}]`);
    }
  }

  /**
   * Log detailed search results for observability
   */
  private logSearchResults(
    query: string,
    results: Array<{
      chunk: DocumentChunk;
      document: Document;
      embedding: DocumentEmbedding;
      similarity: number;
    }>,
    primaryThreshold: number,
    includedFallback: boolean
  ): void {
    // Only log in development or when verbose logging is enabled
    if (process.env.NODE_ENV !== 'development' && process.env.RAG_VERBOSE_LOGS !== 'true') {
      return;
    }
    
    const queryHash = query.length > 20 ? `${query.substring(0, 20)}...` : query;
    
    if (results.length === 0) {
      logger.info(`[RAG] 🔍 Query: "${queryHash}"`);
      logger.info(`[RAG] ❌ No results found (threshold: ${primaryThreshold})`);
      return;
    }

    logger.info(`[RAG] 🔍 Query: "${queryHash}"`);
    logger.info(`[RAG] 📊 Found ${results.length} relevant chunks (threshold: ${primaryThreshold}${includedFallback ? ' + fallback' : ''})`);
    
    // Show top 5 results with similarity scores
    const topResults = results.slice(0, 5);
    logger.info(`[RAG] 🏆 Top matches:`);
    
    topResults.forEach((result, index) => {
      const { chunk, document, embedding, similarity } = result;
      const freshness = embedding.isFresh ? "✅ fresh" : "⚠️ stale";
      const score = (similarity * 100).toFixed(1);
      logger.info(`[RAG]   ${index + 1}. ${score}% | ${document.title} (${document.type}) | ${freshness}`);
      
      // Only show content preview in verbose mode
      if (process.env.RAG_VERBOSE_LOGS === 'true') {
        const preview = chunk.content.substring(0, 80).replace(/\n/g, ' ');
        logger.info(`[RAG]      "${preview}${chunk.content.length > 80 ? '...' : ''}"`);      
      }
    });

    // Show distribution stats
    const freshCount = results.filter(r => r.embedding.isFresh).length;
    const staleCount = results.length - freshCount;
    const avgSimilarity = (results.reduce((sum, r) => sum + r.similarity, 0) / results.length * 100).toFixed(1);
    const minSimilarity = (Math.min(...results.map(r => r.similarity)) * 100).toFixed(1);
    const maxSimilarity = (Math.max(...results.map(r => r.similarity)) * 100).toFixed(1);
    
    logger.info(`[RAG] 📈 Stats: ${freshCount} fresh, ${staleCount} stale | Similarity: ${minSimilarity}%-${maxSimilarity}% (avg: ${avgSimilarity}%)`);
  }

  /**
   * Build formatted context string with citations, respecting token budget
   */
  private buildContextAndCitations(
    results: Array<{
      chunk: DocumentChunk;
      document: Document;
      embedding: DocumentEmbedding;
      similarity: number;
    }>,
    maxContextTokens: number = 8000
  ): { context: string; citationMap: Map<string, { docId: number; docTitle: string; docUrl?: string }> } {
    const citationMap = new Map<string, { docId: number; docTitle: string; docUrl?: string }>();
    const contextParts: string[] = [];
    let currentTokens = 0;

    for (const result of results) {
      const { chunk, document, embedding } = result;
      const citationId = `${document.type}-${document.id}`;
      
      // Format chunk content with citation and metadata
      const freshness = embedding.isFresh ? "" : " (may be outdated)";
      
      // Extract metadata if available
      let metadataInfo = '';
      if (chunk.metadata && typeof chunk.metadata === 'object') {
        const metadata = chunk.metadata as any;
        const sourceId = metadata.sourceId ? ` | Source ID: ${metadata.sourceId}` : '';
        const pages = metadata.pages ? ` | Page(s): ${metadata.pages}` : '';
        metadataInfo = sourceId + pages;
      }
      
      const header = `--- From ${document.title} (${document.type})${metadataInfo}${freshness} ---`;
      const content = chunk.content.trim();
      const formattedChunk = `${header}\n${content}`;
      
      // Check if adding this chunk would exceed token budget
      const chunkTokens = estimateTokenCount(formattedChunk);
      if (currentTokens + chunkTokens > maxContextTokens) {
        if (contextParts.length === 0) {
          // If this is the first chunk and it's too large, truncate it with token-accurate trimming
          
          // Binary search for the longest content that fits within token budget
          let low = 0;
          let high = content.length;
          let bestFit = '';
          
          while (low <= high) {
            const mid = Math.floor((low + high) / 2);
            const testContent = content.substring(0, mid) + (mid < content.length ? '...' : '');
            const testChunk = `${header}\n${testContent}`;
            const testTokens = estimateTokenCount(testChunk);
            
            if (testTokens <= maxContextTokens) {
              bestFit = testChunk;
              low = mid + 1;
            } else {
              high = mid - 1;
            }
          }
          
          if (bestFit) {
            contextParts.push(bestFit);
            currentTokens = estimateTokenCount(bestFit);
          } else {
          }
        } else {
          break;
        }
      } else {
        contextParts.push(formattedChunk);
        currentTokens += chunkTokens;
      }
      
      // Add to citation map
      if (!citationMap.has(citationId)) {
        citationMap.set(citationId, {
          docId: document.id,
          docTitle: document.title,
          docUrl: document.googleDocUrl || undefined,
        });
      }
    }

    const context = contextParts.join("\n\n");
    
    return { context, citationMap };
  }

  /**
   * Calculate retrieval statistics
   */
  private calculateStats(
    results: Array<{
      chunk: DocumentChunk;
      document: Document;
      embedding: DocumentEmbedding;
      similarity: number;
    }>
  ) {
    const totalChunks = results.length;
    const freshChunks = results.filter(r => r.embedding.isFresh).length;
    const staleChunks = totalChunks - freshChunks;
    const avgSimilarity = totalChunks > 0 
      ? results.reduce((sum, r) => sum + r.similarity, 0) / totalChunks 
      : 0;

    return {
      totalChunks,
      freshChunks,
      staleChunks,
      avgSimilarity,
    };
  }

  /**
   * Get user's embedding statistics for debugging/monitoring
   */
  async getUserStats(userId: string) {
    try {
      return await storage.getUserEmbeddingStats(userId);
    } catch (error) {
      logger.error("[RAGService] Error getting user stats:", error);
      throw new Error("Failed to get user embedding statistics");
    }
  }

  /**
   * Format RAG results for inclusion in chat context
   */
  formatForChat(ragResult: RAGResult): {
    systemPrompt: string;
    userContext: string;
    citations: Array<{ docId: number; docTitle: string; docUrl?: string }>;
  } {
    const { context, citationMap, stats } = ragResult;

    const systemPrompt = `You are an AI startup assistant with access to the user's business documents. Use the provided document context to give specific, actionable advice.

DOCUMENT CONTEXT:
${context}

CRITICAL INSTRUCTIONS (OVERRIDE GENERAL ONBOARDING BEHAVIOR WHEN DOCUMENTS ARE AVAILABLE):
- When document context is provided above, you have ENOUGH INFORMATION to answer the user's question - DO NOT ask clarifying questions
- When the user asks about "my business", "my company", "my product", or uses ANY possessive reference, you MUST use the document context to provide specific details IMMEDIATELY
- DO NOT ask clarifying questions if document context is available - USE THE DOCUMENT CONTEXT IMMEDIATELY
- DO NOT provide generic advice when document context is available - ALWAYS incorporate specific details from the documents
- If documents mention: company/product names, target customers, market segments, business model details, or any business-specific information, you MUST reference these in your response
- When answering questions like "How should I market my business?", use the document context to identify: target customers, market segments, product details, and incorporate these into your marketing advice IMMEDIATELY - do not ask for more information
- Mention document names when citing information (e.g., "According to your Business Plan..." or "Your ICP document shows...")
- If the context doesn't contain relevant information, say so clearly, but first check if any documents might be relevant
- Provide actionable startup advice based on the available context
- Be specific and cite your sources when possible
- OVERRIDE: Even if general instructions say to ask questions first, when document context is available, use it immediately to answer the question
- START YOUR RESPONSE by referencing the document context (e.g., "Based on your [document name]..." or "According to your documents...") - this ensures you use the context immediately

EXAMPLES:
- If documents mention "B2B SaaS companies with 50-200 employees in fintech and healthtech", use these exact details in your response
- If documents mention a product name like "DataFlow Pro", use that name when discussing the product
- If documents mention target customers, incorporate those customer details into your advice

Retrieved ${stats.totalChunks} relevant document sections (${stats.freshChunks} up-to-date, ${stats.staleChunks} potentially outdated).`;

    const userContext = stats.totalChunks > 0 
      ? `I have access to relevant information from your documents to help answer this question.`
      : `I don't have relevant information from your documents for this query, but I can still provide general startup advice.`;

    const citations = Array.from(citationMap.values());

    return {
      systemPrompt,
      userContext,
      citations,
    };
  }
}

// Factory function to create RAGService with injected adapter
export function createRAGService(embeddingModel: EmbeddingModel): RAGService {
  return new RAGService(embeddingModel);
}

// Default singleton instance is created in container.ts to avoid circular dependencies