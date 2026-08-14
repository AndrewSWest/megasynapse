// OpenAI Embedding Model Implementation
// SDK-specific implementation separated from interface

import OpenAI from "openai";
import { estimateTokenCount } from "../../utils/tokenizer";
import {
  EmbeddingModel,
  EmbeddingRequest,
  EmbeddingResult,
  EmbeddingBatch,
  EmbeddingModelError
} from "../interfaces/embeddingModel";
import { logger } from "../../utils/logger";

// OpenAI API constants for text-embedding-3-small
const OPENAI_CONSTANTS = {
  MAX_INPUTS_PER_REQUEST: parseInt(process.env.OPENAI_MAX_INPUTS_PER_REQUEST || '2048'),
  MAX_TOKENS_PER_INPUT: parseInt(process.env.OPENAI_MAX_TOKENS_PER_INPUT || '8192'),
  MAX_BATCH_TOKENS: parseInt(process.env.OPENAI_MAX_BATCH_TOKENS || '40000'),
  BATCH_SIZE_OPTIMAL: parseInt(process.env.OPENAI_BATCH_SIZE_OPTIMAL || '100'),
  RETRY_MAX_ATTEMPTS: parseInt(process.env.OPENAI_RETRY_MAX_ATTEMPTS || '5'),
  RETRY_BASE_DELAY: parseInt(process.env.OPENAI_RETRY_BASE_DELAY || '1000'),
  JITTER_MAX: parseFloat(process.env.OPENAI_JITTER_MAX || '0.2'),
};

interface RateLimitHeaders {
  requestsLimit: number;
  requestsRemaining: number;
  requestsReset: Date;
  tokensLimit: number;
  tokensRemaining: number;
  tokensReset: Date;
}

