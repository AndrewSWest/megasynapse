# Web Search Tool - Implementation Notes

## Overview
BDD-style tests have been created for the web search tool feature. These tests document the desired behavior and will guide implementation (TDD approach).

## Files Created

### 1. `webSearchEval.test.ts` (8 test scenarios)
Comprehensive BDD tests covering:
- ✅ Basic web search invocation (market data queries)
- ✅ Date-sensitive queries with `dateFilter` parameter
- ✅ Academic/research queries with `searchType` selection
- ✅ Known information (negative test - should NOT search)
- ✅ Multiple searches in one conversation
- ✅ Citation quality in responses
- ✅ Complex queries with appropriate `maxResults`
- ✅ Recent events with strict date filters

### 2. `webSearchAssertions.ts`
Assertion helper functions:
- `assertWebSearchCalled()` - Verify tool was invoked
- `assertNoWebSearchCalled()` - Verify tool was NOT invoked
- `assertSearchParameters()` - Verify search params are appropriate
- `assertSearchResultsCited()` - Verify results are cited in response
- `assertSearchResultsHaveUrls()` - Verify URLs are present
- `assertSearchResultsRelevant()` - Verify results match query
- `assertMultipleSearches()` - Verify count of searches

### 3. Updated `EvalsReadme.md`
- Added documentation for webSearchEval
- Listed test scenarios and cost estimates
- Added to "Run Specific Eval" commands

### 4. Updated `aiChatService.ts`
- Added `SearchResult` interface
- Added `SearchExecution` interface
- Added `searchResults?` field to `SendMessageResult`

## Test Status

**Current State**: ❌ Tests will FAIL (expected - TDD approach)

**Why they fail**:
1. `web_search` tool not defined in `openaiChatModel.ts`
2. Tool execution logic not implemented in `aiChatService.ts`
3. No web search service/API integration
4. `searchResults` field not populated in responses

**This is intentional** - tests document desired behavior before implementation.

## Tool Specification

Based on the tests, the `web_search` tool should have:

### Parameters
```typescript
{
  query: string;                    // Required - the search query
  maxResults?: number;              // Optional - limit results (default 3-5)
  searchType?: 'general' | 'news' | 'academic';  // Optional - domain
  dateFilter?: 'past_day' | 'past_week' | 'past_month' | 'past_year';  // Optional
}
```

### Return Type
```typescript
SearchResult[] = {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  publishedDate?: string;
}[]
```

## Implementation Roadmap

### Phase 1: Tool Definition
**File**: `server/adapters/providers/openaiChatModel.ts`

Add `web_search` tool to the tools array (similar to `generate_document`):
```typescript
{
  type: "function",
  function: {
    name: "web_search",
    description: "Search the web for current information, statistics, or recent events...",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "..." },
        maxResults: { type: "number", description: "..." },
        searchType: { type: "string", enum: ["general", "news", "academic"] },
        dateFilter: { type: "string", enum: ["past_day", "past_week", ...] }
      },
      required: ["query"]
    }
  }
}
```

### Phase 2: Search Service
**File**: `server/services/webSearch.ts` (new file)

Create search service with:
```typescript
export async function executeWebSearch(
  query: string,
  options?: {
    maxResults?: number;
    searchType?: string;
    dateFilter?: string;
  }
): Promise<SearchResult[]>
```

**Implementation options**:
- Mock/hardcoded responses (for testing architecture)
- Perplexity API
- Tavily API
- SerpAPI/Google
- Brave Search API

### Phase 3: Tool Execution
**File**: `server/services/aiChatService.ts`

Add tool call handling (similar to `generate_document`):
```typescript
// After line 193 (after document generation)
if (aiResponse.toolCalls && aiResponse.toolCalls.length > 0) {
  for (const toolCall of aiResponse.toolCalls) {
    if (toolCall.function.name === 'web_search') {
      const args = JSON.parse(toolCall.function.arguments);
      const results = await executeWebSearch(
        args.query,
        {
          maxResults: args.maxResults,
          searchType: args.searchType,
          dateFilter: args.dateFilter
        }
      );

      // Store search results
      if (!searchResults) searchResults = [];
      searchResults.push({
        query: args.query,
        results,
        maxResults: args.maxResults,
        searchType: args.searchType,
        dateFilter: args.dateFilter
      });
    }
  }
}

// Add to return value
return {
  // ... existing fields
  searchResults: searchResults.length > 0 ? searchResults : undefined,
};
```

