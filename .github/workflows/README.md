# GitHub Actions Workflows

This directory contains CI/CD workflows for automated testing and building.

## Workflows

### `ci.yml` - Continuous Integration
**Triggers:**
- Push to `main` branch
- Pull requests to `main` branch

**What it does:**
1. Sets up Node.js and PostgreSQL with pgvector extension
2. Installs dependencies
3. Sets up database schema (`npm run db:push`)
4. Seeds core documents from `core-documents/` directory
5. Builds the application (`npm run build`)
6. Runs unit tests (`npm run test:unit`)
7. Uploads test coverage artifacts

**Note:** Type checking is currently disabled due to pre-existing errors in the codebase.

**Purpose:** Ensure code quality on every commit and PR.

---

### `nightly.yml` - Nightly Build & Test
**Triggers:**
- Scheduled: Every night at 2 AM UTC
- Manual: Can be triggered from GitHub Actions UI

**What it does:**
1. Sets up Node.js and PostgreSQL with pgvector extension
2. Installs dependencies
3. Sets up database schema (`npm run db:push`)
4. Seeds core documents from `core-documents/` directory
5. Builds the application (`npm run build`)
6. Runs unit tests (`npm run test:unit`)
7. Optionally runs integration tests (manual trigger only)
8. Uploads test results and coverage
9. Creates a GitHub issue if the nightly build fails

**Purpose:** Catch issues that develop over time, test against latest dependencies.

---

## Environment Variables & Secrets

### Required Secrets (configure in GitHub repository settings):
- `OPENAI_API_KEY` - OpenAI API key for integration tests (optional for unit tests)
- `TAVILY_API_KEY` - Tavily API key for web search integration tests (optional for unit tests)

### Automatically Configured:
- `DATABASE_URL` - PostgreSQL connection string (configured automatically via GitHub Actions service)
- `SESSION_SECRET` - Test session secret (hardcoded for CI)

---

## Running Workflows Manually

1. Go to the "Actions" tab in GitHub
2. Select the workflow you want to run
3. Click "Run workflow" button
4. Select the branch and click "Run workflow"

---

## Testing Locally

To run the same checks locally:

```bash
# Setup database schema
npm run db:push

# Seed core documents (optional - happens automatically on first server run)
npx tsx scripts/seed-core-docs.ts

# Type checking (currently has errors)
npm run check

# Build
npm run build

# Unit tests (run in CI)
npm run test:unit

# Integration tests (requires API keys)
npm run test:integration

# Evaluation tests (requires API keys, expensive)
npm run test:eval

# All tests (local development only - includes eval tests which are NOT run in CI)
npm run test:all
```

---

## Notes

- **Database seeding**: CI automatically seeds core documents from `core-documents/` using minimal fake embeddings (zero-cost)
- **Unit tests** run quickly and use mocked dependencies
- **Integration tests** make real API calls and cost money - only run manually
- **Eval tests** are expensive and not included in CI/CD - run manually for evaluation purposes
- The nightly workflow creates a GitHub issue if it fails, tagged with `ci` and `nightly-failure` labels
- Type checking is disabled in CI due to pre-existing TypeScript errors in the codebase
