# MegaSynapse

An AI advisor for early-stage founders: a chat interface backed by a retrieval system over a curated
corpus of startup and fundraising material, plus automated generation of standard startup documents.

Built 2025 for a startup that wound down in December 2025. Published as a work sample. I was the sole
engineer on this codebase.

---

## Why this repo is worth a look

The interesting part is the retrieval pipeline. "RAG" usually means one vector similarity search and
a prompt. This does considerably more, because naive similarity search kept surfacing plausible but
unhelpful chunks.

**Retrieval runs as a staged pipeline** ([`server/services/ragService.ts`](server/services/ragService.ts)):

1. **Query expansion** — the user's question is rewritten into 3 variants
   ([`queryPreprocessor.ts`](server/services/queryPreprocessor.ts)) so that retrieval is not hostage to
   the phrasing of a single query.
2. **Parallel dense + sparse retrieval** — semantic search over pgvector embeddings runs alongside
   BM25 lexical search ([`bm25Search.ts`](server/services/bm25Search.ts), k₁=1.2, b=0.75). Dense search
   catches paraphrase; lexical search catches exact terms, names, and numbers that embeddings blur.
3. **Reciprocal rank fusion** — the two ranked lists are merged by RRF
   ([`rrfFusion.ts`](server/services/rrfFusion.ts)) rather than by score normalization, which is
   fragile across retrievers with incomparable score distributions.
4. **Cross-encoder reranking** — the top 20 candidates are rescored by a cross-encoder
   ([`crossEncoder.ts`](server/services/crossEncoder.ts)). Expensive per pair, so it only sees a
   shortlist.
5. **MMR diversification** — final selection maximizes marginal relevance at λ=0.7
   ([`mmrDiversity.ts`](server/services/mmrDiversity.ts)), trading some relevance for coverage so the
   context window is not filled with five paraphrases of the same passage.

**Split-source retrieval.** Curated reference material and the user's own uploaded documents compete
in the same ranking but are allocated reserved slots at both the retrieval and final stages
([`shared/searchConfig.ts`](shared/searchConfig.ts)). Without this, one source reliably starved the
other. All tuning constants live in that one file, shared by the runtime and the test suite, so
retrieval behavior cannot drift between them.

**Ingestion** ([`server/services/`](server/services/)) syncs from Google Drive with incremental change
detection and a scheduler ([`driveChanges.ts`](server/services/driveChanges.ts),
[`driveSyncScheduler.ts`](server/services/driveSyncScheduler.ts)), parses markdown structurally rather
than by character count ([`chunkParser.ts`](server/services/chunkParser.ts)), and embeds through an
asynchronous job queue ([`embeddingJobService.ts`](server/services/embeddingJobService.ts)) so large
documents do not block requests.

**Retrieval quality is measured, not assumed.** Eight evaluation suites
([`server/__tests__/eval/`](server/__tests__/eval/)) exercise the pipeline against live models —
semantic search, split-source allocation, document RAG, web search, cross-conversation recall, and
tool-calling quality for document generation. Each suite carries custom assertion helpers, fixtures,
and a documented per-run API cost, and they run on a separate command from the unit suite so that
expensive evals stay opt-in. Tuning a retrieval pipeline without this is guesswork.

**PR review automation** ([`resolve_pr_comments.py`](resolve_pr_comments.py),
[`git_scripts/`](git_scripts/)) fetches review threads and resolves them through GitHub's GraphQL API —
part of an agentic development loop used to build this project.

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind, shadcn/ui + Radix, TanStack Query, Wouter |
| Backend | Express, TypeScript, dependency-injected service container |
| Database | Neon serverless PostgreSQL + pgvector, Drizzle ORM |
| AI | OpenAI (chat + embeddings), Transformers.js cross-encoder, tiktoken, Tavily web search |
| Observability | LangSmith tracing |
| Auth & billing | Passport (Google OAuth 2.0, OIDC, local), Stripe |
| Testing | Jest across server, client, and frontend configs; 53 test suites |
| CI | GitHub Actions, with a pgvector Postgres service container for integration tests |

## What is not included

The reference corpus (`core-documents/`) is omitted. It consisted of third-party publications
converted to a retrieval-optimized format, which was appropriate as private product data but is not
mine to redistribute. [`scripts/seed-core-docs.ts`](scripts/seed-core-docs.ts) is included and shows
the ingestion format; supply your own documents to run it.

Development screenshots and scratch files (`attached_assets/`) are also omitted — they were already
gitignored.

## Running it locally

Requires Node 18+, a [Neon](https://neon.tech) account, an OpenAI API key, and Google Cloud OAuth
credentials.

```bash
npm install
cp .env.example .env          # fill in your own credentials

# Create a Neon project and enable pgvector
npm install -g neonctl && neonctl auth
neonctl projects create --name megasynapse-dev --region-id aws-us-east-2
psql "<connection-string>" -c "CREATE EXTENSION IF NOT EXISTS vector;"

npm run db:push               # push schema
npm run dev                   # http://localhost:5000
```

```bash
npm run test:unit             # fast, fully mocked
npm run test:integration      # real API calls
npm run test:eval             # model evaluations — costs real money per run
npm run test:all
```

See [`docs/`](docs/) for profiling and Stripe webhook testing notes,
[`server/__tests__/eval/EvalsReadme.md`](server/__tests__/eval/EvalsReadme.md) for the evaluation
suite, and [`replit.md`](replit.md) for a fuller architecture write-up.

## License

None. This repository is published as a work sample; all rights are reserved, and no license to use,
modify, or redistribute is granted.
