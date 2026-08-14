/**
 * Web Search Assertion Helpers
 *
 * Assertion functions for validating web search tool calling behavior in eval tests.
 * These helpers check whether the AI correctly invokes the web_search tool,
 * uses appropriate parameters, and incorporates results with proper citations.
 */

import { expect } from '@jest/globals';
import type { SendMessageResult } from '../../../services/aiChatService';

/**
 * Search result structure (will be defined in implementation)
 */
export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  publishedDate?: string;
}

/**
 * Search parameters structure
 */
export interface SearchParameters {
  query: string;
  maxResults?: number;
  searchType?: 'general' | 'news' | 'academic';
  dateFilter?: 'past_day' | 'past_week' | 'past_month' | 'past_year';
}

/**
 * Asserts that the AI invoked the web_search tool.
 *
 * @param result - The message service result
 * @throws Error if web_search was not called
 */
export function assertWebSearchCalled(result: SendMessageResult): void {
  if (!result.searchResults || result.searchResults.length === 0) {
    const fullResponse = result.aiMessage.content;
    
    console.error('\n  [Web Search] ========================================');
    console.error('  [Web Search] AI did not call web_search tool');
    console.error('  [Web Search] ========================================');
    console.error(`  [Web Search] Full AI Response:\n${fullResponse}`);
    console.error('  [Web Search] ========================================');
    console.error('  [Web Search] This may indicate:');
    console.error('    - Model chose not to use the tool (behavior variation)');
    console.error('    - Model is asking clarifying questions');
    console.error('    - Model thinks it has sufficient knowledge');
    console.error('    - Tool calling configuration issue');
    console.error('  [Web Search] ========================================\n');
    
    throw new Error(
      `Expected web_search tool to be called, but result.searchResults is undefined or empty.\n\n` +
      `AI Response:\n${fullResponse}\n\n` +
      `This may indicate the AI chose not to use the tool despite the query requiring current information. ` +
      `The AI may be asking questions, providing a general answer, or experiencing tool calling issues.`
    );
  }

  expect(result.searchResults).toBeDefined();
  expect(result.searchResults).not.toBeNull();
  expect(Array.isArray(result.searchResults)).toBe(true);
  expect(result.searchResults!.length).toBeGreaterThan(0);

  // Log search query for debugging
  if (result.searchResults && result.searchResults.length > 0) {
    console.log(`  [Web Search] Query: "${result.searchResults[0].query}"`);
  }
}

/**
 * Asserts that the AI did NOT invoke the web_search tool.
 *
 * @param result - The message service result
 * @throws Error if web_search was called when it shouldn't have been
 */
export function assertNoWebSearchCalled(result: SendMessageResult): void {
  const hasSearchResults = result.searchResults && result.searchResults.length > 0;

  if (hasSearchResults) {
    const queries = result.searchResults!.map(s => s.query).join(', ');
    throw new Error(
      `Expected no web search, but found ${result.searchResults!.length} search(es): ${queries}`
    );
  }

  expect(hasSearchResults).toBeFalsy();
}

/**
 * Asserts that search parameters match expected values.
 *
 * @param result - The message service result
 * @param expectedParams - Expected parameter values (supports jest matchers)
 * @throws Error if parameters don't match expectations
 */