### Phase 4: Result Incorporation (Advanced)
**Optional enhancement** - Feed search results back to AI:

Currently the architecture is "fire-and-forget" (like document generation). For better results, consider:

1. Send tool results back to AI in a second request
2. Let AI synthesize search results into response
3. This matches OpenAI's recommended pattern

**Trade-off**: More complex, slower, but more accurate

## Test Scenarios Explained

### 1. Market Data (Basic Search)
```
User: "How many homeowners are there in the USA?"
Expected: web_search called with relevant query
Why: Current statistical data not in training
```

### 2. Recent News (Date Filter)
```
User: "What are the latest developments in AI coding assistants in 2025?"
Expected: dateFilter='past_month', searchType='news'
Why: User wants very recent information
```

### 3. Academic Research (Search Type)
```
User: "What does recent research say about remote work effectiveness?"
Expected: searchType='academic'
Why: User wants scholarly/research sources
```

### 4. Known Information (Negative Test)
```
User: "What is JavaScript and what is it used for?"
Expected: NO web_search call
Why: AI knows this from training data
```

### 5. Multiple Searches
```
User 1: "What is the current population of Tokyo?"
User 2: "What is the GDP of Japan in 2024?"
Expected: Two separate searches, both logged
Why: Tests multiple tool calls in conversation
```

### 6. Citation Quality
```
Any search query
Expected: Response includes URLs, source names, attribution
Why: Search results must be properly cited
```

### 7. Complex Query (Max Results)
```
User: "Compare startup ecosystems in SF vs Austin in 2024"
Expected: maxResults >= 5
Why: Complex comparison needs more sources
```

### 8. Recent Events (Strict Date)
```
User: "What major tech announcements happened in the past month?"
Expected: dateFilter='past_month', searchType='news'
Why: Very recent, specific time window
```

## Running Tests

### Run Web Search Evals Only
```bash
npm test -- webSearchEval
```

### Expected Output (Before Implementation)
```
FAIL server/__tests__/eval/webSearchEval.test.ts
  Web Search Tool: Information Retrieval
    ✗ Then the AI should invoke web_search with appropriate query
    ✗ Then the AI should use dateFilter parameter
    ... (all tests fail)
```

### Expected Output (After Implementation)
```
PASS server/__tests__/eval/webSearchEval.test.ts
  Web Search Tool: Information Retrieval
    ✓ Then the AI should invoke web_search with appropriate query (5234ms)
    ✓ Then the AI should use dateFilter parameter (4891ms)
    ... (all tests pass)
```

## Cost Estimates

- Per test: ~$0.03-0.08 (includes OpenAI + potential search API costs)
- Full suite (8 tests): ~$0.30-0.60
- Consider: Search APIs may have separate costs

## Next Steps

1. **Choose search provider** - Mock, Perplexity, Tavily, SerpAPI, etc.
2. **Implement tool definition** - Add to openaiChatModel.ts
3. **Create search service** - Implement executeWebSearch()
4. **Add tool execution** - Update aiChatService.ts
5. **Run tests** - Should pass after full implementation
6. **Iterate** - Adjust based on test results

## Questions to Consider

- **Search provider**: Which API to use? Mock for testing?
- **Cost control**: How to limit search API calls?
- **Caching**: Should search results be cached?
- **Feedback loop**: Should results go back to AI for synthesis?
- **Rate limiting**: How to handle API rate limits?
- **Error handling**: What if search fails?

## References

- OpenAI Function Calling: https://platform.openai.com/docs/guides/function-calling
- BDD Testing: https://en.wikipedia.org/wiki/Behavior-driven_development
- TDD: https://en.wikipedia.org/wiki/Test-driven_development
