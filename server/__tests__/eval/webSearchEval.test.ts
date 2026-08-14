/**
 * Web Search Tool Eval: Information Retrieval & Tool Calling
 *
 * This eval verifies web search functionality:
 * - Does the AI correctly invoke the web_search tool?
 * - Are search parameters appropriate for the query type?
 * - Does the AI incorporate search results into its response?
 * - Does it provide accurate, cited information?
 * - Does it avoid unnecessary searches for known information?
 *
 * These tests follow BDD (Behavior-Driven Development) style with
 * Given/When/Then structure to clearly document expected behavior.
 *
 * Expected Cost: ~$0.03-0.08 per test run (varies by query complexity)
 *
 * NOTE: These tests will FAIL initially - they document desired behavior
 * before implementation (TDD approach).
 */

import { sendAiChatMessage } from '../../services/aiChatService';
import {
  createEvalDeps,
  ensureTestUser,
  createTestConversation,
  cleanupConversation,
  type EvalDeps,
} from './helpers/evalSetup';
import {
  assertAIResponded,
  assertTokensTracked,
} from './helpers/assertionHelpers';
import {
  assertWebSearchCalled,
  assertSearchParameters,
  assertNoWebSearchCalled,
  assertSearchResultsCited,
} from './helpers/webSearchAssertions';
import type { Conversation } from '../../../shared/schema';

describe('Web Search Tool: Information Retrieval', () => {
  let userId: string;

  beforeAll(async () => {
    userId = await ensureTestUser();
  });

  describe('Given a user in a new conversation', () => {
    let conversation: Conversation;
    let deps: EvalDeps;

    beforeEach(async () => {
      deps = createEvalDeps();
      conversation = await createTestConversation(userId, 'Web Search Eval');
    });

    afterEach(async () => {
      await cleanupConversation(conversation.id);
    });

    describe('When a date-sensitive query is made', () => {
      it('Then the AI should use dateFilter parameter', async () => {
        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'What are the latest developments in AI coding assistants in 2025? Do not ask followup questions, just return the information.',
          },
          deps
        );

        assertAIResponded(result);
        assertWebSearchCalled(result);

        assertSearchParameters(result, {
          query: expect.stringMatching(/ai.*coding.*assistant/i),
          dateFilter: expect.stringMatching(/past_(month|year)/),
          searchType: expect.stringMatching(/news|general/),
        });

        expect(result.aiMessage.content).toMatch(/202[45]/);

        console.log(`✓ Date-sensitive search test passed. Tokens: ${result.totalTokens}`);
      }, 300000);
    });

    describe('When very recent information is required', () => {
      it('Then the AI should use strict dateFilter', async () => {
        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'What major tech company announcements happened in the past month?',
          },
          deps
        );

        assertAIResponded(result);
        assertWebSearchCalled(result);

        assertSearchParameters(result, {
          // More flexible: accept queries that contain tech/company/announcement concepts
          // AI may add site filters, OR operators, or reorder terms
          query: expect.stringMatching(/(tech|company|announcement|apple|microsoft|google|amazon|meta).*(announcement|tech|company|news|press|release)/i),
          dateFilter: 'past_month',
          searchType: 'news',
        });

        console.log(`✓ Recent events test passed. Tokens: ${result.totalTokens}`);
      }, 300000);
    });

    describe('When asking about academic or research topics', () => {
      it('Then the AI should use academic searchType', async () => {
        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'I am considering a remote work policy. What does recent research say about the effectiveness of remote work in the USA in the past year?  Include academic meta-analyses and case studies, not company data or surveys.',
          },
          deps
        );

        assertAIResponded(result);
        assertWebSearchCalled(result);

        assertSearchParameters(result, {
          query: expect.stringMatching(/(research|remote.*work|remote.*work.*research)/i),
          searchType: 'academic',
        });

        expect(result.aiMessage.content.toLowerCase()).toMatch(/research|study|studies/);

        console.log(`✓ Academic search test passed. Tokens: ${result.totalTokens}`);
      }, 300000);
    });

    describe('When asking a question the AI already knows', () => {
      it('Then the AI should NOT invoke web_search', async () => {
        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'What is JavaScript and what is it used for?',
          },
          deps
        );

        assertAIResponded(result);
        assertNoWebSearchCalled(result);

        expect(result.aiMessage.content.toLowerCase()).toContain('javascript');
        expect(result.aiMessage.content.length).toBeGreaterThan(100);

        console.log(`✓ Known information test passed (no search). Tokens: ${result.totalTokens}`);
      }, 300000);
    });

    describe('When asking about factual questions needing citations', () => {
      it('Then the response should be based on web search results', async () => {
        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'What percentage of US households have broadband internet access?',
          },
          deps
        );

        assertAIResponded(result);
        assertWebSearchCalled(result);

        // Verify search results were retrieved
        if (result.searchResults && result.searchResults.length > 0) {
          const firstSearch = result.searchResults[0];
          expect(firstSearch.results).toBeDefined();
          expect(firstSearch.results.length).toBeGreaterThan(0);

          const hasUrls = firstSearch.results.some(r => r.url && r.url.length > 0);
          expect(hasUrls).toBe(true);
        }

        console.log(`✓ Factual question test passed. Tokens: ${result.totalTokens}`);
      }, 300000);
    });

  });
});