export function assertSearchParameters(
  result: SendMessageResult,
  expectedParams: Partial<SearchParameters> & {
    query?: string | ReturnType<typeof expect.stringMatching>;
    maxResults?: number | ReturnType<typeof expect.anything>;
    searchType?: string | ReturnType<typeof expect.anything>;
    dateFilter?: string | ReturnType<typeof expect.anything>;
  }
): void {
  assertWebSearchCalled(result);

  const firstSearch = result.searchResults![0];

  // Check query
  if (expectedParams.query !== undefined) {
    try {
      if (typeof expectedParams.query === 'string') {
        expect(firstSearch.query).toBe(expectedParams.query);
      } else {
        // Jest matcher (e.g., expect.stringMatching)
        expect(firstSearch.query).toEqual(expectedParams.query);
      }
    } catch (error) {
      console.error('\n  [Search Parameters] ========================================');
      console.error('  [Search Parameters] Query parameter mismatch');
      console.error('  [Search Parameters] ========================================');
      console.error(`  [Search Parameters] Expected: ${expectedParams.query}`);
      console.error(`  [Search Parameters] Received: "${firstSearch.query}"`);
      console.error(`  [Search Parameters] Full AI Response:\n${result.aiMessage.content}`);
      console.error('  [Search Parameters] ========================================\n');
      throw error;
    }
  }

  // Check maxResults
  if (expectedParams.maxResults !== undefined) {
    const actualMaxResults = (firstSearch as any).maxResults;
    expect(actualMaxResults).toBeDefined();

    if (typeof expectedParams.maxResults === 'number') {
      expect(actualMaxResults).toBe(expectedParams.maxResults);
    } else {
      expect(actualMaxResults).toEqual(expectedParams.maxResults);
    }
  }

  // Check searchType
  if (expectedParams.searchType !== undefined) {
    const actualSearchType = (firstSearch as any).searchType;
    
    try {
      if (!actualSearchType) {
        console.error(`  [Search Parameters] Expected searchType "${expectedParams.searchType}", but it was undefined or missing`);
        console.error(`  [Search Parameters] Full AI Response:\n${result.aiMessage.content}`);
      }
      
      expect(actualSearchType).toBeDefined();

      if (typeof expectedParams.searchType === 'string') {
        if (actualSearchType !== expectedParams.searchType) {
          console.error(`  [Search Parameters] Expected searchType "${expectedParams.searchType}", but got "${actualSearchType}"`);
          console.error(`  [Search Parameters] Full AI Response:\n${result.aiMessage.content}`);
        }
        expect(actualSearchType).toBe(expectedParams.searchType);
      } else {
        expect(actualSearchType).toEqual(expectedParams.searchType);
      }
    } catch (error) {
      console.error('\n  [Search Parameters] ========================================');
      console.error('  [Search Parameters] searchType parameter mismatch');
      console.error('  [Search Parameters] ========================================');
      console.error(`  [Search Parameters] Expected: ${expectedParams.searchType}`);
      console.error(`  [Search Parameters] Received: "${actualSearchType}"`);
      console.error(`  [Search Parameters] Search Query: "${firstSearch.query}"`);
      console.error(`  [Search Parameters] Full AI Response:\n${result.aiMessage.content}`);
      console.error('  [Search Parameters] ========================================\n');
      throw error;
    }
  }

  // Check dateFilter
  if (expectedParams.dateFilter !== undefined) {
    const actualDateFilter = (firstSearch as any).dateFilter;
    
    try {
      if (!actualDateFilter) {
        console.error(`  [Search Parameters] Expected dateFilter "${expectedParams.dateFilter}", but it was undefined or missing`);
        console.error(`  [Search Parameters] Full AI Response:\n${result.aiMessage.content}`);
      }
      
      expect(actualDateFilter).toBeDefined();

      if (typeof expectedParams.dateFilter === 'string') {
        if (actualDateFilter !== expectedParams.dateFilter) {
          console.error(`  [Search Parameters] Expected dateFilter "${expectedParams.dateFilter}", but got "${actualDateFilter}"`);
          console.error(`  [Search Parameters] Full AI Response:\n${result.aiMessage.content}`);
        }
        expect(actualDateFilter).toBe(expectedParams.dateFilter);
      } else {
        expect(actualDateFilter).toEqual(expectedParams.dateFilter);
      }
    } catch (error) {
      console.error('\n  [Search Parameters] ========================================');
      console.error('  [Search Parameters] dateFilter parameter mismatch');
      console.error('  [Search Parameters] ========================================');
      console.error(`  [Search Parameters] Expected: ${expectedParams.dateFilter}`);
      console.error(`  [Search Parameters] Received: "${actualDateFilter}"`);
      console.error(`  [Search Parameters] Search Query: "${firstSearch.query}"`);
      console.error(`  [Search Parameters] Full AI Response:\n${result.aiMessage.content}`);
      console.error('  [Search Parameters] ========================================\n');
      throw error;
    }
  }
}

