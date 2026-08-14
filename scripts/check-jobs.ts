#!/usr/bin/env tsx
import 'dotenv/config';
import { storage } from '../server/storage.js';

async function checkJobs() {
  const systemDocs = await storage.getSystemDocuments();
  console.log(`\nFound ${systemDocs.length} system documents:`);

  for (const doc of systemDocs) {
    console.log(`\nDocument ${doc.id}: ${doc.title}`);
    console.log(`  File: ${doc.filePath}`);

    const status = await storage.getDocumentEmbeddingStatus(doc.id);
    console.log(`  Embedding status: ${status?.status || 'none'}`);
    console.log(`  Chunks: ${status?.chunkCount || 0}, Embeddings: ${status?.embeddingCount || 0}`);

    const jobs = await storage.getJobsForDocument(doc.id);
    console.log(`  Jobs: ${jobs.length}`);
    for (const job of jobs) {
      console.log(`    Job ${job.id}: ${job.status} (locked by: ${job.lockedBy || 'none'})`);
      if (job.errorMessage) {
        console.log(`      Error: ${job.errorMessage}`);
      }
    }
  }

  process.exit(0);
}

checkJobs();
