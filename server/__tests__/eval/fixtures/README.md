# Eval Test Fixtures

This directory contains pre-computed embeddings for eval tests to eliminate API calls during testing.

## Files

- `queryEmbeddings.json` - Cached embeddings for all test queries
- `generateEmbeddings.mjs` - Script to regenerate embeddings when tests change

## Why Cache Embeddings?

Eval tests make the same embedding API calls every time they run:
- Each test query generates 3 embedding variants
- Embedding API calls take ~3-4 seconds each
- Total: ~21 embedding calls per full test suite

By caching embeddings:
- **Faster**: Eliminates 50-60 seconds of API calls
- **Deterministic**: Same embeddings every run
- **Cost-effective**: No API charges for repeated test runs

## Regenerating Embeddings

When you add new test queries or modify existing ones, just run the tests:

```bash
npm run test:eval
```

That's it! This will:
- Run all eval tests
- Use cached embeddings for known queries (fast, no API calls)
- Generate embeddings via OpenAI API for new queries (cache miss → fallback to real API)
- Save all embeddings to `queryEmbeddings.json` after tests complete

### How It Works

**Automatic caching:**
- **Cache HIT**: Query already in `queryEmbeddings.json` → use cached embedding (no API call)
- **Cache MISS**: Query not in cache → call OpenAI API → generate embedding → save to cache
- **After tests**: Jest's globalTeardown saves all embeddings (both cached and newly generated) to `queryEmbeddings.json`

**Example flow:**
```
Before test run:
  queryEmbeddings.json: {"existing query": [0.1, 0.2, ...]}

During test run:
  - "existing query" → Cache HIT → use cached embedding
  - "new query" → Cache MISS → call OpenAI API → generate embedding

After test run:
  queryEmbeddings.json: {
    "existing query": [0.1, 0.2, ...],
    "new query": [0.3, 0.4, ...]  ← automatically saved
  }
```

### Benefits

- **Single step**: Just run `npm run test:eval` - no separate generation script needed
- **Automatic**: Cache misses automatically generate and save embeddings
- **Incremental**: Only generates embeddings for new queries via API
- **Team-friendly**: Commit `queryEmbeddings.json` and teammates get all embeddings cached
- **Zero maintenance**: Everything happens automatically during test runs

## Format

`queryEmbeddings.json` structure:
```json
{
  "Hello, can you hear me?": [0.123, -0.456, ...],  // 1536-dimensional embedding vector
  "hello can you hear me": [0.234, -0.567, ...],
  "another query": [0.345, -0.678, ...]
}
```

- **Key**: Query string
- **Value**: 1536-dimensional embedding vector
- All embeddings are automatically generated and saved during test runs
