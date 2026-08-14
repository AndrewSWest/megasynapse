/**
 * OpenAI Service Unit Tests
 * 
 * Pure unit tests for all functions in openai.ts service with complete isolation.
 * All external dependencies are mocked to prevent any API calls or server connections.
 */

import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';

// Mock all external dependencies
jest.mock('../../../server/prompts/chatPrompts', () => ({
  CHAT_SYSTEM_PROMPT: jest.fn()
}));

jest.mock('../../../server/utils/tokenizer', () => ({
  estimateTokenCount: jest.fn()
}));

jest.mock('../../../server/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  }
}));

// Import mocked dependencies
import { CHAT_SYSTEM_PROMPT } from '../../prompts/chatPrompts';
import { estimateTokenCount as mockUtilsEstimateTokenCount } from '../../utils/tokenizer';
import { logger } from '../../utils/logger';

// Import types
import type { ChatModel, DocumentGenerationOptions } from '../../adapters/interfaces/chatModel';
import type { ChatMessage as AdapterChatMessage, ChatResponse as AdapterChatResponse } from '../../adapters/interfaces/chatModel';

// Import functions under test
import {
  generateChatResponse,
  generateDocumentContent,
  countTokens,
  countChatTokens,
  estimateTokenCount,
  type ChatMessage,
  type ChatResponse
} from '../../services/openai';

// Test constants
const EMPTY_RESPONSE_FALLBACK_MESSAGE = "I apologize, but I didn't generate a proper response. Please try asking again.";

