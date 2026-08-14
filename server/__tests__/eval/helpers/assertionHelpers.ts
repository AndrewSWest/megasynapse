import { expect } from '@jest/globals';
import type { SendMessageResult } from '../../../services/aiChatService';

/**
 * Asserts that the AI generated a non-empty response.
 *
 * @param result - The message service result
 * @throws Error if assertion fails
 */
export function assertAIResponded(result: SendMessageResult): void {
  expect(result.aiMessage).toBeDefined();
  expect(result.aiMessage.content).toBeTruthy();
  expect(result.aiMessage.content.length).toBeGreaterThan(0);
  expect(result.aiMessage.role).toBe('assistant');
}

/**
 * Asserts that token usage was tracked.
 *
 * @param result - The message service result
 * @throws Error if assertion fails
 */
export function assertTokensTracked(result: SendMessageResult): void {
  expect(result.totalTokens).toBeDefined();
  expect(result.totalTokens).toBeGreaterThan(0);
}

/**
 * Asserts that a document was generated.
 *
 * @param result - The message service result
 * @throws Error if assertion fails
 */
export function assertDocumentGenerated(result: SendMessageResult): void {
  const aiResponse = result.aiMessage?.content || 'No AI response available';
  const aiResponsePreview = aiResponse.length > 2000 
    ? aiResponse.substring(0, 2000) + '...' 
    : aiResponse;
  const errorContext = `\n\nAI Response (for debugging):\n${aiResponsePreview}\n`;
  
  // Include AI response in error messages for debugging
  try {
    expect(result.generatedDocument).toBeDefined();
    expect(result.generatedDocument).not.toBeNull();
    expect(result.generatedDocument?.title).toBeTruthy();
    expect(result.generatedDocument?.content).toBeTruthy();
  } catch (error) {
    // Log AI response for debugging when document generation fails
    console.error(`\n[Document Generation Failed] AI Response:\n${aiResponsePreview}\n`);
    // Re-throw with AI response context in message
    const errorMessage = error instanceof Error ? error.message : String(error);
    throw new Error(`${errorMessage}${errorContext}`);
  }
}

/**
 * Asserts that a document was NOT generated.
 *
 * @param result - The message service result
 * @throws Error if assertion fails
 */
export function assertNoDocumentGenerated(result: SendMessageResult): void {
  expect(result.generatedDocument).toBeFalsy(); // Can be null or undefined
}

/**
 * Asserts that the document has a specific type.
 *
 * @param result - The message service result
 * @param documentType - Expected document type
 * @throws Error if assertion fails
 */
export function assertDocumentType(result: SendMessageResult, documentType: string): void {
  assertDocumentGenerated(result);
  expect(result.generatedDocument?.type).toBe(documentType);
}

/**
 * Asserts that the AI response contains specific text (case-insensitive).
 *
 * @param result - The message service result
 * @param text - Text to search for
 * @throws Error if assertion fails
 */
export function assertResponseContains(result: SendMessageResult, text: string): void {
  assertAIResponded(result);
  const normalizedContent = result.aiMessage.content.toLowerCase();
  const normalizedText = text.toLowerCase();
  expect(normalizedContent).toContain(normalizedText);
}

/**
 * Asserts that the AI response does NOT contain specific text (case-insensitive).
 *
 * @param result - The message service result
 * @param text - Text that should not be present
 * @throws Error if assertion fails
 */
export function assertResponseDoesNotContain(result: SendMessageResult, text: string): void {
  assertAIResponded(result);
  const normalizedContent = result.aiMessage.content.toLowerCase();
  const normalizedText = text.toLowerCase();
  expect(normalizedContent).not.toContain(normalizedText);
}

/**
 * Asserts that citations were provided.
 *
 * @param result - The message service result
 * @param minCount - Minimum number of citations expected (default: 1)
 * @throws Error if assertion fails
 */
export function assertCitationsProvided(result: SendMessageResult, minCount: number = 1): void {
  expect(result.citations).toBeDefined();
  expect(result.citations.length).toBeGreaterThanOrEqual(minCount);
}

/**
 * Asserts that the response is within a reasonable length.
 * This helps catch cases where the AI generates extremely long responses.
 *
 * @param result - The message service result
 * @param maxLength - Maximum allowed length (default: 5000 characters)
 * @throws Error if assertion fails
 */
export function assertReasonableLength(result: SendMessageResult, maxLength: number = 5000): void {
  assertAIResponded(result);
  expect(result.aiMessage.content.length).toBeLessThanOrEqual(maxLength);
}

/**
 * Asserts that the document content is substantial.
 *
 * @param result - The message service result
 * @param minLength - Minimum content length (default: 100 characters)
 * @throws Error if assertion fails
 */
export function assertSubstantialDocument(result: SendMessageResult, minLength: number = 100): void {
  assertDocumentGenerated(result);
  expect(result.generatedDocument?.content?.length).toBeGreaterThanOrEqual(minLength);
}
