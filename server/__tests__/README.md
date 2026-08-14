# Testing Guide

This project has two types of tests with different purposes and requirements.

## Unit Tests (Fast, No API Key Needed)

**Location:** `server/__tests__/unit/`

**Purpose:** Test code logic with mocked dependencies. Fast, free, run on every change.

**Run unit tests:**
```bash
npx jest --testPathPatterns=unit
```

**Characteristics:**
- ✅ Fast (< 5 seconds)
- ✅ No API keys required
- ✅ No cost
- ✅ Run in CI/CD

---

## Integration Tests (Slow, Requires API Key)

**Location:** `server/__tests__/integration/`

**Purpose:** Test real API integrations to verify behavior with actual services.

**Requirements:**
- OpenAI API key must be set
- Tests make real API calls (costs money)
- Slower execution time

**Run integration tests:**
```bash
# Set your API key first
export OPENAI_API_KEY=sk-...

# Run integration tests
npx jest --testPathPatterns=integration
```

**Characteristics:**
- ⚠️ Slower (30-60 seconds)
- ⚠️ Requires OPENAI_API_KEY
- ⚠️ Costs money (API usage)
- ⚠️ May fail due to network/rate limits

**What happens without API key:**
Integration tests will fail immediately with a helpful error message:
```
❌ OPENAI_API_KEY environment variable is required for integration tests.

To run integration tests:
  1. Set your OpenAI API key: export OPENAI_API_KEY=sk-...
  2. Run: npx jest --testPathPatterns=integration

To run only fast unit tests (no API key needed):
  npx jest --testPathPatterns=unit
```

---

## Run All Tests

```bash
npx jest
```

This runs both unit and integration tests. Make sure you have the API key set.

---

## Current Test Coverage

### Unit Tests
- ✅ Message sending logic
- ✅ Token counting
- ✅ RAG search and context generation
- ✅ Document generation flow
- ✅ Conversation condensing
- ✅ OpenAI service functions

### Integration Tests
- ✅ OpenAI function calling for document generation (with sufficient context)
- ✅ Two-phase document generation (AI asks questions when context is insufficient)
- ✅ Regular conversation without tool calls

**Note:** Integration tests use the actual production system prompt (`CHAT_SYSTEM_PROMPT`) to ensure realistic behavior testing.
