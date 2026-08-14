/**
 * Minimal Eval: Basic AI Loop Connectivity Test
 *
 * This eval verifies the most basic functionality:
 * - Can we successfully call the LLM?
 * - Does the message service orchestrate correctly?
 * - Are tokens tracked?
 *
 * This is the simplest possible eval to catch catastrophic failures
 * like API key issues, network problems, or service crashes.
 *
 * Expected Cost: ~$0.01 per run
 */

import { sendAiChatMessage } from '../../services/aiChatService';
import {
  createEvalDeps,
  ensureTestUser,
  createTestConversation,
  cleanupConversation,
} from './helpers/evalSetup';
import {
  assertAIResponded,
  assertTokensTracked,
  assertNoDocumentGenerated,
} from './helpers/assertionHelpers';

describe('Minimal Eval: Basic AI Loop', () => {
  let conversationId: number;
  let userId: string;

  beforeAll(async () => {
    // Setup test user and conversation
    userId = await ensureTestUser();
    const conversation = await createTestConversation(userId);
    conversationId = conversation.id;
  });

  afterAll(async () => {
    // Cleanup test data
    await cleanupConversation(conversationId);
  });

  it('should successfully call the LLM and get a response', async () => {
    const deps = createEvalDeps();

    const result = await sendAiChatMessage(
      {
        userId,
        conversationId,
        content: 'Hello, can you hear me?',
      },
      deps
    );

    // Assert basic success criteria
    assertAIResponded(result);
    assertTokensTracked(result);
    assertNoDocumentGenerated(result);

    // Additional sanity checks
    expect(result.userMessage).toBeDefined();
    expect(result.userMessage.content).toBe('Hello, can you hear me?');
    expect(result.userMessage.role).toBe('user');

    // Log token usage for monitoring
    console.log(`✓ Minimal eval passed. Tokens used: ${result.totalTokens}`);
  }, 30000); // 30 second timeout for API calls
});
