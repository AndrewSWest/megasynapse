# MegaSynapse

## Overview
MegaSynapse is an AI-powered web application designed to assist entrepreneurs throughout their startup journey. It offers an interactive chat interface and automated document generation, leveraging OpenAI's GPT capabilities and Google Drive integration. The platform helps startups create, manage, and maintain essential business documents while providing context-aware advice. It supports 15 standard startup documents, including business plans, pitch decks, and market research. The platform's business vision is to streamline the startup creation process, offering a comprehensive tool that reduces administrative burden and provides intelligent guidance, thereby enhancing market potential for new ventures.

## User Preferences
Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture
- **Framework**: React with TypeScript, using Vite.
- **UI Components**: Shadcn/ui with Radix UI primitives.
- **Styling**: Tailwind CSS with custom design tokens, supporting light and dark modes.
- **State Management**: TanStack Query (React Query) for server state and API caching, ensuring optimized subscription refreshes.
- **Routing**: Wouter for client-side routing.
- **Layout**: Three-column responsive design with collapsible sidebars.
- **Key Features**: Account management page, subscription alert banners (free trial ending, auto-renewal off, payment failed), and one-time free trial prevention.

### Backend Architecture
- **Runtime**: Node.js with Express.js.
- **Language**: TypeScript.
- **API Design**: RESTful endpoints.
- **Database ORM**: Drizzle ORM for type-safe operations.
- **Authentication**: Replit-specific OAuth with session management.
- **Modular Architecture**: Three-layer pattern (Routes -> Controllers -> Services).
- **Security**: Multi-layer defense for dev-only code protection, preventing execution in production.
- **Subscription System**: Full Stripe integration for managing pricing tiers, trials, and customer portals, with robust webhook handling and idempotency.

### Data Storage Solutions
- **Primary Database**: PostgreSQL with Neon serverless connection pooling.
- **Session Storage**: PostgreSQL-backed session store.
- **Schema Management**: Drizzle Kit for migrations.
- **Data Models**: Users, conversations, messages, documents, and associations with fields for Google Drive sync state, document content status, and trial usage.

### Authentication and Authorization
- **Multi-Environment Auth Strategy**: Config-based authentication with backend as single source of truth (Google OAuth for production/Replit, auto-login for local development).
- **Session Management**: Server-side sessions stored in PostgreSQL.
- **Access Control**: Route-level authentication middleware.
- **User Context**: Session-based user identification.
- **Login Idempotency**: Prevents re-authentication for already logged-in users.

### AI Integration
- **OpenAI Integration**: GPT-5 model for chat and document generation.
- **Token Management**: Automatic token counting, conversation condensing, and context system with pinned documents prioritization.
- **Document Generation**: Two-phase system for document creation, including AI-driven question generation and intelligent amendment of existing documents.

### Token Usage Limits System
- **Tier-Based Limits**: Trialing $4, Basic $20, Premium $100, Elite $1000, Complimentary $20.
- **Pricing Service**: In-memory cache with database persistence for OpenAI model pricing in micro-dollars per 1M tokens.
- **Usage Tracking**: Per-user usage periods aligned with Stripe billing cycles, tracking prompt tokens, completion tokens, and cached tokens.
- **Cost Calculation**: Supports OpenAI's prompt caching with 50% discount on cached tokens.
- **Rollover System**: Unused tokens roll over to the next billing period, capped at 2x the base tier limit.
- **Limit Enforcement**: Pre-request check blocks AI calls when budget exhausted, returning 402 response with upgrade prompt.
- **80% Usage Warning**: Dismissible orange banner appears when usage reaches 80%, persisted per billing period via localStorage.
- **Billing Period Reset**: Stripe webhooks (invoice.payment_succeeded, subscription.updated) trigger usage period resets with rollover calculation.
- **Complimentary Users**: Virtual subscription for @megasynapse.com employees with $20 budget (not stored in database).
- **Account Display**: Usage progress bar, token breakdown, rollover details, and remaining budget shown on account page.

### Google Drive Sync System
- **OAuth Scope**: Limited to `drive.file`.
- **Incremental Sync**: Changes API with `startPageToken`.
- **Three-Tier Sync Strategy**: Push notifications (webhooks), active user polling, inactive user polling.
- **Error Handling**: Exponential backoff, HTTP 410 handling with auto-resync, OAuth reconnect flow, and smart error notification.
- **Content Sync**: Automatic fetching and local storage of document content.
- **Embedding Pipeline**: Automatic embedding generation on document link/update for RAG search.
- **Background Services**: `DriveSyncScheduler` and `DriveChanges` for managing sync operations.
- **Robustness**: Idempotent `unlinkDocument` and `retryUploadDocument` with content validation and status preservation.

### RAG (Retrieval-Augmented Generation) Architecture
- **Document Pool**: All linked documents participate in semantic search.
- **Pinned Document Guarantee**: Pinned documents receive 100% inclusion in AI context with priority.
- **Token Budget**: 8000 tokens total (60% for pinned, 40% for semantic search).
- **Context Formatting**: Clearly labeled pinned and semantic search results.
- **Hybrid Search**: Combines guaranteed pinned context with semantic similarity search.

## External Dependencies

### Core Services
- **OpenAI API**: GPT-5 model.
- **Google Drive API**: Document management.
- **Neon Database**: Serverless PostgreSQL hosting.
- **Stripe API**: Payment processing and subscription management.

### Development and Deployment
- **Replit Platform**: Hosting and development environment.
- **Vite Build System**: Frontend builds.
- **Drizzle Kit**: Database schema management.

### UI and Styling
- **Shadcn/ui**: Component library.
- **Radix UI**: Accessible primitive components.
- **Tailwind CSS**: Utility-first CSS framework.
- **Lucide React**: Icon library.

### State and Data Management
- **TanStack Query**: Server state management.
- **React Hook Form**: Form management.
- **Zod**: Runtime type validation.