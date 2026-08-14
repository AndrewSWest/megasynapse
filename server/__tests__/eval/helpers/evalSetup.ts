import { OpenAIChatModel } from '../../../adapters/providers/openaiChatModel';
import { OpenAIEmbeddingModel } from '../../../adapters/providers/openaiEmbeddingModel';
import { CachedEmbeddingModel } from './CachedEmbeddingModel';
import { storage } from '../../../storage';
import type { EmbeddingModel } from '../../../adapters/interfaces/embeddingModel';

/**
 * Safe logging helper that only logs during tests, not after Jest considers tests done.
 * This prevents "logging after tests are done" errors.
 */
export function safeLog(...args: any[]): void {
  try {
    // Only log if we're still in a test context
    // Jest sets this flag, and it becomes undefined after tests complete
    if (typeof process !== 'undefined' && process.env.JEST_WORKER_ID !== undefined) {
      console.log(...args);
    }
  } catch {
    // Silently ignore if logging fails (e.g., after tests are done)
  }
}

export function safeWarn(...args: any[]): void {
  try {
    if (typeof process !== 'undefined' && process.env.JEST_WORKER_ID !== undefined) {
      console.warn(...args);
    }
  } catch {
    // Silently ignore if logging fails
  }
}

export interface EvalDeps {
  chatModel: OpenAIChatModel;
  embeddingModel: EmbeddingModel;
  storage: typeof storage;
}

/**
 * Creates adapter instances for eval tests.
 * Uses CachedEmbeddingModel to avoid API calls for cached embeddings.
 * Requires OPENAI_API_KEY and DATABASE_URL environment variables.
 *
 * @throws Error if required environment variables are missing
 */
export function createEvalDeps(): EvalDeps {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY required for evals');
  }
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL required for evals');
  }

  // Use CachedEmbeddingModel with fallback enabled
  // Cache hits use pre-computed embeddings, cache misses fall through to real API
  const embeddingModel = new CachedEmbeddingModel(process.env.OPENAI_API_KEY, { allowFallback: true });

  return {
    chatModel: new OpenAIChatModel(process.env.OPENAI_API_KEY),
    embeddingModel,
    storage: storage,
  };
}

/**
 * Creates a test user for eval tests if it doesn't exist.
 * Uses the local dev user ID for consistency.
 *
 * @returns The test user ID
 */
export async function ensureTestUser(): Promise<string> {
  const testUserId = 'local-dev-user';
  const testUserEmail = 'dev@localhost';

  try {
    const existingUser = await storage.getUser(testUserId);
    if (!existingUser) {
      await storage.upsertUser({
        id: testUserId,
        email: testUserEmail,
        firstName: 'Local',
        lastName: 'Developer',
        profileImageUrl: null,
      });
    }
    return testUserId;
  } catch (error) {
    console.error('Failed to ensure test user:', error);
    throw error;
  }
}

/**
 * Creates a test conversation for eval tests.
 *
 * @param userId - The user ID to create the conversation for
 * @param title - Optional conversation title
 * @returns The created conversation
 */
export async function createTestConversation(userId: string, title?: string) {
  return await storage.createConversation({
    userId,
    title: title || 'Eval Test Conversation',
  });
}

/**
 * Cleans up a test conversation and all associated messages.
 * Safe to call even if conversation doesn't exist.
 *
 * @param conversationId - The conversation ID to delete
 */
export async function cleanupConversation(conversationId: number): Promise<void> {
  try {
    await storage.deleteConversation(conversationId);
  } catch (error) {
    safeWarn('Failed to cleanup test conversation:', error);
  }
}

/**
 * Cleans up multiple test conversations.
 *
 * @param conversationIds - Array of conversation IDs to delete
 */
export async function cleanupConversations(conversationIds: number[]): Promise<void> {
  await Promise.all(conversationIds.map(id => cleanupConversation(id)));
}