export class OpenAIEmbeddingModel implements EmbeddingModel {
  private client: OpenAI;
  private rateLimitHeaders: RateLimitHeaders | null = null;
  private lastHeaderUpdate = 0;

  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey });
  }

  async generateEmbeddings(requests: EmbeddingRequest[]): Promise<EmbeddingBatch> {
    if (requests.length === 0) {
      return { results: [], totalTokens: 0, requestCount: 0 };
    }

    const results: EmbeddingResult[] = [];
    let totalTokens = 0;
    let totalRequests = 0;

    const batches = this.createOptimalBatches(requests);
    
    logger.info(`[EmbeddingModel] Processing ${requests.length} chunks in ${batches.length} batches`);

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      
      try {
        await this.checkRateLimit(batch.tokenCount);

        const batchResult = await this.processBatch(batch);
        results.push(...batchResult.results);
        totalTokens += batchResult.totalTokens;
        totalRequests += 1;

        logger.info(`[EmbeddingModel] Processed batch ${i + 1}/${batches.length} (${batch.inputs.length} chunks, ${batchResult.totalTokens} tokens)`);

        if (i < batches.length - 1) {
          await this.rateLimitDelay();
        }

      } catch (error) {
        logger.error(`[EmbeddingModel] Failed to process batch ${i + 1}:`, error);
        throw error;
      }
    }

    return { results, totalTokens, requestCount: totalRequests };
  }

  estimateTokenCount(text: string): number {
    return estimateTokenCount(text, { model: 'embedding' });
  }

  private createOptimalBatches(requests: EmbeddingRequest[]): Array<{ inputs: EmbeddingRequest[]; tokenCount: number }> {
    const batches: Array<{ inputs: EmbeddingRequest[]; tokenCount: number }> = [];
    let currentBatch: EmbeddingRequest[] = [];
    let currentTokenCount = 0;

    for (const request of requests) {
      const tokenCount = this.estimateTokenCount(request.content);

      if (tokenCount > OPENAI_CONSTANTS.MAX_TOKENS_PER_INPUT) {
        logger.info(`[EmbeddingModel] Auto re-chunking oversized input (${tokenCount} tokens > ${OPENAI_CONSTANTS.MAX_TOKENS_PER_INPUT} limit)`);
        const rechunkedRequests = this.rechunkOversizedInput(request);
        const rechunkedBatches = this.createOptimalBatches(rechunkedRequests);
        batches.push(...rechunkedBatches);
        continue;
      }

      const wouldExceedInputs = currentBatch.length >= OPENAI_CONSTANTS.MAX_INPUTS_PER_REQUEST;
      const wouldExceedTokens = currentTokenCount + tokenCount > OPENAI_CONSTANTS.MAX_BATCH_TOKENS;
      const wouldExceedOptimalSize = currentBatch.length >= OPENAI_CONSTANTS.BATCH_SIZE_OPTIMAL;

      if (currentBatch.length > 0 && (wouldExceedInputs || wouldExceedTokens || wouldExceedOptimalSize)) {
        batches.push({ inputs: [...currentBatch], tokenCount: currentTokenCount });
        currentBatch = [];
        currentTokenCount = 0;
      }

      currentBatch.push(request);
      currentTokenCount += tokenCount;
    }

    if (currentBatch.length > 0) {
      batches.push({ inputs: currentBatch, tokenCount: currentTokenCount });
    }

    return batches;
  }

  private rechunkOversizedInput(request: EmbeddingRequest): EmbeddingRequest[] {
    const maxChars = Math.floor(OPENAI_CONSTANTS.MAX_TOKENS_PER_INPUT * 3.5);
    const content = request.content;
    const chunks: EmbeddingRequest[] = [];

    for (let i = 0; i < content.length; i += maxChars) {
      const chunkContent = content.slice(i, i + maxChars);
      chunks.push({
        content: chunkContent,
        chunkId: request.chunkId,
        chunkIndex: request.chunkIndex,
      });
    }

    return chunks;
  }

  private async processBatch(batch: { inputs: EmbeddingRequest[]; tokenCount: number }): Promise<{ results: EmbeddingResult[]; totalTokens: number }> {
    let attempt = 0;
    let delay = OPENAI_CONSTANTS.RETRY_BASE_DELAY;

    while (attempt < OPENAI_CONSTANTS.RETRY_MAX_ATTEMPTS) {
      try {
        const { data: response, response: rawResponse } = await this.client.embeddings.create({
          model: "text-embedding-3-small",
          input: batch.inputs.map(req => req.content),
          encoding_format: "float",
        }).withResponse();

        this.updateRateLimitHeaders(rawResponse);

        const results: EmbeddingResult[] = response.data.map((embedding, index) => ({
          chunkId: batch.inputs[index].chunkId,
          chunkIndex: batch.inputs[index].chunkIndex,
          embedding: embedding.embedding,
          tokenCount: this.estimateTokenCount(batch.inputs[index].content),
        }));

        return {
          results,
          totalTokens: response.usage?.total_tokens || batch.tokenCount,
        };

      } catch (error: any) {
        attempt++;
        
        const isRetryableError = this.isRetryableError(error);
        
        if (isRetryableError && attempt < OPENAI_CONSTANTS.RETRY_MAX_ATTEMPTS) {
          let retryDelay = delay;
          
          if (error.status === 429) {
            // Normalize retry-after header access
            const retryAfter = this.extractRetryAfter(error);
            retryDelay = retryAfter ? parseInt(retryAfter) * 1000 : delay;
            logger.warn(`[EmbeddingModel] Rate limit hit, retrying after ${retryDelay}ms (attempt ${attempt}/${OPENAI_CONSTANTS.RETRY_MAX_ATTEMPTS})`);
          } else if (error.status >= 500 && error.status < 600) {
            logger.warn(`[EmbeddingModel] Server error ${error.status}, retrying after ${retryDelay}ms (attempt ${attempt}/${OPENAI_CONSTANTS.RETRY_MAX_ATTEMPTS})`);
          } else {
            logger.warn(`[EmbeddingModel] Network error, retrying after ${retryDelay}ms (attempt ${attempt}/${OPENAI_CONSTANTS.RETRY_MAX_ATTEMPTS})`);
          }

          const jitter = Math.random() * OPENAI_CONSTANTS.JITTER_MAX * retryDelay;
          await new Promise(resolve => setTimeout(resolve, retryDelay + jitter));
          
          delay *= 2;
        } else {
          logger.error(`[EmbeddingModel] Final attempt failed:`, error);
          
          if (error.status === 401) {
            throw new EmbeddingModelError("Invalid API key", "AUTH_ERROR");
          } else if (error.status === 429) {
            throw new EmbeddingModelError("Rate limit exceeded", "RATE_LIMIT");
          } else if (error.status >= 500) {
            throw new EmbeddingModelError("Service unavailable", "SERVICE_ERROR");
          }
          
          throw new EmbeddingModelError("Embedding generation failed", "UNKNOWN_ERROR");
        }
      }
    }

    throw new EmbeddingModelError("Max retry attempts exceeded", "MAX_RETRIES");
  }

  private extractRetryAfter(error: any): string | null {
    try {
      // Try multiple patterns for accessing retry-after header
      if (error.response?.headers?.get) {
        return error.response.headers.get('retry-after');
      }
      if (error.headers?.get) {
        return error.headers.get('retry-after');
      }
      if (error.response?.headers?.['retry-after']) {
        return error.response.headers['retry-after'];
      }
      if (error.headers?.['retry-after']) {
        return error.headers['retry-after'];
      }
    } catch (e) {
      logger.warn('[EmbeddingModel] Failed to extract retry-after header:', e);
    }
    return null;
  }

  private updateRateLimitHeaders(response: any): void {
    try {
      const headers = response.headers;
      if (!headers?.get) return;

      const requestsLimit = headers.get('x-ratelimit-limit-requests');
      const requestsRemaining = headers.get('x-ratelimit-remaining-requests');
      const requestsReset = headers.get('x-ratelimit-reset-requests');
      const tokensLimit = headers.get('x-ratelimit-limit-tokens');
      const tokensRemaining = headers.get('x-ratelimit-remaining-tokens');
      const tokensReset = headers.get('x-ratelimit-reset-tokens');

      if (requestsLimit && tokensLimit) {
        this.rateLimitHeaders = {
          requestsLimit: parseInt(requestsLimit),
          requestsRemaining: parseInt(requestsRemaining || '0'),
          requestsReset: new Date(requestsReset || Date.now()),
          tokensLimit: parseInt(tokensLimit),
          tokensRemaining: parseInt(tokensRemaining || '0'),
          tokensReset: new Date(tokensReset || Date.now()),
        };
        this.lastHeaderUpdate = Date.now();
      }
    } catch (error) {
      logger.warn('[EmbeddingModel] Failed to parse rate limit headers:', error);
    }
  }

  private async checkRateLimit(estimatedTokens: number): Promise<void> {
    if (!this.rateLimitHeaders) return;

    const now = Date.now();
    const isStale = (now - this.lastHeaderUpdate) > 60000;

    if (isStale) {
      this.rateLimitHeaders = null;
      return;
    }

    if (this.rateLimitHeaders.tokensRemaining < estimatedTokens) {
      const waitTime = this.rateLimitHeaders.tokensReset.getTime() - now;
      if (waitTime > 0 && waitTime < 300000) {
        logger.info(`[EmbeddingModel] Waiting ${waitTime}ms for token limit reset`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
    }

    if (this.rateLimitHeaders.requestsRemaining < 1) {
      const waitTime = this.rateLimitHeaders.requestsReset.getTime() - now;
      if (waitTime > 0 && waitTime < 300000) {
        logger.info(`[EmbeddingModel] Waiting ${waitTime}ms for request limit reset`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
    }
  }

  private async rateLimitDelay(): Promise<void> {
    if (!this.rateLimitHeaders) {
      await new Promise(resolve => setTimeout(resolve, 100));
      return;
    }

    const requestCapacityRatio = this.rateLimitHeaders.requestsRemaining / this.rateLimitHeaders.requestsLimit;
    const tokenCapacityRatio = this.rateLimitHeaders.tokensRemaining / this.rateLimitHeaders.tokensLimit;
    const minCapacity = Math.min(requestCapacityRatio, tokenCapacityRatio);

    let delay = 50;
    if (minCapacity < 0.1) delay = 2000;
    else if (minCapacity < 0.25) delay = 1000;
    else if (minCapacity < 0.5) delay = 500;
    else if (minCapacity < 0.75) delay = 200;

    await new Promise(resolve => setTimeout(resolve, delay));
  }

  private isRetryableError(error: any): boolean {
    return (
      error.status === 429 ||
      error.status === 500 ||
      error.status === 502 ||
      error.status === 503 ||
      error.status === 504 ||
      error.code === 'ECONNRESET' ||
      error.code === 'ETIMEDOUT' ||
      error.code === 'ENOTFOUND' ||
      error.message?.includes('network') ||
      error.message?.includes('timeout')
    );
  }
}