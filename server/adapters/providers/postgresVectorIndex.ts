// PostgreSQL Vector Index Implementation
// Database-specific implementation separated from interface

import { db } from "../../db";
import { documentChunks, documentEmbeddings, documents } from "@shared/schema";
import { eq, and, gte, inArray, sql, desc, placeholder } from "drizzle-orm";
import {
  VectorIndex,
  VectorSearchOptions,
  VectorSearchResult,
  VectorUpsertRequest,
  VectorIndexError
} from "../interfaces/vectorIndex";
import { logger } from "../../utils/logger";

export class PostgresVectorIndex implements VectorIndex {
  async search(userId: string, queryEmbedding: number[], options: VectorSearchOptions = {}): Promise<VectorSearchResult[]> {
    try {
      const {
        limit = 8,
        similarityThreshold = 0.7,
        includeFallback = true
      } = options;

      // Use parameterized query for better performance and safety
      const embeddingParam = JSON.stringify(queryEmbedding);
      
      let whereConditions = and(
        eq(documents.userId, userId),
        eq(documentEmbeddings.isFresh, true),
        gte(sql`1 - (${documentEmbeddings.embedding} <=> ${embeddingParam}::vector)`, similarityThreshold)
      );

      const results = await db
        .select({
          chunkId: documentChunks.id,
          chunkIndex: documentChunks.chunkIndex,
          content: documentChunks.content,
          similarity: sql<number>`1 - (${documentEmbeddings.embedding} <=> ${embeddingParam}::vector)`,
          documentId: documents.id,
          documentTitle: documents.title,
          documentType: documents.type,
          sourceId: documentChunks.sourceId,
          pageNumber: documentChunks.pageNumber,
          isFresh: documentEmbeddings.isFresh,
        })
        .from(documentChunks)
        .innerJoin(documentEmbeddings, eq(documentChunks.id, documentEmbeddings.chunkId))
        .innerJoin(documents, eq(documentChunks.documentId, documents.id))
        .where(whereConditions)
        .orderBy(desc(sql`1 - (${documentEmbeddings.embedding} <=> ${embeddingParam}::vector)`))
        .limit(limit);

      // Fallback with lower threshold if no results
      if (results.length === 0 && includeFallback) {
        logger.info('[VectorIndex] No results found, trying fallback search with lower threshold');
        
        const fallbackThreshold = Math.max(0.3, similarityThreshold - 0.2);
        const fallbackConditions = and(
          eq(documents.userId, userId),
          eq(documentEmbeddings.isFresh, true),
          gte(sql`1 - (${documentEmbeddings.embedding} <=> ${embeddingParam}::vector)`, fallbackThreshold)
        );

        const fallbackResults = await db
          .select({
            chunkId: documentChunks.id,
            chunkIndex: documentChunks.chunkIndex,
            content: documentChunks.content,
            similarity: sql<number>`1 - (${documentEmbeddings.embedding} <=> ${embeddingParam}::vector)`,
            documentId: documents.id,
            documentTitle: documents.title,
            documentType: documents.type,
            sourceId: documentChunks.sourceId,
            pageNumber: documentChunks.pageNumber,
            isFresh: documentEmbeddings.isFresh,
          })
          .from(documentChunks)
          .innerJoin(documentEmbeddings, eq(documentChunks.id, documentEmbeddings.chunkId))
          .innerJoin(documents, eq(documentChunks.documentId, documents.id))
          .where(fallbackConditions)
          .orderBy(desc(sql`1 - (${documentEmbeddings.embedding} <=> ${embeddingParam}::vector)`))
          .limit(Math.min(limit, 4));

        return fallbackResults;
      }

      return results;

    } catch (error: any) {
      logger.error('[VectorIndex] Search error:', error);
      throw new VectorIndexError('Vector search failed', 'SEARCH_ERROR');
    }
  }

  async upsert(requests: VectorUpsertRequest[]): Promise<void> {
    if (requests.length === 0) return;

    try {
      const chunkIds = requests.map(req => req.chunkId);
      
      // Mark existing embeddings as stale
      await db
        .update(documentEmbeddings)
        .set({ isFresh: false })
        .where(inArray(documentEmbeddings.chunkId, chunkIds));

      // Insert new fresh embeddings
      const insertData = requests.map(req => ({
        chunkId: req.chunkId,
        embedding: req.embedding,
        model: req.model,
        isFresh: true,
      }));

      await db.insert(documentEmbeddings).values(insertData);

      logger.info(`[VectorIndex] Upserted ${requests.length} embeddings`);

    } catch (error: any) {
      logger.error('[VectorIndex] Upsert error:', error);
      throw new VectorIndexError('Vector upsert failed', 'UPSERT_ERROR');
    }
  }

  async deleteByDocument(documentId: number): Promise<void> {
    try {
      const chunks = await db
        .select({ id: documentChunks.id })
        .from(documentChunks)
        .where(eq(documentChunks.documentId, documentId));

      if (chunks.length === 0) return;

      const chunkIds = chunks.map(chunk => chunk.id);

      await db
        .delete(documentEmbeddings)
        .where(inArray(documentEmbeddings.chunkId, chunkIds));

      logger.info(`[VectorIndex] Deleted embeddings for document ${documentId} (${chunks.length} chunks)`);

    } catch (error: any) {
      logger.error('[VectorIndex] Delete error:', error);
      throw new VectorIndexError('Vector deletion failed', 'DELETE_ERROR');
    }
  }

  async getEmbeddingStats(userId: string): Promise<{
    totalDocuments: number;
    embeddedDocuments: number;
    totalChunks: number;
    freshEmbeddings: number;
    staleEmbeddings: number;
  }> {
    try {
      const [stats] = await db
        .select({
          totalDocuments: sql<number>`COUNT(DISTINCT ${documents.id})`,
          embeddedDocuments: sql<number>`COUNT(DISTINCT CASE WHEN ${documentEmbeddings.id} IS NOT NULL THEN ${documents.id} END)`,
          totalChunks: sql<number>`COUNT(DISTINCT ${documentChunks.id})`,
          freshEmbeddings: sql<number>`COUNT(CASE WHEN ${documentEmbeddings.isFresh} = true THEN 1 END)`,
          staleEmbeddings: sql<number>`COUNT(CASE WHEN ${documentEmbeddings.isFresh} = false THEN 1 END)`,
        })
        .from(documents)
        .leftJoin(documentChunks, eq(documents.id, documentChunks.documentId))
        .leftJoin(documentEmbeddings, eq(documentChunks.id, documentEmbeddings.chunkId))
        .where(eq(documents.userId, userId));

      return {
        totalDocuments: stats.totalDocuments,
        embeddedDocuments: stats.embeddedDocuments,
        totalChunks: stats.totalChunks,
        freshEmbeddings: stats.freshEmbeddings,
        staleEmbeddings: stats.staleEmbeddings,
      };

    } catch (error: any) {
      logger.error('[VectorIndex] Stats error:', error);
      throw new VectorIndexError('Vector stats failed', 'STATS_ERROR');
    }
  }
}