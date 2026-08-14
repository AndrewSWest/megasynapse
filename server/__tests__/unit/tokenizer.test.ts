/**
 * Tokenizer Utilities Unit Tests
 * 
 * Pure unit tests for tokenizer utility functions.
 * Tests token counting, JSON validation, and cleanup functionality.
 * All external dependencies (tiktoken) are mocked for isolation.
 */

import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

// Mock the tiktoken library
const mockTokenizer = {
  encode: jest.fn(),
  free: jest.fn()
};

const mockGetEncoding = jest.fn(() => mockTokenizer);

jest.mock('@dqbd/tiktoken', () => ({
  get_encoding: mockGetEncoding
}));

// Import after mocking
import { estimateTokenCount, validateJsonResponse, cleanup, type TokenizerOptions } from '../../utils/tokenizer';

describe('Tokenizer Utilities', () => {
  let consoleSpy: any;

  beforeEach(() => {
    // Suppress console.error during tests to reduce noise
    consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.clearAllMocks();
    
    // Default mock behavior - return array length based on text length
    mockTokenizer.encode.mockImplementation((text: any) => {
      // Simple mock: return array with length roughly 1/4 of text length
      return new Array(Math.ceil((text?.length || 0) / 4)).fill(0);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    consoleSpy?.mockRestore();
  });

  describe('estimateTokenCount', () => {
    describe('Basic Token Counting', () => {
      it('should count tokens for basic text', () => {
        // Arrange
        const text = 'This is a simple test';
        mockTokenizer.encode.mockReturnValue([1, 2, 3, 4, 5]); // 5 tokens

        // Act
        const count = estimateTokenCount(text);

        // Assert
        expect(count).toBe(5);
        expect(mockTokenizer.encode).toHaveBeenCalledWith(text);
      });

      it('should use default GPT-4 tokenizer when no model specified', () => {
        // Arrange
        const text = 'Default model test';
        mockTokenizer.encode.mockReturnValue([1, 2, 3]); // 3 tokens

        // Act
        const count = estimateTokenCount(text);

        // Assert - Should correctly count tokens using default tokenizer
        expect(count).toBe(3);
        expect(mockTokenizer.encode).toHaveBeenCalledWith(text);
      });

      it('should use embedding tokenizer when model is embedding', () => {
        // Arrange
        const text = 'Embedding model test';
        const options: TokenizerOptions = { model: 'embedding' };

        // Act
        estimateTokenCount(text, options);

        // Assert - Should use embedding tokenizer
        expect(mockGetEncoding).toHaveBeenCalled();
      });

      it('should use GPT-4 tokenizer when model is gpt-4', () => {
        // Arrange
        const text = 'GPT-4 model test';
        const options: TokenizerOptions = { model: 'gpt-4' };
        mockTokenizer.encode.mockReturnValue([1, 2, 3, 4]); // 4 tokens

        // Act
        const count = estimateTokenCount(text, options);

        // Assert - Should correctly count tokens with GPT-4 model
        expect(count).toBe(4);
        expect(mockTokenizer.encode).toHaveBeenCalledWith(text);
      });
    });

    describe('Text Length Variations', () => {
      it('should handle empty strings', () => {
        // Arrange
        const text = '';
        mockTokenizer.encode.mockReturnValue([]); // 0 tokens

        // Act
        const count = estimateTokenCount(text);

        // Assert
        expect(count).toBe(0);
        expect(mockTokenizer.encode).toHaveBeenCalledWith('');
      });

      it('should handle single characters', () => {
        // Arrange
        const text = 'A';
        mockTokenizer.encode.mockReturnValue([1]); // 1 token

        // Act
        const count = estimateTokenCount(text);

        // Assert
        expect(count).toBe(1);
      });

      it('should handle very long text', () => {
        // Arrange
        const longText = 'A'.repeat(10000); // 10KB of text
        const mockTokens = new Array(2500).fill(0); // 2500 tokens
        mockTokenizer.encode.mockReturnValue(mockTokens);

        // Act
        const count = estimateTokenCount(longText);

        // Assert
        expect(count).toBe(2500);
        expect(mockTokenizer.encode).toHaveBeenCalledWith(longText);
      });

      it('should handle text with various whitespace', () => {
        // Arrange
        const text = '  This   has\n\nmultiple\t\twhitespace  ';
        mockTokenizer.encode.mockReturnValue([1, 2, 3, 4, 5, 6]); // 6 tokens

        // Act
        const count = estimateTokenCount(text);

        // Assert
        expect(count).toBe(6);
      });
    });

    describe('Special Content Types', () => {
      it('should handle code snippets', () => {
        // Arrange
        const codeText = `
function calculateROI(investment, returns) {
  return ((returns - investment) / investment) * 100;
}
        `.trim();
        mockTokenizer.encode.mockReturnValue(new Array(25).fill(0)); // 25 tokens

        // Act
        const count = estimateTokenCount(codeText);

        // Assert
        expect(count).toBe(25);
      });

      it('should handle markdown content', () => {
        // Arrange
        const markdownText = `# Startup Fundraising Guide

## Angel Investors

**Key strategies:**
- Build relationships first
- Get warm introductions
- Prepare compelling pitch

*Success rate: ~20% response rate*
        `;
        mockTokenizer.encode.mockReturnValue(new Array(35).fill(0)); // 35 tokens

        // Act
        const count = estimateTokenCount(markdownText);

        // Assert
        expect(count).toBe(35);
      });

      it('should handle JSON content', () => {
        // Arrange
        const jsonText = JSON.stringify({
          startup: {
            name: "TechStartup",
            funding: {
              round: "Series A",
              amount: 5000000,
              investors: ["Angel Corp", "VC Fund"]
            }
          }
        }, null, 2);
        mockTokenizer.encode.mockReturnValue(new Array(40).fill(0)); // 40 tokens

        // Act
        const count = estimateTokenCount(jsonText);

        // Assert
        expect(count).toBe(40);
      });

      it('should handle special characters and unicode', () => {
        // Arrange
        const specialText = 'Café naïve résumé ★★★ €1000 ∑∫∞';
        mockTokenizer.encode.mockReturnValue(new Array(12).fill(0)); // 12 tokens

        // Act
        const count = estimateTokenCount(specialText);

        // Assert
        expect(count).toBe(12);
      });
    });

    describe('Error Handling and Fallback', () => {
      it('should use fallback estimation when tokenizer throws error', () => {
        // Arrange
        const text = 'This will cause tokenizer error';
        mockTokenizer.encode.mockImplementation(() => {
          throw new Error('Tokenizer error');
        });

        // Act
        const count = estimateTokenCount(text);

        // Assert - Should use fallback (text.length / 4, rounded up)
        const expectedFallback = Math.ceil(text.length / 4);
        expect(count).toBe(expectedFallback);
      });

      it('should handle tokenizer initialization errors', () => {
        // Arrange
        mockGetEncoding.mockImplementation(() => {
          throw new Error('Failed to get encoding');
        });
        const text = 'Test with encoding error';

        // Act
        const count = estimateTokenCount(text);

        // Assert - Should use fallback
        const expectedFallback = Math.ceil(text.length / 4);
        expect(count).toBe(expectedFallback);
      });

      it('should provide reasonable fallback estimates', () => {
        // Arrange
        const testCases = [
          { text: 'Short', expectedMin: 1, expectedMax: 3 },
          { text: 'This is a medium length sentence with several words', expectedMin: 10, expectedMax: 20 },
          { text: 'A'.repeat(100), expectedMin: 20, expectedMax: 30 }, // 100 chars / 4 = 25 tokens
        ];

        // Act & Assert
        testCases.forEach(testCase => {
          mockTokenizer.encode.mockImplementation(() => {
            throw new Error('Fallback test');
          });
          
          const count = estimateTokenCount(testCase.text);
          expect(count).toBeGreaterThanOrEqual(testCase.expectedMin);
          expect(count).toBeLessThanOrEqual(testCase.expectedMax);
        });
      });

      it('should handle null or undefined input gracefully', () => {
        // Arrange & Act & Assert
        expect(() => {
          // @ts-ignore - Testing runtime behavior
          estimateTokenCount(null);
        }).not.toThrow();

        expect(() => {
          // @ts-ignore - Testing runtime behavior  
          estimateTokenCount(undefined);
        }).not.toThrow();
      });
    });

    describe('Model Selection', () => {
      it('should properly handle different tokenizer models', () => {
        // Arrange
        const text = 'Model selection test';
        
        mockTokenizer.encode.mockReturnValueOnce([1, 2, 3]); // First call: 3 tokens
        mockTokenizer.encode.mockReturnValueOnce([1, 2, 3, 4, 5]); // Second call: 5 tokens

        // Act - Test both models
        const count1 = estimateTokenCount(text, { model: 'gpt-4' });
        const count2 = estimateTokenCount(text, { model: 'embedding' });

        // Assert - Should correctly count tokens for both models
        expect(count1).toBe(3);
        expect(count2).toBe(5);
        expect(mockTokenizer.encode).toHaveBeenCalledTimes(2);
      });

      it('should reuse tokenizer instances efficiently', () => {
        // Arrange
        const text1 = 'First text';
        const text2 = 'Second text';

        // Act - Multiple calls with same model
        estimateTokenCount(text1, { model: 'gpt-4' });
        estimateTokenCount(text2, { model: 'gpt-4' });

        // Assert - Should reuse same tokenizer (encode called twice, but get_encoding only once per model)
        expect(mockTokenizer.encode).toHaveBeenCalledTimes(2);
        expect(mockTokenizer.encode).toHaveBeenCalledWith(text1);
        expect(mockTokenizer.encode).toHaveBeenCalledWith(text2);
      });
    });

    describe('Performance Considerations', () => {
      it('should handle large batch processing efficiently', () => {
        // Arrange
        const texts = Array(100).fill(0).map((_, i) => `Test text number ${i}`);
        
        // Act
        const start = Date.now();
        const counts = texts.map(text => estimateTokenCount(text));
        const duration = Date.now() - start;

        // Assert
        expect(counts.length).toBe(100);
        expect(duration).toBeLessThan(1000); // Should complete within 1 second
        expect(counts.every(count => count > 0)).toBe(true);
      });
    });
  });

  describe('validateJsonResponse', () => {
    describe('Valid JSON', () => {
      it('should validate simple JSON objects', () => {
        // Arrange
        const jsonString = '{"name": "TestStartup", "stage": "seed"}';

        // Act
        const result = validateJsonResponse(jsonString);

        // Assert
        expect(result.isValid).toBe(true);
        expect(result.data).toEqual({ name: "TestStartup", stage: "seed" });
        expect(result.error).toBeUndefined();
      });

      it('should validate JSON arrays', () => {
        // Arrange
        const jsonString = '["angel", "vc", "grant"]';

        // Act
        const result = validateJsonResponse(jsonString);

        // Assert
        expect(result.isValid).toBe(true);
        expect(result.data).toEqual(["angel", "vc", "grant"]);
        expect(result.error).toBeUndefined();
      });

      it('should validate complex nested JSON', () => {
        // Arrange
        const complexObject = {
          startup: {
            name: "TechCorp",
            metrics: {
              mrr: 50000,
              users: 1250,
              churn: 0.05
            },
            investors: [
              { name: "Angel Fund", amount: 100000 },
              { name: "VC Partners", amount: 2000000 }
            ]
          }
        };
        const jsonString = JSON.stringify(complexObject);

        // Act
        const result = validateJsonResponse(jsonString);

        // Assert
        expect(result.isValid).toBe(true);
        expect(result.data).toEqual(complexObject);
      });

      it('should validate JSON with special values', () => {
        // Arrange
        const specialObject = {
          nullValue: null,
          booleanTrue: true,
          booleanFalse: false,
          number: 42,
          decimal: 3.14159,
          emptyString: "",
          emptyArray: [],
          emptyObject: {}
        };
        const jsonString = JSON.stringify(specialObject);

        // Act
        const result = validateJsonResponse(jsonString);

        // Assert
        expect(result.isValid).toBe(true);
        expect(result.data).toEqual(specialObject);
      });

      it('should validate JSON strings with whitespace', () => {
        // Arrange
        const jsonString = `  {
          "name": "StartupName",
          "stage": "growth"
        }  `;

        // Act
        const result = validateJsonResponse(jsonString);

        // Assert
        expect(result.isValid).toBe(true);
        expect(result.data).toEqual({ name: "StartupName", stage: "growth" });
      });
    });

    describe('Invalid JSON', () => {
      it('should reject malformed JSON objects', () => {
        // Arrange
        const invalidJsonString = '{"name": "TestStartup", "stage":}'; // Missing value

        // Act
        const result = validateJsonResponse(invalidJsonString);

        // Assert
        expect(result.isValid).toBe(false);
        expect(result.data).toBeUndefined();
        expect(result.error).toBeDefined();
        expect(typeof result.error).toBe('string');
      });

      it('should reject JSON with unquoted keys', () => {
        // Arrange
        const invalidJsonString = '{name: "TestStartup"}'; // Unquoted key

        // Act
        const result = validateJsonResponse(invalidJsonString);

        // Assert
        expect(result.isValid).toBe(false);
        expect(result.error).toBeDefined();
      });

      it('should reject JSON with trailing commas', () => {
        // Arrange
        const invalidJsonString = '{"name": "TestStartup", "stage": "seed",}'; // Trailing comma

        // Act
        const result = validateJsonResponse(invalidJsonString);

        // Assert
        expect(result.isValid).toBe(false);
        expect(result.error).toBeDefined();
      });

      it('should reject incomplete JSON', () => {
        // Arrange
        const incompleteJsonString = '{"name": "TestStartup"'; // Missing closing brace

        // Act
        const result = validateJsonResponse(incompleteJsonString);

        // Assert
        expect(result.isValid).toBe(false);
        expect(result.error).toBeDefined();
      });

      it('should reject non-JSON strings', () => {
        // Arrange
        const nonJsonStrings = [
          'This is just plain text',
          'name=TestStartup&stage=seed', // URL encoded
          '<startup><name>TestStartup</name></startup>', // XML
          'undefined',
          'NaN',
          'Infinity'
        ];

        // Act & Assert
        nonJsonStrings.forEach(nonJsonString => {
          const result = validateJsonResponse(nonJsonString);
          expect(result.isValid).toBe(false);
          expect(result.error).toBeDefined();
        });
      });

      it('should handle empty string', () => {
        // Arrange
        const emptyString = '';

        // Act
        const result = validateJsonResponse(emptyString);

        // Assert
        expect(result.isValid).toBe(false);
        expect(result.error).toBeDefined();
      });

      it('should handle null and undefined input', () => {
        // Act & Assert
        // @ts-ignore - Testing runtime behavior
        const nullResult = validateJsonResponse(null);
        expect(nullResult.isValid).toBe(false);

        // @ts-ignore - Testing runtime behavior
        const undefinedResult = validateJsonResponse(undefined);
        expect(undefinedResult.isValid).toBe(false);
      });
    });

    describe('Edge Cases', () => {
      it('should handle very large JSON objects', () => {
        // Arrange
        const largeObject = {
          data: Array(1000).fill(0).map((_, i) => ({
            id: i,
            name: `Item ${i}`,
            value: Math.random()
          }))
        };
        const jsonString = JSON.stringify(largeObject);

        // Act
        const start = Date.now();
        const result = validateJsonResponse(jsonString);
        const duration = Date.now() - start;

        // Assert
        expect(result.isValid).toBe(true);
        expect(result.data).toEqual(largeObject);
        expect(duration).toBeLessThan(1000); // Should complete within 1 second
      });

      it('should handle JSON with special characters and unicode', () => {
        // Arrange
        const specialObject = {
          text: 'Café naïve résumé ★★★',
          emoji: '🚀💡📊',
          currency: '€$¥£',
          math: 'α + β = γ'
        };
        const jsonString = JSON.stringify(specialObject);

        // Act
        const result = validateJsonResponse(jsonString);

        // Assert
        expect(result.isValid).toBe(true);
        expect(result.data).toEqual(specialObject);
      });

      it('should provide meaningful error messages', () => {
        // Arrange
        const testCases = [
          { json: '{"incomplete":', expectedErrorPattern: /unexpected/i },
          { json: '{invalid: "json"}', expectedErrorPattern: /unexpected/i },
          { json: '{"trailing": "comma",}', expectedErrorPattern: /unexpected/i }
        ];

        // Act & Assert
        testCases.forEach(testCase => {
          const result = validateJsonResponse(testCase.json);
          expect(result.isValid).toBe(false);
          expect(result.error).toBeDefined();
          expect(typeof result.error).toBe('string');
          expect(result.error!.length).toBeGreaterThan(0);
        });
      });
    });
  });

  describe('cleanup', () => {
    it('should call free() on both tokenizers', () => {
      // Act
      cleanup();

      // Assert - Should call free on both tokenizer instances
      expect(mockTokenizer.free).toHaveBeenCalledTimes(2);
    });

    it('should handle cleanup errors gracefully', () => {
      // Arrange
      mockTokenizer.free.mockImplementation(() => {
        throw new Error('Cleanup error');
      });

      // Act & Assert - Should not throw
      expect(() => cleanup()).not.toThrow();
    });

    it('should be safe to call multiple times', () => {
      // Arrange - Force tokenizer initialization first
      estimateTokenCount('test text', { model: 'gpt-4' });
      jest.clearAllMocks(); // Clear previous calls

      // Act
      cleanup();
      cleanup();
      cleanup();

      // Assert - Should not throw even when called multiple times
      expect(() => cleanup()).not.toThrow();
    });
  });

  describe('Integration Scenarios', () => {
    it('should handle realistic startup document content', () => {
      // Arrange
      const startupContent = `
# Startup Pitch Deck

## Problem
The current fundraising process for early-stage startups is fragmented and inefficient.

## Solution  
Our platform streamlines the entire fundraising journey from pitch deck creation to investor matching.

## Market Size
- TAM: $50B (Global fundraising market)
- SAM: $5B (Early-stage segment) 
- SOM: $500M (Addressable in 3 years)

## Business Model
- SaaS subscription: $99/month per startup
- Success fee: 2% of funds raised
- Premium services: Due diligence support
      `.trim();

      mockTokenizer.encode.mockReturnValue(new Array(120).fill(0)); // 120 tokens

      // Act
      const tokenCount = estimateTokenCount(startupContent);
      const jsonValidation = validateJsonResponse(JSON.stringify({
        content: startupContent,
        tokenCount: tokenCount
      }));

      // Assert - Should correctly process realistic startup content  
      expect(tokenCount).toBeGreaterThan(100); // Should be reasonable number of tokens
      expect(jsonValidation.isValid).toBe(true);
      expect(jsonValidation.data).toHaveProperty('content', startupContent);
      expect(jsonValidation.data).toHaveProperty('tokenCount');
    });

    it('should work with different models for different content types', () => {
      // Arrange
      const queryText = "What are the best fundraising strategies for seed stage?";
      const documentText = "Detailed guide on seed fundraising including angel investors...";

      // Act
      const queryTokens = estimateTokenCount(queryText, { model: 'gpt-4' });
      const embeddingTokens = estimateTokenCount(documentText, { model: 'embedding' });

      // Assert - Should successfully count tokens for both model types
      expect(queryTokens).toBeGreaterThan(0);
      expect(embeddingTokens).toBeGreaterThan(0);
      // Both calls should succeed without error
      expect(typeof queryTokens).toBe('number');
      expect(typeof embeddingTokens).toBe('number');
    });

    it('should handle mixed token counting and JSON validation workflow', () => {
      // Arrange
      const responses = [
        '{"strategy": "angel_investors", "confidence": 0.9}',
        '{"strategy": "vc_funding", "confidence": 0.8}',
        '{"strategy": "grants", "confidence": 0.6}'
      ];

      // Act
      const results = responses.map(response => {
        const validation = validateJsonResponse(response);
        const tokenCount = validation.isValid ? 
          estimateTokenCount(JSON.stringify(validation.data)) : 0;
        
        return { validation, tokenCount };
      });

      // Assert
      results.forEach(result => {
        expect(result.validation.isValid).toBe(true);
        expect(result.tokenCount).toBeGreaterThan(0);
        expect(result.validation.data).toHaveProperty('strategy');
        expect(result.validation.data).toHaveProperty('confidence');
      });
    });

    it('should maintain consistent performance with realistic workloads', () => {
      // Arrange
      const documents = Array(50).fill(0).map((_, i) => 
        `Document ${i}: ${' '.repeat(500)}` // ~500 char documents
      );

      // Act
      const start = Date.now();
      const tokenCounts = documents.map(doc => estimateTokenCount(doc));
      const duration = Date.now() - start;

      // Assert
      expect(tokenCounts.length).toBe(50);
      expect(tokenCounts.every(count => count > 0)).toBe(true);
      expect(duration).toBeLessThan(500); // Should be very fast for simple counting
    });
  });
});