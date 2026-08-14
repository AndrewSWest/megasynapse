#!/usr/bin/env tsx
/**
 * Seed script for core documents
 * Processes markdown files in core-documents/ and creates system documents with embeddings
 * Used in CI to populate the test database before running tests
 */

import 'dotenv/config';
import { CoreDocumentService } from '../server/services/coreDocumentService.js';
import { createEmbeddingJobService } from '../server/services/embeddingJobService.js';
import { EmbeddingModel } from '../server/adapters/interfaces/embeddingModel.js';
import { CachedEmbeddingModel } from '../server/__tests__/eval/helpers/CachedEmbeddingModel.js';
import { logger } from '../server/utils/logger.js';
import { storage } from '../server/storage.js';

/**
 * Check if all core document embedding jobs are complete
 */
async function getCoreDocumentStats(): Promise<{ allJobsComplete: boolean; pendingCount: number }> {
  const systemDocuments = await storage.getSystemDocuments();

  if (systemDocuments.length === 0) {
    return { allJobsComplete: true, pendingCount: 0 };
  }

  let allComplete = true;
  let pendingCount = 0;

  for (const doc of systemDocuments) {
    const status = await storage.getDocumentEmbeddingStatus(doc.id);

    if (!status || status.status !== 'up_to_date') {
      allComplete = false;
      pendingCount++;
    }
  }

  return { allJobsComplete: allComplete, pendingCount };
}

async function seedCoreDocuments() {
  try {
    console.log('[SeedCoreDocuments] Starting core documents seeding...');

    // Determine which embedding model to use
    const apiKey = process.env.OPENAI_API_KEY || 'sk-test-mock-key';
    const isRealKey = apiKey.startsWith('sk-') && !apiKey.includes('mock') && !apiKey.includes('test');
    const useRealEmbeddings = isRealKey && process.env.USE_REAL_EMBEDDINGS === 'true';

    let embeddingModel: EmbeddingModel;
    if (useRealEmbeddings) {
      // Local development: Use CachedEmbeddingModel with fallback to populate cache
      console.log('[SeedCoreDocuments] Using CachedEmbeddingModel (fallback: enabled - will populate cache)');
      embeddingModel = new CachedEmbeddingModel(apiKey, { allowFallback: true });
    } else {
      // CI: Use MinimalEmbeddingModel (zero-cost, generates minimal embeddings)
      const { MinimalEmbeddingModel } = await import('../server/__tests__/fixtures/minimalEmbeddingModel');
      console.log('[SeedCoreDocuments] Using MinimalEmbeddingModel (zero-cost minimal embeddings)');
      embeddingModel = new MinimalEmbeddingModel();
    }

    // Create embedding job service
    const embeddingJobService = createEmbeddingJobService(embeddingModel);

    // Initialize core document service
    const coreDocumentService = new CoreDocumentService(embeddingJobService);
    await coreDocumentService.initialize();

    console.log('[SeedCoreDocuments] Core documents initialized');

    // Process pending embedding jobs manually
    // The worker needs to run to process jobs, so we'll start it and wait
    console.log('[SeedCoreDocuments] Processing embedding jobs...');
    embeddingJobService.startWorker(1000); // Check every second

    // Wait for all jobs to complete (check every 2 seconds, timeout after 5 minutes)
    const maxWaitTime = 5 * 60 * 1000; // 5 minutes
    const checkInterval = 2000; // 2 seconds
    const startTime = Date.now();

    while (Date.now() - startTime < maxWaitTime) {
      // Check if there are any pending or processing jobs
      const stats = await getCoreDocumentStats();
      if (stats.allJobsComplete) {
        console.log('[SeedCoreDocuments] All embedding jobs completed');
        break;
      }

      console.log(`[SeedCoreDocuments] Waiting for jobs to complete... (${stats.pendingCount} pending)`);
      await new Promise(resolve => setTimeout(resolve, checkInterval));
    }

    // Stop the worker
    embeddingJobService.stopWorker();

    // Save captured embeddings to cache file (if using CachedEmbeddingModel with fallback)
    if (useRealEmbeddings) {
      const { saveCapturedQueries } = await import('../server/__tests__/eval/helpers/CachedEmbeddingModel.js');
      saveCapturedQueries();
    }

    console.log('[SeedCoreDocuments] Seeding completed successfully');
    process.exit(0);
  } catch (error) {
    logger.error('[SeedCoreDocuments] Error during seeding:', error);
    process.exit(1);
  }
}

seedCoreDocuments();
