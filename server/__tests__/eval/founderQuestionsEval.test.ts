/**
 * Founder Questions Eval: Business Context & Advisory Quality
 *
 * This eval verifies the AI's ability to provide high-quality startup advice:
 * - Does the AI understand and retain business context?
 * - Are responses substantive with actionable recommendations?
 * - Does the AI reference specific details from the business description?
 * - Are calculations and frameworks appropriate for the business stage?
 *
 * Test Categories:
 * 1. Market sizing & opportunity analysis
 * 2. Go-to-market strategy recommendations
 * 3. Product-market fit validation approaches
 *
 * Expected Cost: ~$0.03-0.08 per test run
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
} from './helpers/assertionHelpers';

// Keyword lists for flexible LLM response validation
const CHANNEL_KEYWORDS = [
  'content', 'seo', 'partnership', 'referral', 'community', 'linkedin',
  'accountant', 'blog', 'organic', 'word-of-mouth', 'word of mouth', 'network',
  'inbound', 'outbound', 'cold', 'email', 'direct', 'channel', 'marketing',
  'advertising', 'social media', 'forum', 'integration', 'affiliate'
];

const GROWTH_TACTICS_KEYWORDS = [
  'referral', 'viral', 'community', 'partnership', 'organic', 'social',
  'word-of-mouth', 'word of mouth', 'user', 'growth', 'marketing', 'content',
  'engagement', 'retention', 'network', 'influencer', 'ambassador', 'event',
  'local', 'gym', 'fitness', 'trainer', 'incentive', 'reward', 'challenge'
];

const GROWTH_TERMS = ['10,000', '10k', 'ten thousand', '800', 'grow', 'scale', 'user'];
const BUDGET_CONSTRAINT_TERMS = [
  'budget', 'bootstrapped', 'tight', 'limited', 'cost-effective',
  'low-cost', 'cheap', 'affordable', 'resource'
];

// Helper functions for keyword validation
function containsAnyKeyword(text: string, keywords: string[]): boolean {
  return keywords.some(keyword => text.includes(keyword));
}

function hasGrowthTerms(text: string): boolean {
  return containsAnyKeyword(text, GROWTH_TERMS);
}

function hasBudgetConstraints(text: string): boolean {
  return containsAnyKeyword(text, BUDGET_CONSTRAINT_TERMS);
}

// Improved regex for numerical matching - catches more patterns like "5-50 employees", "10+ invoices", etc.
function hasNumericalContent(text: string): boolean {
  return /\$[\d,]+/.test(text) ||
    /\d{1,3}(?:[,-]\d{1,3})?(?:\s*(?:[kmb]|million|billion))?\+?\s*(?:users?|business(?:es)?|companies|employees|invoices|customers?|clients?|smbs?)?/i.test(text);
}

describe('Founder Questions Eval: Business Advisory', () => {
  let userId: string;

  beforeAll(async () => {
    userId = await ensureTestUser();
  });

  // Business Scenario 1: Early-stage SaaS startup
  const finTechSaaSDescription = `I'm building a SaaS platform called "InvoicePro" for small businesses. Here's the context:

1. **Product & Current Status:**
   - Automated invoice generation and payment tracking
   - Integrates with QuickBooks, Xero, and Stripe
   - Smart payment reminders and cash flow forecasting
   - Currently in private beta with 50 users
   - Built with Next.js, Node.js, PostgreSQL
   - 15% of beta users are paying ($49/month)

2. **Target Market:**
   - Primary: Small service businesses (consultants, agencies, freelancers)
   - Geographic focus: Initially US, then Canada and UK
   - 5-50 employee companies
   - Businesses that send 10+ invoices per month
   - Currently frustrated with manual invoicing in Excel or basic tools

3. **Team & Resources:**
   - 2 co-founders: 1 technical (full-stack), 1 business (ex-accountant)
   - $200k pre-seed raised from angels
   - 9 months runway remaining
   - Working full-time on the product

4. **Competition:**
   - Established: FreshBooks, QuickBooks Online, Wave
   - Newer: Invoice2go, Zoho Invoice
   - Our differentiation: Better cash flow forecasting, smarter payment reminders

5. **Current Challenges:**
   - User acquisition cost is high ($350 per customer via Google Ads)
   - 30-day trial conversion rate is only 8%
   - Churn after first month is 15%
   - Need to figure out best channels and pricing strategy`;

  // Business Scenario 2: Consumer mobile app
  const fitnessMobileAppDescription = `I'm launching a fitness app called "FitConnect" that matches users with workout buddies. Here's the full picture:

1. **Product & Status:**
   - Mobile app (iOS and Android) using React Native
   - AI-powered matching based on fitness goals, schedule, location
   - In-app messaging and workout scheduling
   - Integration with Apple Health and Google Fit
   - Launched 2 months ago in Austin, Texas
   - 2,500 downloads, 800 monthly active users
   - Free app with premium subscription ($9.99/month) - 5% conversion

2. **Target Market:**
   - Primary: 25-40 year old fitness enthusiasts
   - People who struggle with motivation or prefer social workouts
   - Urban areas with fitness culture
   - Secondary: Beginners looking for accountability partners

3. **Team & Resources:**
   - Solo founder (technical background, former software engineer)
   - Bootstrapped with $50k personal savings
   - 2 part-time contractors (design, marketing)
   - 4 months runway left

4. **Competition:**
   - Indirect: Strava (focused on tracking), ClassPass (classes not partners)
   - Meetup.com fitness groups (not activity-specific matching)
   - Local running clubs (limited to running, not tech-enabled)
   - Our edge: Smart matching algorithm, built for accountability partnerships

5. **Metrics & Goals:**
   - Current: 800 MAU, 40 premium subscribers ($400 MRR)
   - Target: 10,000 MAU by month 6
   - Need to prove PMF before running out of runway
   - Week 1 retention: 45%, Week 4 retention: 18%`;

  describe('Market Sizing & Opportunity Analysis', () => {
    it('should provide TAM/SAM/SOM calculations with business-specific context for SaaS', async () => {
      const deps = createEvalDeps();
      const conversation = await createTestConversation(userId, 'Market Sizing Eval - SaaS');

      try {
        // First, provide the business context
        await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: finTechSaaSDescription,
          },
          deps
        );

        // Then ask the market sizing question
        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'Help me calculate the TAM, SAM, and SOM for InvoicePro. What is the realistic market opportunity?',
          },
          deps
        );

        // Basic assertions
        assertAIResponded(result);
        assertTokensTracked(result);

        // Response quality: should be substantial and actionable
        expect(result.aiMessage.content.length).toBeGreaterThan(200);

        // Context awareness: should reference specific business details
        const content = result.aiMessage.content.toLowerCase();

        // Check for market sizing methodology
        const hasMarketSizingTerms =
          content.includes('tam') ||
          content.includes('sam') ||
          content.includes('som') ||
          content.includes('total addressable market') ||
          content.includes('serviceable available market');
        expect(hasMarketSizingTerms).toBe(true);

        // Check for business-specific context
        const hasBusinessContext =
          content.includes('invoice') ||
          content.includes('small business') ||
          content.includes('service business') ||
          content.includes('freelancer') ||
          content.includes('consultant');
        expect(hasBusinessContext).toBe(true);

        // Should include some numerical reasoning or calculations
        expect(hasNumericalContent(content)).toBe(true);

        console.log(`✓ SaaS market sizing eval passed. Tokens: ${result.totalTokens}, Response length: ${result.aiMessage.content.length} chars`);
      } finally {
        await cleanupConversation(conversation.id);
      }
    }, 60000);

    it('should provide market opportunity analysis for consumer mobile app', async () => {
      const deps = createEvalDeps();
      const conversation = await createTestConversation(userId, 'Market Sizing Eval - Consumer App');

      try {
        // Provide business context
        await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: fitnessMobileAppDescription,
          },
          deps
        );

        // Ask about market opportunity
        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'What is the market opportunity for FitConnect? Should I expand beyond Austin or focus on going deeper in this market first?',
          },
          deps
        );

        assertAIResponded(result);
        assertTokensTracked(result);

        // Substantial response
        expect(result.aiMessage.content.length).toBeGreaterThan(200);

        const content = result.aiMessage.content.toLowerCase();

        // Should reference the specific app and market
        const hasBusinessContext =
          content.includes('fitconnect') ||
          content.includes('austin') ||
          content.includes('fitness') ||
          content.includes('workout');
        expect(hasBusinessContext).toBe(true);

        // Should provide strategic recommendation about expansion vs. focus
        const hasStrategy =
          content.includes('expand') ||
          content.includes('focus') ||
          content.includes('market') ||
          content.includes('growth');
        expect(hasStrategy).toBe(true);

        console.log(`✓ Consumer app market opportunity eval passed. Tokens: ${result.totalTokens}`);
      } finally {
        await cleanupConversation(conversation.id);
      }
    }, 60000);
  });

  describe('Go-to-Market Strategy', () => {
    it('should recommend specific acquisition channels for SaaS with cost considerations', async () => {
      const deps = createEvalDeps();
      const conversation = await createTestConversation(userId, 'GTM Strategy Eval - SaaS');

      try {
        // Provide context
        await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: finTechSaaSDescription,
          },
          deps
        );

        // Ask GTM question
        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'My customer acquisition cost through Google Ads is $350, which feels high. What alternative channels should I try to acquire small business customers more efficiently?',
          },
          deps
        );

        assertAIResponded(result);
        assertTokensTracked(result);

        expect(result.aiMessage.content.length).toBeGreaterThan(200);

        const content = result.aiMessage.content.toLowerCase();

        // Should acknowledge the CAC problem
        const acknowledgesProblem =
          content.includes('$350') ||
          content.includes('acquisition cost') ||
          content.includes('cac');
        expect(acknowledgesProblem).toBe(true);

        // Should recommend specific channels
        const hasChannelRecommendations = containsAnyKeyword(content, CHANNEL_KEYWORDS);
        if (!hasChannelRecommendations) {
          console.log('\n❌ Failed: No channel recommendations found');
          console.log('AI Response:', result.aiMessage.content);
        }
        expect(hasChannelRecommendations).toBe(true);

        // Should reference the target audience
        const hasAudienceContext =
          content.includes('small business') ||
          content.includes('freelancer') ||
          content.includes('consultant') ||
          content.includes('service business');
        expect(hasAudienceContext).toBe(true);

        console.log(`✓ SaaS GTM strategy eval passed. Tokens: ${result.totalTokens}`);
      } finally {
        await cleanupConversation(conversation.id);
      }
    }, 60000);

    it('should provide actionable growth tactics for consumer mobile app', async () => {
      const deps = createEvalDeps();
      const conversation = await createTestConversation(userId, 'GTM Strategy Eval - Consumer');

      try {
        await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: fitnessMobileAppDescription,
          },
          deps
        );

        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'I need to grow from 800 to 10,000 monthly active users in the next 4 months. What are the most effective growth tactics for a fitness social app on a tight budget?',
          },
          deps
        );

        assertAIResponded(result);
        assertTokensTracked(result);

        expect(result.aiMessage.content.length).toBeGreaterThan(200);

        const content = result.aiMessage.content.toLowerCase();

        // Should acknowledge the growth goal and budget constraint
        const understandsContext = hasGrowthTerms(content) && hasBudgetConstraints(content);
        if (!understandsContext) {
          console.log('\n❌ Failed: Does not understand context (growth goal & budget)');
          console.log('AI Response:', result.aiMessage.content);
          console.log('\nChecking for: growth terms AND budget constraint terms');
        }
        expect(understandsContext).toBe(true);

        // Should recommend growth tactics
        const hasTactics = containsAnyKeyword(content, GROWTH_TACTICS_KEYWORDS);
        if (!hasTactics) {
          console.log('\n❌ Failed: No growth tactics found');
          console.log('AI Response:', result.aiMessage.content);
        }
        expect(hasTactics).toBe(true);

        console.log(`✓ Consumer app GTM strategy eval passed. Tokens: ${result.totalTokens}`);
      } finally {
        await cleanupConversation(conversation.id);
      }
    }, 60000);
  });

  describe('Product-Market Fit Validation', () => {
    it('should recommend PMF validation methods specific to SaaS metrics', async () => {
      const deps = createEvalDeps();
      const conversation = await createTestConversation(userId, 'PMF Validation Eval - SaaS');

      try {
        await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: finTechSaaSDescription,
          },
          deps
        );

        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'My trial-to-paid conversion is only 8% and first-month churn is 15%. How do I know if I have product-market fit, and what should I change to improve these metrics?',
          },
          deps
        );

        assertAIResponded(result);
        assertTokensTracked(result);

        expect(result.aiMessage.content.length).toBeGreaterThan(200);

        const content = result.aiMessage.content.toLowerCase();

        // Should acknowledge the specific metrics provided
        const referencesMetrics =
          content.includes('8%') ||
          content.includes('15%') ||
          content.includes('conversion') ||
          content.includes('churn');
        expect(referencesMetrics).toBe(true);

        // Should discuss PMF validation approaches
        const hasPMFGuidance =
          content.includes('product-market fit') ||
          content.includes('pmf') ||
          content.includes('retention') ||
          content.includes('user feedback') ||
          content.includes('interview') ||
          content.includes('survey');
        expect(hasPMFGuidance).toBe(true);

        // Should provide specific recommendations
        const hasRecommendations =
          content.includes('improve') ||
          content.includes('test') ||
          content.includes('experiment') ||
          content.includes('onboarding') ||
          content.includes('value proposition');
        expect(hasRecommendations).toBe(true);

        console.log(`✓ SaaS PMF validation eval passed. Tokens: ${result.totalTokens}`);
      } finally {
        await cleanupConversation(conversation.id);
      }
    }, 60000);

    it('should provide retention improvement strategies for consumer app', async () => {
      const deps = createEvalDeps();
      const conversation = await createTestConversation(userId, 'PMF Validation Eval - Consumer');

      try {
        await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: fitnessMobileAppDescription,
          },
          deps
        );

        const result = await sendAiChatMessage(
          {
            userId,
            conversationId: conversation.id,
            content: 'My week 1 retention is 45% but week 4 drops to 18%. With only 4 months of runway left, how do I quickly validate if this concept has legs and improve retention?',
          },
          deps
        );

        assertAIResponded(result);
        assertTokensTracked(result);

        expect(result.aiMessage.content.length).toBeGreaterThan(200);

        const content = result.aiMessage.content.toLowerCase();

        // Should reference the retention metrics
        const referencesMetrics =
          content.includes('45%') ||
          content.includes('18%') ||
          content.includes('retention') ||
          content.includes('week');
        expect(referencesMetrics).toBe(true);

        // Should acknowledge urgency with limited runway
        const acknowledgesUrgency =
          content.includes('4 month') ||
          content.includes('runway') ||
          content.includes('quickly') ||
          content.includes('fast');
        expect(acknowledgesUrgency).toBe(true);

        // Should provide retention improvement strategies
        const hasStrategies =
          content.includes('engagement') ||
          content.includes('habit') ||
          content.includes('notification') ||
          content.includes('match') ||
          content.includes('retention') ||
          content.includes('cohort');
        expect(hasStrategies).toBe(true);

        console.log(`✓ Consumer app PMF validation eval passed. Tokens: ${result.totalTokens}`);
      } finally {
        await cleanupConversation(conversation.id);
      }
    }, 60000);
  });
});
