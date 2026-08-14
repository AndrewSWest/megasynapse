# Evaluation Tests (Evals)

## What are Evals?

Evaluation tests (evals) are **behavior-focused tests** that verify AI system quality using **real API calls** to OpenAI. Unlike unit tests that mock responses and test code logic, evals test actual AI behavior, response quality, and system integration.

## Purpose

Evals answer questions like:
- Does the AI generate relevant, high-quality responses?
- Does the RAG system retrieve the right context?
- Does the AI correctly assess when it needs more information?
- Are AI-generated documents useful and accurate?
- Does tool calling work as expected?

## How Evals Differ from Unit Tests

| Aspect | Unit Tests | Evals |
|--------|-----------|-------|
| **What they test** | Code logic | AI behavior |
| **API calls** | Mocked | Real (OpenAI, database) |
| **Speed** | Fast (milliseconds) | Slower (seconds) |
| **Determinism** | Fully deterministic | May vary slightly |
| **Cost** | Free | ~$0.01-0.05 per eval |
| **Purpose** | Verify code correctness | Verify AI quality |
| **Run frequency** | Every commit | Before releases, periodically |

## When to Write an Eval

Write an eval when you need to test:

### ✅ Do Write Evals For:
- **AI response quality** - Is the response relevant and helpful?
- **Context usage** - Does the AI properly use RAG context?
- **Decision-making** - Does the AI correctly decide when to ask for more info?
- **Document quality** - Are generated documents useful?
- **Tool use** - Does the AI correctly call tools/functions?
- **Regression testing** - Ensure quality doesn't degrade over time
- **Model comparison** - Compare GPT-5 vs GPT-4o performance

### ❌ Don't Write Evals For:
- **Pure logic** - Use unit tests instead
- **Error handling** - Use unit tests with mocks
- **Data transformations** - Use unit tests
- **HTTP routing** - Use unit tests or integration tests

## Running Evals

### Run All Evals
```bash
NODE_ENV=test CROSS_ENCODER_ENABLED=false npx jest server/__tests__/eval --testTimeout=60000
```

### Run Specific Eval
```bash
NODE_ENV=test CROSS_ENCODER_ENABLED=false npx jest --testNamePattern=minimalEval server/__tests__/eval --testTimeout=60000
NODE_ENV=test CROSS_ENCODER_ENABLED=false npx jest --testNamePattern=createDocEval server/__tests__/eval --testTimeout=60000
NODE_ENV=test CROSS_ENCODER_ENABLED=false npx jest --testNamePattern=webSearchEval server/__tests__/eval --testTimeout=60000
NODE_ENV=test CROSS_ENCODER_ENABLED=false npx jest --testNamePattern=newChatRecallEval server/__tests__/eval --testTimeout=60000
```

### Run with Verbose Output
```bash
NODE_ENV=test CROSS_ENCODER_ENABLED=false npx jest server/__tests__/eval --testTimeout=60000 --verbose
```

## Cost Considerations

Evals make real API calls to OpenAI, which costs money:

- **Single eval**: ~$0.01-0.05 (depending on tokens used)
- **Full eval suite**: ~$0.10-0.50
- **Monthly eval runs**: Budget ~$5-20/month

**Best practices:**
- Run evals before major releases
- Don't run on every commit (too expensive)
- Use unit tests for frequent testing
- Consider setting up a dedicated eval budget

## Environment Requirements

Evals require the following environment variables:

```bash
OPENAI_API_KEY=<your-key>      # Required for AI calls
DATABASE_URL=<neon-url>         # Required for data storage
```

If these aren't set, evals will be skipped with a warning.

## Writing a New Eval

### 1. Create the Test File

Create a new file in `server/__tests__/eval/`:

```typescript
// server/__tests__/eval/myNewEval.test.ts
import { sendMessage } from '../../services/messageService';
import { createEvalDeps, cleanupConversation } from './helpers/evalSetup';

describe('My New Eval - Testing X', () => {
  const deps = createEvalDeps();

  test('should do something meaningful', async () => {
    // Arrange: Set up test data
    const conversation = await deps.storage.createConversation({
      userId: 'eval-test-user',
      title: 'Test Conversation',
    });

    // Act: Call the service
    const result = await sendMessage({
      userId: 'eval-test-user',
      conversationId: conversation.id,
      content: 'Your test message',
    }, deps);

    // Assert: Check AI behavior
    expect(result.aiMessage.content).toBeTruthy();
    expect(result.aiMessage.content).toContain('expected keyword');

    // Cleanup
    await cleanupConversation(conversation.id);
  }, 30000); // 30s timeout for API call
});
```

### 2. Use Helper Functions

Available helpers in `./helpers/`:

- **`createEvalDeps()`** - Initialize real adapters (OpenAI, storage)
- **`cleanupConversation(id)`** - Delete test conversation
- **`assertValidMessage(msg)`** - Verify message structure
- **`assertTokenCounts(result)`** - Verify token tracking

### 3. Write Good Assertions

Focus on **behavior**, not exact text:

```typescript
// ❌ Bad - too brittle
expect(result.content).toBe('Hello! How can I help you today?');

// ✅ Good - tests behavior
expect(result.content.toLowerCase()).toContain('help');
expect(result.content.length).toBeGreaterThan(10);
```

### 4. Set Appropriate Timeouts

API calls take time. Set realistic timeouts:

```typescript
test('my eval', async () => {
  // ...
}, 30000); // 30 seconds for OpenAI API call
```

## Best Practices

### 1. Keep Evals Focused
Each eval should test **one specific behavior**:

```typescript
// ✅ Good - focused
test('should detect insufficient context for business plan', async () => {...});
test('should generate business plan with sufficient context', async () => {...});

// ❌ Bad - testing too much
test('should handle all document generation scenarios', async () => {...});
```

### 2. Clean Up Test Data
Always clean up after your eval:

```typescript
test('my eval', async () => {
  const conversation = await deps.storage.createConversation({...});

  try {
    // ... test code ...
  } finally {
    await cleanupConversation(conversation.id); // Always cleanup
  }
});
```

### 3. Use Descriptive Test Names
Test names should explain what behavior is being tested:

```typescript
// ✅ Good
test('should retrieve relevant RAG context for product questions', ...)
test('should ask clarifying questions when context is insufficient', ...)

// ❌ Bad
test('test 1', ...)
test('it works', ...)
```

### 4. Avoid Flaky Tests
AI responses may vary slightly. Test behavior, not exact wording:

```typescript
// ✅ Robust
expect(response.needsMoreInfo).toBe(true);
expect(response.questions.length).toBeGreaterThanOrEqual(3);

// ❌ Flaky
expect(response.questions[0]).toBe('What is your target market?');
```

## Current Evals

### minimalEval.test.ts
**Purpose**: Verify basic LLM connectivity

Tests:
- Can successfully call OpenAI API
- Receives valid response structure
- Token counting works
- Response is relevant to prompt

### createDocEval.test.ts
**Purpose**: Test document generation tool calling

Tests:
- AI correctly invokes generate_document tool
- Document type selection is appropriate
- Generated documents are substantial and well-formed
- Tool calling works with sufficient context
- Ambiguous requests don't generate documents

**Cost**: ~$0.02-0.05 per test

### webSearchEval.test.ts
**Purpose**: Test web search tool calling and information retrieval

Tests:
- AI invokes web_search for current/unknown information
- Search parameters (query, dateFilter, searchType) are appropriate
- AI does NOT search for known information
- Multiple searches work in one conversation
- Search results are cited in responses
- Complex queries use appropriate maxResults

**Cost**: ~$0.03-0.08 per test

**Key scenarios:**
- Market data queries (e.g., "How many homeowners in USA?")
- Recent news (dateFilter: past_month, searchType: news)
- Academic research (searchType: academic)
- Known information (should NOT trigger search)
- Multi-turn conversations with multiple searches

### newChatRecallEval.test.ts
**Purpose**: Test that the agent can recall and use context from previously generated documents when starting a NEW conversation

Tests:
- Agent understands implicit references like "my business" in a new conversation
- Agent retrieves and uses explicitly referenced documents like "my ICP" in a new conversation
- Agent handles mixed implicit and explicit references in the same new conversation
- RAG system correctly retrieves relevant documents across conversation boundaries

**Cost**: ~$0.15-0.25 per run (includes embedding generation + chat completions)

**Key scenarios:**
- Implicit reference: User asks "How should I market my business?" without explicitly naming the business
- Explicit reference: User asks "What does my ICP say about target customers?"
- Mixed references: User mixes implicit ("my business") and explicit ("my ICP", "my roadmap") references in one conversation

## Future Eval Ideas

Potential evals to add as the system grows:

- **RAG Accuracy Eval** - Measure retrieval precision/recall
- **Citation Quality Eval** - Verify citations are accurate
- **Multi-turn Conversation Eval** - Test conversation coherence
- **Tool Use Eval** - Verify AI correctly calls tools
- **Model Comparison Eval** - Compare GPT-5 vs GPT-4o
- **Response Time Eval** - Track latency trends
- **Quality Scoring Eval** - Use LLM-as-judge for quality metrics

## Troubleshooting

### "OPENAI_API_KEY required for evals"
Set your OpenAI API key in `.env`:
```bash
OPENAI_API_KEY=sk-...
```

### "DATABASE_URL required for evals"
Evals need a database. Set `DATABASE_URL` in `.env`.

### Eval times out
Increase the timeout in the test:
```typescript
test('my eval', async () => {...}, 60000); // 60 seconds
```

### Too expensive
- Run fewer evals
- Use cheaper model (gpt-4o-mini) in evals
- Run evals less frequently

## Questions?

For questions about:
- **Writing evals**: See examples in this directory
- **Eval failures**: Check test output and OpenAI API logs
- **Cost**: Review OpenAI usage dashboard

---

**Remember**: Evals are about AI quality, not code correctness. They complement unit tests, not replace them.