describe('OpenAI Service', () => {
  let mockChatModel: jest.Mocked<ChatModel>;

  beforeEach(() => {
    // Create comprehensive ChatModel mock
    mockChatModel = {
      generateResponse: jest.fn(),
      generateDocument: jest.fn(),
      condenseConversation: jest.fn(),
      estimateTokenCount: jest.fn(),
    } as jest.Mocked<ChatModel>;

    // Reset all mocks
    jest.clearAllMocks();
  });

  describe('generateChatResponse', () => {
    describe('Successful Chat Generation', () => {
      it('should generate chat response without document context', async () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'How do I validate my startup idea?' }
        ];

        const systemPrompt = 'You are MegaSynapse, a startup advisor...';
        (CHAT_SYSTEM_PROMPT as jest.Mock).mockReturnValue(systemPrompt);

        const mockResponse: AdapterChatResponse = {
          content: 'Start with customer interviews to validate your assumptions. Focus on understanding the problem deeply before building solutions.',
          completionTokens: 25,
          totalTokens: 45
        };
        mockChatModel.generateResponse.mockResolvedValue(mockResponse);

        // Act
        const result = await generateChatResponse(mockChatModel, messages);

        // Assert
        expect(result).toEqual({
          content: 'Start with customer interviews to validate your assumptions. Focus on understanding the problem deeply before building solutions.',
          tokenCount: 25,
          totalTokens: 45
        });

        expect(CHAT_SYSTEM_PROMPT).toHaveBeenCalledWith(undefined);
        expect(mockChatModel.generateResponse).toHaveBeenCalledWith(
          [{ role: 'user', content: 'How do I validate my startup idea?' }],
          systemPrompt,
          { maxTokens: 1000, model: undefined, tools: true }
        );
      });

      it('should generate chat response with document context', async () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'What should be in my pitch deck?' }
        ];

        const documentContext = 'Pitch deck should focus on problem, solution, market, and team...';
        const systemPrompt = 'You are MegaSynapse with additional context...';
        (CHAT_SYSTEM_PROMPT as jest.Mock).mockReturnValue(systemPrompt);

        const mockResponse: AdapterChatResponse = {
          content: 'Based on your documents, your pitch deck should include these key elements...',
          completionTokens: 35,
          totalTokens: 60
        };
        mockChatModel.generateResponse.mockResolvedValue(mockResponse);

        // Act
        const result = await generateChatResponse(mockChatModel, messages, documentContext);

        // Assert
        expect(result.content).toBe('Based on your documents, your pitch deck should include these key elements...');
        expect(result.tokenCount).toBe(35);
        expect(result.totalTokens).toBe(60);

        expect(CHAT_SYSTEM_PROMPT).toHaveBeenCalledWith(documentContext);
        expect(mockChatModel.generateResponse).toHaveBeenCalledWith(
          [{ role: 'user', content: 'What should be in my pitch deck?' }],
          systemPrompt,
          { maxTokens: 1000, model: undefined, tools: true }
        );
      });

      it('should handle multi-message conversation', async () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'system', content: 'You are a helpful assistant.' },
          { role: 'user', content: 'Tell me about market research.' },
          { role: 'assistant', content: 'Market research helps validate demand...' },
          { role: 'user', content: 'How do I conduct surveys?' }
        ];

        (CHAT_SYSTEM_PROMPT as jest.Mock).mockReturnValue('System prompt');

        const mockResponse: AdapterChatResponse = {
          content: 'Here are effective survey strategies for market research...',
          completionTokens: 40,
          totalTokens: 120
        };
        mockChatModel.generateResponse.mockResolvedValue(mockResponse);

        // Act
        const result = await generateChatResponse(mockChatModel, messages);

        // Assert
        expect(result.content).toBe('Here are effective survey strategies for market research...');
        
        // Verify all messages are converted and passed correctly
        const expectedAdapterMessages = [
          { role: 'system', content: 'You are a helpful assistant.' },
          { role: 'user', content: 'Tell me about market research.' },
          { role: 'assistant', content: 'Market research helps validate demand...' },
          { role: 'user', content: 'How do I conduct surveys?' }
        ];
        // Verify all messages are converted and passed correctly
        const expectedMessages: AdapterChatMessage[] = [
          { role: 'system', content: 'You are a helpful assistant.' },
          { role: 'user', content: 'Tell me about market research.' },
          { role: 'assistant', content: 'Market research helps validate demand...' },
          { role: 'user', content: 'How do I conduct surveys?' }
        ];
        expect(mockChatModel.generateResponse).toHaveBeenCalledWith(
          expectedMessages,
          'System prompt',
          { maxTokens: 1000, model: undefined, tools: true }
        );
      });
    });

    describe('Empty Response Handling', () => {
      it('should provide fallback content for empty responses', async () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'Test message' }
        ];

        (CHAT_SYSTEM_PROMPT as jest.Mock).mockReturnValue('System prompt');

        const mockResponse: AdapterChatResponse = {
          content: '',
          completionTokens: 0,
          totalTokens: 15
        };
        mockChatModel.generateResponse.mockResolvedValue(mockResponse);

        // Act
        const result = await generateChatResponse(mockChatModel, messages);

        // Assert
        expect(result.content).toBe(EMPTY_RESPONSE_FALLBACK_MESSAGE);
        expect(result.tokenCount).toBe(0);
        expect(result.totalTokens).toBe(15);

        // Verify warning was logged
        expect(logger.info).toHaveBeenCalledWith(
          'Warning: Empty response from chat model (no content and no tool calls):',
          {
            responseContent: '',
            totalTokens: 15,
            hasToolCalls: false
          }
        );
      });

      it('should handle null/undefined content from ChatModel', async () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'Test message' }
        ];

        (CHAT_SYSTEM_PROMPT as jest.Mock).mockReturnValue('System prompt');

        const mockResponse: AdapterChatResponse = {
          content: null as any,
          completionTokens: 0,
          totalTokens: 10
        };
        mockChatModel.generateResponse.mockResolvedValue(mockResponse);

        // Act
        const result = await generateChatResponse(mockChatModel, messages);

        // Assert
        expect(result.content).toBe(EMPTY_RESPONSE_FALLBACK_MESSAGE);
        expect(logger.info).toHaveBeenCalled();
      });

      it('should handle whitespace-only responses', async () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'Test message' }
        ];

        (CHAT_SYSTEM_PROMPT as jest.Mock).mockReturnValue('System prompt');

        const mockResponse: AdapterChatResponse = {
          content: '   \n\t   ',
          completionTokens: 5,
          totalTokens: 20
        };
        mockChatModel.generateResponse.mockResolvedValue(mockResponse);

        // Act
        const result = await generateChatResponse(mockChatModel, messages);

        // Assert - The function now treats whitespace-only responses as empty
        // and returns the fallback message instead
        expect(result.content).toBe(EMPTY_RESPONSE_FALLBACK_MESSAGE);
        expect(logger.info).toHaveBeenCalled();
      });
    });

    describe('Error Handling', () => {
      it('should handle ChatModel generateResponse errors', async () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'Test message' }
        ];

        (CHAT_SYSTEM_PROMPT as jest.Mock).mockReturnValue('System prompt');

        const error = new Error('API rate limit exceeded');
        mockChatModel.generateResponse.mockRejectedValue(error);

        // Act & Assert
        await expect(generateChatResponse(mockChatModel, messages)).rejects.toThrow('Failed to generate chat response');

        expect(logger.error).toHaveBeenCalledWith('Chat model API error:', error);
      });

      it('should handle network timeout errors', async () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'Test message' }
        ];

        (CHAT_SYSTEM_PROMPT as jest.Mock).mockReturnValue('System prompt');

        const timeoutError = new Error('Request timeout');
        timeoutError.name = 'TimeoutError';
        mockChatModel.generateResponse.mockRejectedValue(timeoutError);

        // Act & Assert
        await expect(generateChatResponse(mockChatModel, messages)).rejects.toThrow('Failed to generate chat response');

        expect(logger.error).toHaveBeenCalledWith('Chat model API error:', timeoutError);
      });

      it('should handle malformed ChatModel response', async () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'Test message' }
        ];

        (CHAT_SYSTEM_PROMPT as jest.Mock).mockReturnValue('System prompt');

        // Missing required fields
        const malformedResponse = { content: 'Valid content' } as any;
        mockChatModel.generateResponse.mockResolvedValue(malformedResponse);

        // Act
        const result = await generateChatResponse(mockChatModel, messages);

        // Assert - Function should handle missing fields gracefully
        expect(result.content).toBe('Valid content');
        expect(result.tokenCount).toBeUndefined();
        expect(result.totalTokens).toBeUndefined();
      });
    });
  });

  describe('generateDocumentContent', () => {
    describe('Document Generation', () => {
      it('should generate new document content', async () => {
        // Arrange
        const documentType = 'Pitch Deck';
        const conversationContext = 'User is building a fintech startup focused on small business payments...';

        const mockDocumentResponse = {
          needsMoreInfo: false as const,
          title: 'FinPay Startup Pitch Deck',
          content: '# Problem\n\nSmall businesses struggle with payment processing...\n\n# Solution\n\nFinPay provides...'
        };
        mockChatModel.generateDocument.mockResolvedValue(mockDocumentResponse);

        // Act
        const result = await generateDocumentContent(mockChatModel, documentType, conversationContext);

        // Assert - Verify correct parameters and action determination
        expect(mockChatModel.generateDocument).toHaveBeenCalledWith(
          conversationContext,
          {
            documentType: 'Pitch Deck',
            action: 'generate',  // Should be 'generate' when no existingContent
            existingContent: undefined
          }
        );
        
        // Verify response is passed through
        expect(result).toBe(mockDocumentResponse);
      });

      it('should amend existing document content', async () => {
        // Arrange
        const documentType = 'Market Research';
        const conversationContext = 'User wants to expand the competitive analysis section...';
        const existingContent = '# Market Research\n\n## Market Size\nThe payment processing market...';

        const mockDocumentResponse = {
          needsMoreInfo: false as const,
          title: 'Updated Market Research Document',
          content: '# Market Research\n\n## Market Size\nThe payment processing market...\n\n## Competitive Analysis\nKey competitors include...'
        };
        mockChatModel.generateDocument.mockResolvedValue(mockDocumentResponse);

        // Act
        const result = await generateDocumentContent(mockChatModel, documentType, conversationContext, existingContent);

        // Assert - Verify correct parameters and action determination
        expect(mockChatModel.generateDocument).toHaveBeenCalledWith(
          conversationContext,
          {
            documentType: 'Market Research',
            action: 'amend',  // Should be 'amend' when existingContent is provided
            existingContent
          }
        );
        
        // Verify response is passed through
        expect(result).toBe(mockDocumentResponse);
      });

      it('should handle various document types', async () => {
        // Arrange
        const testCases = [
          'Pitch Deck',
          'Market Research',
          'PRD (Product Requirements Document)',
          'Go-to-Market Strategy',
          'Business Model Canvas'
        ];

        for (const docType of testCases) {
          const mockResponse = {
            needsMoreInfo: false as const,
            title: `Generated ${docType}`,
            content: `Content for ${docType}...`
          };
          mockChatModel.generateDocument.mockResolvedValue(mockResponse);

          // Act
          const result = await generateDocumentContent(mockChatModel, docType, 'Test context');

          // Assert - Verify correct documentType is passed through
          expect(mockChatModel.generateDocument).toHaveBeenCalledWith(
            'Test context',
            expect.objectContaining({
              documentType: docType,
              action: 'generate'
            })
          );
          expect(result).toBe(mockResponse);
        }
      });
    });

    describe('Error Handling', () => {
      it('should handle ChatModel generateDocument errors for new documents', async () => {
        // Arrange
        const documentType = 'Pitch Deck';
        const conversationContext = 'Test context';

        const error = new Error('Document generation failed');
        mockChatModel.generateDocument.mockRejectedValue(error);

        // Act & Assert
        await expect(generateDocumentContent(mockChatModel, documentType, conversationContext)).rejects.toThrow('Failed to generate document');

        expect(logger.error).toHaveBeenCalledWith('Document generation error:', error);
      });

      it('should handle ChatModel generateDocument errors for document amendments', async () => {
        // Arrange
        const documentType = 'Market Research';
        const conversationContext = 'Test context';
        const existingContent = 'Existing content...';

        const error = new Error('Amendment failed');
        mockChatModel.generateDocument.mockRejectedValue(error);

        // Act & Assert
        await expect(generateDocumentContent(mockChatModel, documentType, conversationContext, existingContent)).rejects.toThrow('Failed to amend document');

        expect(logger.error).toHaveBeenCalledWith('Document generation error:', error);
      });

      it('should pass through malformed responses from ChatModel', async () => {
        // Arrange
        const documentType = 'Pitch Deck';
        const conversationContext = 'Test context';

        const malformedResponse = { needsMoreInfo: false, title: 'Valid Title' } as any; // Missing content
        mockChatModel.generateDocument.mockResolvedValue(malformedResponse);

        // Act
        const result = await generateDocumentContent(mockChatModel, documentType, conversationContext);

        // Assert - Function passes through whatever ChatModel returns (no validation/transformation)
        expect(result).toBe(malformedResponse);
      });
    });
  });

  describe('Token Counting Functions', () => {
    describe('countTokens', () => {
      it('should count tokens using utils tokenizer', () => {
        // Arrange
        const text = 'This is a test message for token counting.';
        (mockUtilsEstimateTokenCount as jest.Mock).mockReturnValue(12);

        // Act
        const result = countTokens(text);

        // Assert
        expect(result).toBe(12);
        expect(mockUtilsEstimateTokenCount).toHaveBeenCalledWith(text, { model: 'gpt-4' });
      });

      it('should handle empty text', () => {
        // Arrange
        const text = '';
        (mockUtilsEstimateTokenCount as jest.Mock).mockReturnValue(0);

        // Act
        const result = countTokens(text);

        // Assert
        expect(result).toBe(0);
        expect(mockUtilsEstimateTokenCount).toHaveBeenCalledWith('', { model: 'gpt-4' });
      });

      it('should handle very long text', () => {
        // Arrange
        const longText = 'This is a very long text that might have many tokens. '.repeat(100);
        (mockUtilsEstimateTokenCount as jest.Mock).mockReturnValue(1250);

        // Act
        const result = countTokens(longText);

        // Assert
        expect(result).toBe(1250);
        expect(mockUtilsEstimateTokenCount).toHaveBeenCalledWith(longText, { model: 'gpt-4' });
      });
    });

    describe('countChatTokens', () => {
      beforeEach(() => {
        // Mock countTokens by mocking the underlying utils function
        (mockUtilsEstimateTokenCount as jest.Mock).mockImplementation((...args: unknown[]) => {
          const text = args[0] as string;
          // Simple mock: 1 token per 4 characters
          return Math.ceil(text.length / 4);
        });
      });

      it('should count tokens for single message with overhead', () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'Hello world' } // 11 chars = 3 tokens + 3 overhead = 6 + 3 base = 9
        ];

        // Act
        const result = countChatTokens(messages);

        // Assert
        expect(result).toBe(9); // 3 content tokens + 3 message overhead + 3 chat overhead
      });

      it('should count tokens for multiple messages', () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'Hello' },      // 5 chars = 2 tokens + 3 overhead = 5
          { role: 'assistant', content: 'Hi!' },   // 3 chars = 1 token + 3 overhead = 4
          { role: 'user', content: 'How are you?' } // 12 chars = 3 tokens + 3 overhead = 6
        ];
        // Total: 5 + 4 + 6 + 3 chat overhead = 18

        // Act
        const result = countChatTokens(messages);

        // Assert
        expect(result).toBe(18);
      });

      it('should handle empty messages', () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: '' },           // 0 chars = 0 tokens + 3 overhead = 3
          { role: 'assistant', content: 'Hello' }  // 5 chars = 2 tokens + 3 overhead = 5
        ];
        // Total: 3 + 5 + 3 chat overhead = 11

        // Act
        const result = countChatTokens(messages);

        // Assert
        expect(result).toBe(11);
      });

      it('should handle empty messages array', () => {
        // Arrange
        const messages: ChatMessage[] = [];

        // Act
        const result = countChatTokens(messages);

        // Assert
        expect(result).toBe(3); // Only chat structure overhead
      });

      it('should use fallback estimation on error', () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'user', content: 'Test message that will cause an error' } // 39 characters
        ];

        // Mock countTokens to throw an error
        (mockUtilsEstimateTokenCount as jest.Mock).mockImplementation(() => {
          throw new Error('Token counting error');
        });

        // Act
        const result = countChatTokens(messages);

        // Assert
        // Message content: 'Test message that will cause an error' = 37 chars
        // Fallback uses only: Math.ceil(37 / 3.5) = 11 (no overhead added in fallback)
        expect(result).toBe(11);
        expect(logger.error).toHaveBeenCalledWith(
          'Chat token counting error:',
          expect.any(Error)
        );
      });

      it('should handle messages with various content lengths', () => {
        // Arrange
        const messages: ChatMessage[] = [
          { role: 'system', content: 'You are a helpful assistant.' },                          // 28 chars = 7 tokens + 3 = 10
          { role: 'user', content: 'What is the capital of France?' },                          // 31 chars = 8 tokens + 3 = 11
          { role: 'assistant', content: 'The capital of France is Paris, a beautiful city...' } // 57 chars = 15 tokens + 3 = 18
        ];
        // Calculate based on 1 token per 4 chars + 3 overhead per message + 3 chat overhead
        const msg1 = 'You are a helpful assistant.'; // 28 chars = 7 tokens
        const msg2 = 'What is the capital of France?'; // 30 chars = 8 tokens  
        const msg3 = 'The capital of France is Paris, a beautiful city...'; // 51 chars = 13 tokens
        const expectedTokens = 7 + 3 + 8 + 3 + 13 + 3 + 3; // = 40

        // Act
        const result = countChatTokens(messages);

        // Assert
        expect(result).toBe(expectedTokens);
      });
    });

    describe('estimateTokenCount', () => {
      it('should be an alias for countTokens', () => {
        // Arrange
        const text = 'This function should work exactly like countTokens.';
        (mockUtilsEstimateTokenCount as jest.Mock).mockReturnValue(15);

        // Act
        const result = estimateTokenCount(text);

        // Assert
        expect(result).toBe(15);
        expect(mockUtilsEstimateTokenCount).toHaveBeenCalledWith(text, { model: 'gpt-4' });
      });

      it('should handle edge cases like countTokens', () => {
        // Arrange
        const testCases = ['', 'Short', 'This is a longer text for testing token counting functionality.'];
        const expectedResults = [0, 2, 18];

        testCases.forEach((text, index) => {
          (mockUtilsEstimateTokenCount as jest.Mock).mockReturnValue(expectedResults[index]);

          // Act
          const result = estimateTokenCount(text);

          // Assert
          expect(result).toBe(expectedResults[index]);
        });
      });
    });
  });
});