/**
 * Condense Conversation Unit Tests
 * 
 * Pure unit tests for the condenseConversation function with all dependencies mocked.
 * Tests conversation summarization logic without making any external API calls.
 */

jest.mock('../../../server/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  }
}));

import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';

// Import types first
import type { ChatModel } from '../../adapters/interfaces/chatModel';
import type { ChatMessage as AdapterChatMessage } from '../../adapters/interfaces/chatModel';

// Import the function under test and local types
import { condenseConversation, type ChatMessage } from '../../services/openai';
import { logger } from '../../utils/logger';

describe('condenseConversation', () => {
  let mockChatModel: jest.Mocked<ChatModel>;

  beforeEach(() => {
    // Create a mock ChatModel with all required methods
    mockChatModel = {
      generateResponse: jest.fn(),
      generateDocument: jest.fn(),
      condenseConversation: jest.fn(),
      estimateTokenCount: jest.fn(),
    } as jest.Mocked<ChatModel>;

    // Reset all mocks
    jest.clearAllMocks();
  });

  describe('Successful Condensation', () => {
    it('should successfully condense a simple conversation', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'user', content: 'Hello, how are you?' },
        { role: 'assistant', content: 'I am doing well, thank you for asking. How can I help you today?' },
        { role: 'user', content: 'Can you help me with my startup pitch?' },
        { role: 'assistant', content: 'Of course! I would be happy to help you with your startup pitch. What industry is your startup in?' }
      ];

      const expectedCondensed = 'User asked for help with startup pitch. Assistant offered to help and asked about industry.';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      const result = await condenseConversation(mockChatModel, messages);

      // Assert
      expect(result).toBe(expectedCondensed);
      expect(mockChatModel.condenseConversation).toHaveBeenCalledTimes(1);
      
      // Verify the adapter messages format
      const calledWith = mockChatModel.condenseConversation.mock.calls[0][0] as AdapterChatMessage[];
      expect(calledWith).toHaveLength(4);
      expect(calledWith[0]).toEqual({ role: 'user', content: 'Hello, how are you?' });
      expect(calledWith[1]).toEqual({ role: 'assistant', content: 'I am doing well, thank you for asking. How can I help you today?' });
      expect(calledWith[2]).toEqual({ role: 'user', content: 'Can you help me with my startup pitch?' });
      expect(calledWith[3]).toEqual({ role: 'assistant', content: 'Of course! I would be happy to help you with your startup pitch. What industry is your startup in?' });
    });

    it('should handle conversation with system messages', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'system', content: 'You are a helpful AI assistant specialized in startup advice.' },
        { role: 'user', content: 'What makes a good pitch deck?' },
        { role: 'assistant', content: 'A good pitch deck should include problem, solution, market size, business model, and financial projections.' },
        { role: 'user', content: 'How many slides should it have?' },
        { role: 'assistant', content: 'Typically 10-15 slides for investor presentations, focusing on the key elements without overwhelming detail.' }
      ];

      const expectedCondensed = 'System context: AI assistant for startup advice. User asked about pitch deck elements and slide count. Assistant provided comprehensive guidance on structure and length.';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      const result = await condenseConversation(mockChatModel, messages);

      // Assert
      expect(result).toBe(expectedCondensed);
      expect(mockChatModel.condenseConversation).toHaveBeenCalledWith(
        messages.map(msg => ({ role: msg.role, content: msg.content }))
      );
    });

    it('should handle long conversation with multiple topics', async () => {
      // Arrange - Simulate a longer conversation covering multiple topics
      const messages: ChatMessage[] = [
        { role: 'user', content: 'I need help with market research for my fintech startup.' },
        { role: 'assistant', content: 'I can help with market research. What specific area of fintech are you focusing on?' },
        { role: 'user', content: 'Payment processing for small businesses.' },
        { role: 'assistant', content: 'The small business payment processing market is competitive. Key players include Square, Stripe, and PayPal. You should focus on finding a specific niche or unique value proposition.' },
        { role: 'user', content: 'Now I also need help with my go-to-market strategy.' },
        { role: 'assistant', content: 'For payment processing startups, common go-to-market strategies include direct sales to merchants, partnerships with POS providers, and digital marketing to small business owners.' },
        { role: 'user', content: 'What about pricing strategy?' },
        { role: 'assistant', content: 'Most payment processors use transaction-based pricing (percentage + fixed fee per transaction). Consider competitive rates while ensuring profitability.' }
      ];

      const expectedCondensed = 'User discussed fintech startup in payment processing for small businesses. Covered market research (competitors: Square, Stripe, PayPal), go-to-market strategies (direct sales, partnerships, digital marketing), and pricing models (transaction-based fees).';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      const result = await condenseConversation(mockChatModel, messages);

      // Assert
      expect(result).toBe(expectedCondensed);
      expect(mockChatModel.condenseConversation).toHaveBeenCalledTimes(1);
      
      // Verify all messages were passed correctly
      const calledWith = mockChatModel.condenseConversation.mock.calls[0][0] as AdapterChatMessage[];
      expect(calledWith).toHaveLength(messages.length); // Should match input messages length
      expect(calledWith.every(msg => msg.role && msg.content)).toBe(true);
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty messages array', async () => {
      // Arrange
      const messages: ChatMessage[] = [];
      const expectedCondensed = 'No conversation to condense.';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      const result = await condenseConversation(mockChatModel, messages);

      // Assert
      expect(result).toBe(expectedCondensed);
      expect(mockChatModel.condenseConversation).toHaveBeenCalledWith([]);
    });

    it('should handle single message conversation', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'user', content: 'Hello' }
      ];
      const expectedCondensed = 'User greeted with "Hello"';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      const result = await condenseConversation(mockChatModel, messages);

      // Assert
      expect(result).toBe(expectedCondensed);
      expect(mockChatModel.condenseConversation).toHaveBeenCalledWith([
        { role: 'user', content: 'Hello' }
      ]);
    });

    it('should handle messages with empty content', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'user', content: '' },
        { role: 'assistant', content: 'I noticed your message was empty. How can I help you?' },
        { role: 'user', content: '   ' }, // Whitespace only
        { role: 'assistant', content: 'Please let me know what you need assistance with.' }
      ];

      const expectedCondensed = 'User sent empty messages. Assistant prompted for clarification.';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      const result = await condenseConversation(mockChatModel, messages);

      // Assert
      expect(result).toBe(expectedCondensed);
      
      // Verify empty content is preserved in the adapter call
      const calledWith = mockChatModel.condenseConversation.mock.calls[0][0] as AdapterChatMessage[];
      expect(calledWith[0].content).toBe('');
      expect(calledWith[2].content).toBe('   ');
    });

    it('should handle very long individual messages', async () => {
      // Arrange
      const longContent = 'This is a very long message that simulates what happens when a user provides extensive detail about their startup, including detailed explanations of their business model, target market, competitive analysis, financial projections, team background, and future growth plans. '.repeat(10);
      
      const messages: ChatMessage[] = [
        { role: 'user', content: longContent },
        { role: 'assistant', content: 'Thank you for the detailed information. Let me help you organize these thoughts.' }
      ];

      const expectedCondensed = 'User provided extensive startup details including business model, market analysis, and projections. Assistant offered to help organize the information.';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      const result = await condenseConversation(mockChatModel, messages);

      // Assert
      expect(result).toBe(expectedCondensed);
      expect(mockChatModel.condenseConversation).toHaveBeenCalledWith([
        { role: 'user', content: longContent },
        { role: 'assistant', content: 'Thank you for the detailed information. Let me help you organize these thoughts.' }
      ]);
    });
  });

  describe('Error Handling', () => {
    it('should throw error when ChatModel.condenseConversation fails', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'user', content: 'Test message' }
      ];

      const chatModelError = new Error('API rate limit exceeded');
      mockChatModel.condenseConversation.mockRejectedValue(chatModelError);

      // Act & Assert
      await expect(condenseConversation(mockChatModel, messages)).rejects.toThrow('Failed to condense conversation');
      expect(mockChatModel.condenseConversation).toHaveBeenCalledWith([
        { role: 'user', content: 'Test message' }
      ]);
      
      // Verify error was logged (mocked)
      expect(logger.error).toHaveBeenCalledWith(
        'Conversation condensing error:',
        chatModelError
      );
    });

    it('should return null when ChatModel.condenseConversation returns null/undefined', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'user', content: 'Test message' }
      ];

      mockChatModel.condenseConversation.mockResolvedValue(null as any);

      // Act & Assert - The function currently passes through null returns
      const result = await condenseConversation(mockChatModel, messages);
      expect(result).toBeNull();
    });

    it('should handle network timeout errors', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'user', content: 'Test message' }
      ];

      const timeoutError = new Error('Request timeout');
      timeoutError.name = 'TimeoutError';
      mockChatModel.condenseConversation.mockRejectedValue(timeoutError);

      // Act & Assert
      await expect(condenseConversation(mockChatModel, messages)).rejects.toThrow('Failed to condense conversation');
      
      // Verify error was logged (mocked)
      expect(logger.error).toHaveBeenCalledWith(
        'Conversation condensing error:',
        timeoutError
      );
    });

    it('should handle malformed ChatModel response', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'user', content: 'Test message' }
      ];

      // Mock a response that isn't a string (malformed)
      mockChatModel.condenseConversation.mockResolvedValue(123 as any);

      // Act 
      const result = await condenseConversation(mockChatModel, messages);

      // Assert - The function should return whatever the ChatModel returns
      expect(result).toBe(123);
    });
  });

  describe('Type Conversion', () => {
    it('should correctly convert local ChatMessage types to adapter types', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'system', content: 'System message' },
        { role: 'user', content: 'User message' },
        { role: 'assistant', content: 'Assistant message' }
      ];

      const expectedCondensed = 'Test condensed result';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      await condenseConversation(mockChatModel, messages);

      // Assert - Check that the type conversion worked correctly
      expect(mockChatModel.condenseConversation).toHaveBeenCalledWith([
        { role: 'system', content: 'System message' },
        { role: 'user', content: 'User message' },
        { role: 'assistant', content: 'Assistant message' }
      ]);

      // Verify the exact structure passed to the adapter
      const calledWith = mockChatModel.condenseConversation.mock.calls[0][0];
      expect(calledWith).toEqual(messages.map(msg => ({
        role: msg.role,
        content: msg.content
      })));
    });

    it('should preserve message order during type conversion', async () => {
      // Arrange
      const messages: ChatMessage[] = [
        { role: 'user', content: 'First message' },
        { role: 'assistant', content: 'Second message' },
        { role: 'user', content: 'Third message' },
        { role: 'assistant', content: 'Fourth message' },
        { role: 'user', content: 'Fifth message' }
      ];

      mockChatModel.condenseConversation.mockResolvedValue('Condensed conversation');

      // Act
      await condenseConversation(mockChatModel, messages);

      // Assert - Verify order is preserved
      const calledWith = mockChatModel.condenseConversation.mock.calls[0][0] as AdapterChatMessage[];
      expect(calledWith[0].content).toBe('First message');
      expect(calledWith[1].content).toBe('Second message');
      expect(calledWith[2].content).toBe('Third message');
      expect(calledWith[3].content).toBe('Fourth message');
      expect(calledWith[4].content).toBe('Fifth message');
    });
  });

  describe('Real-world Integration Scenarios', () => {
    it('should handle typical startup consultation conversation', async () => {
      // Arrange - Simulate a realistic conversation flow
      const messages: ChatMessage[] = [
        { role: 'system', content: 'You are MegaSynapse, an AI startup advisor.' },
        { role: 'user', content: 'I have an idea for a SaaS tool that helps small businesses manage their social media presence. Where should I start?' },
        { role: 'assistant', content: 'Great idea! Social media management is a growing market. Start by validating your concept - survey potential customers about their current pain points with social media management. Key areas to explore: content scheduling, analytics, multi-platform posting, and engagement tracking.' },
        { role: 'user', content: 'I did some initial research. Small businesses struggle most with consistent posting and measuring ROI. How do I build an MVP?' },
        { role: 'assistant', content: 'Focus on those core pain points for your MVP. Build: 1) A simple content scheduler for major platforms (Facebook, Instagram, Twitter), 2) Basic analytics dashboard showing engagement metrics, 3) ROI tracking with conversion goals. Use existing APIs (Facebook Graph, Twitter API) to minimize development time.' },
        { role: 'user', content: 'What about pricing? I see competitors charging $29-99/month.' },
        { role: 'assistant', content: 'For MVP launch, consider freemium model: free tier (1 social account, 10 posts/month) and paid tier ($39/month for 5 accounts, unlimited posts, analytics). This allows user acquisition while testing willingness to pay. Monitor competitor pricing and adjust based on feature differentiation.' }
      ];

      const expectedCondensed = 'Startup consultation: User has SaaS idea for social media management for small businesses. Identified key pain points: consistent posting and ROI measurement. Discussed MVP strategy focusing on content scheduling, analytics dashboard, and ROI tracking using existing APIs. Covered freemium pricing model ($39/month paid tier) with competitive analysis.';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      const result = await condenseConversation(mockChatModel, messages);

      // Assert
      expect(result).toBe(expectedCondensed);
      expect(mockChatModel.condenseConversation).toHaveBeenCalledTimes(1);
      
      // Verify complex conversation structure is preserved
      const calledWith = mockChatModel.condenseConversation.mock.calls[0][0] as AdapterChatMessage[];
      expect(calledWith).toHaveLength(messages.length); // Should match input messages length
      expect(calledWith[0].role).toBe('system');
      expect(calledWith[1].role).toBe('user');
      expect(calledWith[2].role).toBe('assistant');
    });

    it('should handle conversation with follow-up questions and context building', async () => {
      // Arrange - Simulate context building across multiple exchanges
      const messages: ChatMessage[] = [
        { role: 'user', content: 'I need help with fundraising for my B2B marketplace.' },
        { role: 'assistant', content: 'I can help with fundraising strategy. What stage is your B2B marketplace currently in? Pre-revenue, early revenue, or scaling?' },
        { role: 'user', content: 'We have $50K MRR and growing 15% month-over-month. 200 businesses on the platform.' },
        { role: 'assistant', content: 'Excellent traction! With $50K MRR and strong growth, you\'re in a good position for Series A fundraising. What\'s your target raise amount and what will you use the funds for?' },
        { role: 'user', content: 'Looking to raise $2M for team expansion and marketing. Currently 8 people, want to double the team.' },
        { role: 'assistant', content: 'A $2M Series A with your metrics is reasonable. Key focuses: 1) Highlight your 15% MoM growth rate and path to $1M ARR, 2) Show clear unit economics and customer acquisition costs, 3) Present team expansion plan with specific roles and timeline. Target VCs who specialize in B2B marketplaces and have portfolio companies in similar stages.' }
      ];

      const expectedCondensed = 'Fundraising discussion for B2B marketplace: $50K MRR, 15% MoM growth, 200 businesses. Seeking $2M Series A for team expansion (8→16 people) and marketing. Advised on positioning metrics, unit economics, and targeting specialized VCs.';
      mockChatModel.condenseConversation.mockResolvedValue(expectedCondensed);

      // Act
      const result = await condenseConversation(mockChatModel, messages);

      // Assert
      expect(result).toBe(expectedCondensed);
      expect(result.includes('$50K MRR')).toBe(true);
      expect(result.includes('$2M Series A')).toBe(true);
      expect(result.includes('15% MoM growth')).toBe(true);
    });
  });
});