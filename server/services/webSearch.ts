/**
 * Web Search Service
 * 
 * Provides web search functionality using Tavily API.
 * Handles mapping of our search parameters to Tavily's API format.
 */

import { tavily } from '@tavily/core';
import type { SearchResult } from './aiChatService';
import { logger } from '../utils/logger';

export interface WebSearchOptions {
  maxResults?: number;
  searchType?: 'general' | 'news' | 'academic';
  dateFilter?: 'past_day' | 'past_week' | 'past_month' | 'past_year';
}

/**
 * Execute a web search using Tavily API
 * 
 * @param query - The search query
 * @param options - Search options (maxResults, searchType, dateFilter)
 * @returns Array of search results
 */
export async function executeWebSearch(
  query: string,
  options?: WebSearchOptions
): Promise<SearchResult[]> {
  const apiKey = process.env.TAVILY_API_KEY;
  
  if (!apiKey) {
    logger.warn('[Web Search] TAVILY_API_KEY not set, skipping search');
    return [];
  }

  try {
    const client = tavily({ apiKey });
    
    // Map our parameters to Tavily API
    // Tavily SDK expects: search(query: string, options: TavilySearchOptions)
    const tavilyOptions: any = {
      maxResults: options?.maxResults || 5,
      searchDepth: 'basic', // or 'advanced' for deeper search
    };

    // Map searchType to Tavily's topic parameter or domain filtering
    if (options?.searchType === 'news') {
      tavilyOptions.topic = 'news';
    } else if (options?.searchType === 'academic') {
      // For academic searches, use domain filtering
      tavilyOptions.includeDomains = ['.edu', '.org', '.gov'];
    }
    // 'general' doesn't need topic set (defaults to general)

    // Map dateFilter to Tavily's days parameter
    if (options?.dateFilter) {
      const daysMap: Record<string, number> = {
        past_day: 1,
        past_week: 7,
        past_month: 30,
        past_year: 365,
      };
      tavilyOptions.days = daysMap[options.dateFilter];
    }

    logger.info(`[Web Search] Executing search: "${query}"`, {
      maxResults: tavilyOptions.maxResults,
      searchType: options?.searchType,
      dateFilter: options?.dateFilter,
    });

    // Tavily SDK expects query as first parameter, options as second
    const response = await client.search(query, tavilyOptions);

    // Transform Tavily response to our SearchResult format
    const results: SearchResult[] = (response.results || []).map((result: any) => ({
      title: result.title || '',
      url: result.url || '',
      snippet: result.content || result.snippet || '',
      source: result.source || undefined,
      publishedDate: result.published_date || undefined,
    }));

    logger.info(`[Web Search] Found ${results.length} results for query: "${query}"`);

    return results;
  } catch (error) {
    logger.error('[Web Search] Error executing search:', error);
    // Return empty results on error rather than crashing
    return [];
  }
}

