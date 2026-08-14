/**
 * Cached Embedding Model for Eval Tests
 *
 * A caching proxy for embedding generation that:
 * - Returns cached embeddings for known queries (eliminates API calls)
 * - Falls back to real OpenAI API for cache misses (when allowFallback=true)
 * - Automatically saves all embeddings to queryEmbeddings.json after tests complete
 *
 * This is not a traditional mock - it's a smart cache that can generate real embeddings on demand.
 */

import { EmbeddingModel, EmbeddingRequest, EmbeddingResult } from '../../../adapters/interfaces/embeddingModel';
import { OpenAIEmbeddingModel } from '../../../adapters/providers/openaiEmbeddingModel';
import queryEmbeddingsData from '../fixtures/queryEmbeddings.json';
import * as fs from 'fs';
import * as path from 'path';

// Global embedding cache - automatically captures all queries and their embeddings during test runs
// Maps query string -> embedding vector (or null if not yet generated)
const capturedEmbeddings = new Map<string, number[] | null>();

export class CachedEmbeddingModel implements EmbeddingModel {
  private cache: Map<string, number[]>;
  private realModel: OpenAIEmbeddingModel;
  private allowFallback: boolean;
  private stats = {
    cacheHits: 0,
    cacheMisses: 0,
  };

  constructor(apiKey: string, options: { allowFallback?: boolean } = {}) {
    // Load cached embeddings
    this.cache = new Map(Object.entries(queryEmbeddingsData));

    // Create real model for fallback (when queries aren't in cache)
    this.realModel = new OpenAIEmbeddingModel(apiKey);

    this.allowFallback = options.allowFallback ?? false;

    console.log(`[CachedEmbeddingModel] Loaded ${this.cache.size} cached embeddings (fallback: ${this.allowFallback ? 'enabled' : 'disabled'})`);
  }

  async generateEmbeddings(requests: EmbeddingRequest[]): Promise<EmbeddingResult> {
    const results = [];

    for (const request of requests) {
      const cached = this.cache.get(request.content);

      if (cached) {
        this.stats.cacheHits++;
        console.log(`[CachedEmbeddingModel] Cache HIT: "${request.content.substring(0, 50)}${request.content.length > 50 ? '...' : ''}"`);

        // Store in global cache (will be saved at teardown)
        capturedEmbeddings.set(request.content, cached);

        results.push({
          chunkId: request.chunkId,
          embedding: cached,
          tokenCount: this.estimateTokenCount(request.content),
        });
      } else {
        this.stats.cacheMisses++;
        const queryPreview = `"${request.content.substring(0, 50)}${request.content.length > 50 ? '...' : ''}"`;

        if (!this.allowFallback) {
          // Fail fast if fallback is disabled
          throw new Error(
            `[CachedEmbeddingModel] Cache MISS: ${queryPreview}. ` +
            `This query is not in the embedding cache. ` +
            `Enable fallback to automatically generate embeddings.`
          );
        }

        console.warn(`[CachedEmbeddingModel] Cache MISS: ${queryPreview} - generating via API...`);

        // Fallback to real API
        const result = await this.realModel.generateEmbeddings([request]);
        if (result.results?.[0]) {
          const embedding = result.results[0].embedding;

          // Store in instance cache for this test run
          this.cache.set(request.content, embedding);

          // Store in global cache (will be saved at teardown)
          capturedEmbeddings.set(request.content, embedding);

          console.log(`[CachedEmbeddingModel] ✓ Generated embedding (${embedding.length} dimensions)`);

          results.push(result.results[0]);
        } else {
          // Handle API failure
          console.error(`[CachedEmbeddingModel] Fallback API call failed for: ${queryPreview}. Adding zero-vector placeholder.`);

          // Infer embedding size from cache or use OpenAI default (1536)
          let embeddingSize = 1536;
          if (this.cache.size > 0) {
            const firstEmbedding = this.cache.values().next().value;
            if (Array.isArray(firstEmbedding)) {
              embeddingSize = firstEmbedding.length;
            }
          }

          const zeroVector = Array(embeddingSize).fill(0);

          // Store zero vector in global cache as placeholder
          capturedEmbeddings.set(request.content, zeroVector);

          results.push({
            chunkId: request.chunkId,
            embedding: zeroVector,
            tokenCount: this.estimateTokenCount(request.content),
          });
        }
      }
    }

    return {
      results,
      totalTokens: results.reduce((sum, r) => sum + r.tokenCount, 0),
      requestCount: requests.length,
    };
  }

  estimateTokenCount(text: string): number {
    return this.realModel.estimateTokenCount(text);
  }

  getStats() {
    const total = this.stats.cacheHits + this.stats.cacheMisses;
    return {
      ...this.stats,
      hitRate: total === 0 ? 0 : this.stats.cacheHits / total,
    };
  }

  logStats() {
    const stats = this.getStats();
    console.log(`[CachedEmbeddingModel] Stats:`, {
      cacheHits: stats.cacheHits,
      cacheMisses: stats.cacheMisses,
      hitRate: `${(stats.hitRate * 100).toFixed(1)}%`,
    });
  }
}

/**
 * Save captured embeddings to file.
 * Called by Jest's globalTeardown after all tests complete.
 *
 * Updates queryEmbeddings.json with all embeddings (both cached and newly generated).
 */
export function saveCapturedQueries() {
  const outputPath = path.join(process.cwd(), 'server/__tests__/eval/fixtures/queryEmbeddings.json');

  // Load existing embeddings
  let existingEmbeddings: Record<string, number[] | null> = {};
  if (fs.existsSync(outputPath)) {
    try {
      const content = fs.readFileSync(outputPath, 'utf-8');
      const parsed = JSON.parse(content);
      if (typeof parsed === 'object' && parsed !== null) {
        existingEmbeddings = parsed;
      }
    } catch (error) {
      console.warn(`[CachedEmbeddingModel] Failed to read existing embeddings, starting fresh:`, error);
    }
  }

  // Merge captured embeddings with existing ones
  let newEmbeddingsCount = 0;
  let updatedEmbeddingsCount = 0;

  for (const [query, embedding] of capturedEmbeddings.entries()) {
    if (!(query in existingEmbeddings)) {
      // Brand new query
      existingEmbeddings[query] = embedding;
      newEmbeddingsCount++;
    } else if (existingEmbeddings[query] === null && embedding !== null) {
      // Previously had null, now has real embedding
      existingEmbeddings[query] = embedding;
      updatedEmbeddingsCount++;
    }
    // else: already exists with embedding, don't overwrite
  }

  // Sort keys for consistent output
  const sortedEmbeddings: Record<string, number[] | null> = {};
  Object.keys(existingEmbeddings)
    .sort()
    .forEach(key => {
      sortedEmbeddings[key] = existingEmbeddings[key];
    });

  fs.writeFileSync(outputPath, JSON.stringify(sortedEmbeddings, null, 2));

  const totalQueries = Object.keys(sortedEmbeddings).length;
  const queriesWithEmbeddings = Object.values(sortedEmbeddings).filter(v => v !== null).length;

  console.log(`\n✅ [CachedEmbeddingModel] Saved embeddings to cache`);
  console.log(`   New: ${newEmbeddingsCount}, Updated: ${updatedEmbeddingsCount}, Total: ${totalQueries}`);
  console.log(`   ${queriesWithEmbeddings}/${totalQueries} queries have embeddings`);
  console.log(`📝 Updated: ${outputPath}\n`);
}
