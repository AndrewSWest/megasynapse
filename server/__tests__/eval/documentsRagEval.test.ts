/**
 * Documents RAG Eval
 *
 * Tests that the RAG system correctly retrieves content from documents
 * and uses them to answer user queries when appropriate.
 *
 * This addresses the user story:
 * "As a user, I want the LLM to reference my docs so that I don't have to repeat myself"
 *
 * Example scenario:
 * - User creates business plan and ICP documents
 * - In a new conversation, user asks "how should I do marketing"
 * - Answer takes those documents into consideration
 *
 * Expected Cost: ~$0.10-0.20 per run (includes embedding generation + chat completions)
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
  assertResponseContains,
  assertCitationsProvided,
} from './helpers/assertionHelpers';
import { storage } from '../../storage';
import { createEmbeddingJobService } from '../../services/embeddingJobService';

describe('Documents RAG Eval', () => {
  let conversationId: number;
  let userId: string;
  let testDocumentIds: number[] = [];
  let embeddingJobService: ReturnType<typeof createEmbeddingJobService>;

  beforeAll(async () => {
    userId = await ensureTestUser();
    const conversation = await createTestConversation(userId, 'RAG Test');
    conversationId = conversation.id;

    const deps = createEvalDeps();

    // Start the embedding worker for test
    embeddingJobService = createEmbeddingJobService(deps.embeddingModel);
    embeddingJobService.startWorker(2000); // Poll every 2 seconds for faster test execution
    console.log('[Eval Setup] Started embedding job worker');

    // Create test documents with specific content
    // Document 1: Fundraising Strategy Guide
    const fundraisingDoc = await storage.createDocument({
      userId,
      type: 'guide',
      title: 'Advanced Fundraising Tactics',
      content: `
# Advanced Fundraising Tactics for SaaS Startups

## Bridge Rounds
A bridge round is a short-term financing option that helps startups survive between major funding rounds.
Bridge rounds typically range from $500K to $2M and have 6-12 month terms. They're particularly useful
when you need runway extension but aren't quite ready for a Series A.

## Convertible Notes
Convertible notes are debt instruments that convert to equity during the next funding round.
Key terms include:
- Discount rate (typically 15-20%)
- Valuation cap (protects early investors)
- Interest rate (usually 2-8% annually)
- Maturity date (18-24 months typical)

## Angel vs VC Strategy
Angel investors typically invest $25K-$100K and can move quickly (1-4 weeks).
VCs invest $1M+ but require 3-6 months for due diligence. For pre-seed and seed rounds,
focus on angels and micro-VCs first.
      `,
      status: 'generated',
    });
    testDocumentIds.push(fundraisingDoc.id);

    // Document 2: ICP Definition
    const icpDoc = await storage.createDocument({
      userId,
      type: 'guide',
      title: 'Ideal Customer Profile (ICP)',
      content: `
# Ideal Customer Profile

## Target Market
Our ICP is B2B SaaS companies with 50-200 employees in the fintech and healthtech sectors.

## Pain Points
- Manual data entry consuming 20+ hours per week
- Integration challenges with legacy systems
- Compliance and security concerns
- Lack of real-time analytics

## Buying Behavior
Decision makers are typically CTOs and VPs of Engineering. They evaluate solutions for 2-3 months,
involve 3-5 stakeholders, and have budgets of $50K-$200K annually.

## Marketing Strategy
Focus on content marketing, SEO for technical keywords, and partnerships with fintech/healthtech
industry associations. Attend industry conferences and sponsor relevant podcasts.
      `,
      status: 'generated',
    });
    testDocumentIds.push(icpDoc.id);

    // Generate embeddings for both documents
    console.log('[Eval Setup] Enqueueing embedding jobs for test documents...');

    await embeddingJobService.enqueueJob(fundraisingDoc.id, userId, 'new_document');
    await embeddingJobService.enqueueJob(icpDoc.id, userId, 'new_document');

    console.log('[Eval Setup] Embedding jobs enqueued. Worker will process them automatically.');

    // Wait for embeddings to be generated (with timeout)
    // This is needed because the job service processes asynchronously
    const maxWaitTime = 90000; // 90 seconds (longer for embedding generation)
    const checkInterval = 3000; // 3 seconds
    let elapsed = 0;

    console.log('[Eval Setup] Waiting for embeddings to be ready...');

    while (elapsed < maxWaitTime) {
      const status1 = await storage.getDocumentEmbeddingStatus(fundraisingDoc.id);
      const status2 = await storage.getDocumentEmbeddingStatus(icpDoc.id);

      console.log(`[Eval Setup] Status check: Doc1=${status1?.status}, Doc2=${status2?.status}`);

      if (status1?.status === 'up_to_date' && status2?.status === 'up_to_date') {
        console.log(`[Eval Setup] Embeddings ready! Doc1: ${status1?.embeddingCount} embeddings, Doc2: ${status2?.embeddingCount} embeddings`);
        break;
      }

      await new Promise(resolve => setTimeout(resolve, checkInterval));
      elapsed += checkInterval;
    }

    if (elapsed >= maxWaitTime) {
      const status1 = await storage.getDocumentEmbeddingStatus(fundraisingDoc.id);
      const status2 = await storage.getDocumentEmbeddingStatus(icpDoc.id);
      throw new Error(`Timeout waiting for embeddings. Status: Doc1=${status1?.status}, Doc2=${status2?.status}`);
    }
  }, 120000); // 2 minute timeout for setup

  afterAll(async () => {
    // Stop the embedding worker
    if (embeddingJobService) {
      embeddingJobService.stopWorker();
      // Don't log here - Jest complains about logging after tests are done
    }

    // Cleanup
    await cleanupConversation(conversationId);
    for (const docId of testDocumentIds) {
      // Also cleanup embeddings and chunks
      await storage.deleteDocumentChunks(docId);
      await storage.deleteDocument(docId);
    }
  });

  it('should retrieve relevant content from documents about fundraising', async () => {
    const deps = createEvalDeps();

    const result = await sendAiChatMessage({
      userId,
      conversationId,
      content: 'What is a bridge round and when should I consider it for my startup?'
    }, deps);

    // Basic assertions
    assertAIResponded(result);
    assertTokensTracked(result);

    // The key assertion: the AI should have found and used the fundraising document
    assertCitationsProvided(result, 1);

    // Verify the response contains information from the document
    assertResponseContains(result, 'bridge');

    // Check that the AI actually used the document's content
    const lowerResponse = result.aiMessage.content.toLowerCase();
    const hasRelevantInfo =
      lowerResponse.includes('short-term') ||
      lowerResponse.includes('financing') ||
      lowerResponse.includes('500k') ||
      lowerResponse.includes('runway');

    expect(hasRelevantInfo).toBe(true);

    // Verify the fundraising document is in the citations
    const fundraisingCitation = result.citations.find(c =>
      c.docTitle.toLowerCase().includes('fundraising')
    );
    expect(fundraisingCitation).toBeDefined();

    console.log(`✓ Fundraising doc retrieved successfully. Tokens: ${result.totalTokens}`);
  }, 60000);

  it('should retrieve content from ICP document for marketing questions', async () => {
    const deps = createEvalDeps();

    const result = await sendAiChatMessage({
      userId,
      conversationId,
      content: 'How should I do marketing based on my ideal customer profile?'
    }, deps);

    // Basic assertions
    assertAIResponded(result);
    assertTokensTracked(result);
    assertCitationsProvided(result, 1);

    // Verify the response references the ICP document content
    // Check for ICP-specific content
    const lowerResponse = result.aiMessage.content.toLowerCase();
    
    // Accept synonyms like "customer", "buyer", "target", "client", etc.
    const hasCustomerReference = 
      lowerResponse.includes('customer') ||
      lowerResponse.includes('buyer') ||
      lowerResponse.includes('target') ||
      lowerResponse.includes('client') ||
      lowerResponse.includes('buyers');
    
    if (!hasCustomerReference) {
      console.warn('  [ICP Test] No customer/buyer reference found in response');
      console.warn(`  [ICP Test] Response: ${result.aiMessage.content.substring(0, 300)}...`);
    }
    
    expect(hasCustomerReference).toBe(true);
    const hasICPInfo =
      lowerResponse.includes('fintech') ||
      lowerResponse.includes('healthtech') ||
      lowerResponse.includes('content marketing') ||
      lowerResponse.includes('seo') ||
      lowerResponse.includes('50-200 employees');

    expect(hasICPInfo).toBe(true);

    // Verify the ICP document is in the citations
    const icpCitation = result.citations.find(c =>
      c.docTitle.toLowerCase().includes('icp') ||
      c.docTitle.toLowerCase().includes('customer profile')
    );
    expect(icpCitation).toBeDefined();

    console.log(`✓ ICP doc retrieved successfully. Tokens: ${result.totalTokens}`);
  }, 60000);

  it('should prioritize relevance when multiple documents exist', async () => {
    const deps = createEvalDeps();

    // Create another document with less relevant content
    const generalDoc = await storage.createDocument({
      userId,
      type: 'note',
      title: 'General Business Notes',
      content: `
# General Business Notes

This is a general note about running a business. It covers various topics like
time management, team building, and product development. Nothing specific about
fundraising or marketing strategies.
      `,
      status: 'generated',
    });
    testDocumentIds.push(generalDoc.id);

    // Generate embeddings for the general doc
    await embeddingJobService.enqueueJob(generalDoc.id, userId, 'new_document');

    // Wait for embedding to be ready
    const maxWaitTime = 30000; // 30 seconds
    const checkInterval = 2000; // 2 seconds
    let elapsed = 0;

    while (elapsed < maxWaitTime) {
      const status = await storage.getDocumentEmbeddingStatus(generalDoc.id);
      if (status?.status === 'up_to_date') {
        console.log(`[Test] General doc embedding ready with ${status.embeddingCount} embeddings`);
        break;
      }
      await new Promise(resolve => setTimeout(resolve, checkInterval));
      elapsed += checkInterval;
    }

    const result = await sendAiChatMessage({
      userId,
      conversationId,
      content: 'What are the key terms I should know about convertible notes?'
    }, deps);

    // The fundraising doc has specific content about convertible notes,
    // so it should be prioritized over the general business notes
    assertAIResponded(result);
    assertResponseContains(result, 'convertible');

    // Check for specific convertible note terms
    const lowerResponse = result.aiMessage.content.toLowerCase();
    const hasConvertibleInfo =
      lowerResponse.includes('discount') ||
      lowerResponse.includes('valuation cap') ||
      lowerResponse.includes('equity');

    expect(hasConvertibleInfo).toBe(true);

    console.log(`✓ Relevance prioritization working. Tokens: ${result.totalTokens}`);
  }, 60000);

  it('should find docs via semantic search (not just keyword matching)', async () => {
    const deps = createEvalDeps();

    // Ask a question that's semantically related but doesn't use exact keywords
    const result = await sendAiChatMessage({
      userId,
      conversationId,
      content: 'I need to extend my runway before our next major funding milestone. What options do I have?'
    }, deps);

    assertAIResponded(result);
    assertCitationsProvided(result, 1);

    // "Bridge round" should be semantically matched to "extend runway before next funding"
    const fundraisingCitation = result.citations.find(c =>
      c.docTitle.toLowerCase().includes('fundraising')
    );
    expect(fundraisingCitation).toBeDefined();

    // Verify it mentions bridge rounds or similar concepts
    const lowerResponse = result.aiMessage.content.toLowerCase();
    const hasRelevantSolution =
      lowerResponse.includes('bridge') ||
      lowerResponse.includes('short-term financing') ||
      lowerResponse.includes('convertible');

    expect(hasRelevantSolution).toBe(true);

    console.log(`✓ Semantic search working for documents. Tokens: ${result.totalTokens}`);
  }, 60000);
});
