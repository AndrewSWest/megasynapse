/**
 * Jest Global Teardown
 *
 * Runs once after all test suites have completed.
 * Saves all captured embeddings to queryEmbeddings.json.
 */

import { saveCapturedQueries } from './helpers/CachedEmbeddingModel';

export default async function globalTeardown() {
  // Save captured embeddings to file
  saveCapturedQueries();
}