/**
 * Asserts that search results are cited in the AI's response.
 * Checks for URLs, source names, or other citation indicators.
 *
 * @param result - The message service result
 * @throws Error if results aren't properly cited
 */
export function assertSearchResultsCited(result: SendMessageResult): void {
  assertWebSearchCalled(result);

  const response = result.aiMessage.content.toLowerCase();
  const firstSearch = result.searchResults![0];

  // Check if response contains any search result indicators
  const hasCitations =
    // Check for URLs
    response.includes('http') ||
    // Check for source indicators
    response.includes('source:') ||
    response.includes('according to') ||
    // Check for citation brackets
    response.includes('[') && response.includes(']') ||
    // Check if any result titles appear in response
    (firstSearch.results && firstSearch.results.some(r =>
      response.includes(r.title.toLowerCase().substring(0, 20))
    ));

  if (!hasCitations) {
    const fullResponse = result.aiMessage.content;
    console.error('\n  [Citation Check] ========================================');
    console.error('  [Citation Check] Search results not cited in response');
    console.error('  [Citation Check] ========================================');
    console.error(`  [Citation Check] Search Query: "${firstSearch.query}"`);
    console.error(`  [Citation Check] Number of Results: ${firstSearch.results?.length || 0}`);
    console.error(`  [Citation Check] Full AI Response:\n${fullResponse}`);
    console.error('  [Citation Check] ========================================\n');
    throw new Error(
      `Expected search results to be cited in response, but found no citations.\n\n` +
      `Search Query: "${firstSearch.query}"\n` +
      `Number of Results: ${firstSearch.results?.length || 0}\n\n` +
      `AI Response:\n${fullResponse}\n\n` +
      `Response should include URLs, source names, or other attribution.`
    );
  }

  expect(hasCitations).toBe(true);
}

/**
 * Asserts that search results contain valid URLs.
 *
 * @param result - The message service result
 * @param minResults - Minimum number of results with URLs (default: 1)
 * @throws Error if results don't have valid URLs
 */
export function assertSearchResultsHaveUrls(
  result: SendMessageResult,
  minResults: number = 1
): void {
  assertWebSearchCalled(result);

  const firstSearch = result.searchResults![0];
  expect(firstSearch.results).toBeDefined();
  expect(firstSearch.results.length).toBeGreaterThanOrEqual(minResults);

  const resultsWithUrls = firstSearch.results.filter(r =>
    r.url && r.url.startsWith('http')
  );

  expect(resultsWithUrls.length).toBeGreaterThanOrEqual(minResults);
}

/**
 * Asserts that search results are relevant to the query.
 * Basic check that result snippets contain query terms.
 *
 * @param result - The message service result
 * @param keyTerms - Array of terms that should appear in results
 * @throws Error if results don't seem relevant
 */
export function assertSearchResultsRelevant(
  result: SendMessageResult,
  keyTerms: string[]
): void {
  assertWebSearchCalled(result);

  const firstSearch = result.searchResults![0];
  expect(firstSearch.results).toBeDefined();
  expect(firstSearch.results.length).toBeGreaterThan(0);

  // Check if at least one result contains at least one key term
  const hasRelevantResult = firstSearch.results.some(r => {
    const resultText = (r.title + ' ' + r.snippet).toLowerCase();
    return keyTerms.some(term => resultText.includes(term.toLowerCase()));
  });

  if (!hasRelevantResult) {
    console.error(`  [Relevance Check] Query: "${firstSearch.query}"`);
    console.error(`  [Relevance Check] Key terms: ${keyTerms.join(', ')}`);
    console.error(`  [Relevance Check] Result titles:`,
      firstSearch.results.map(r => r.title).join(', ')
    );
  }

  expect(hasRelevantResult).toBe(true);
}

/**
 * Asserts that multiple searches were performed.
 *
 * @param result - The message service result
 * @param expectedCount - Expected number of searches
 * @throws Error if search count doesn't match
 */
export function assertMultipleSearches(
  result: SendMessageResult,
  expectedCount: number
): void {
  expect(result.searchResults).toBeDefined();
  expect(result.searchResults!.length).toBe(expectedCount);
}
