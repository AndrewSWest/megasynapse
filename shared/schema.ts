import { sql } from 'drizzle-orm';
import {
  index,
  jsonb,
  pgTable,
  timestamp,
  varchar,
  text,
  boolean,
  integer,
  serial,
  vector,
  unique,
  uniqueIndex,
  check,
  real,
} from "drizzle-orm/pg-core";
import { relations } from 'drizzle-orm';
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Session storage table.
// (IMPORTANT) This table is mandatory for Replit Auth, don't drop it.
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// User storage table (provider-agnostic).
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").unique().notNull(),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Auth providers table - links users to OAuth providers (Google, GitHub, etc.)
export const authProviders = pgTable("auth_providers", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: varchar("provider").notNull(), // 'google', 'github', 'email', etc.
  providerUserId: varchar("provider_user_id").notNull(), // Their ID from that provider
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  scope: text("scope"), // Comma-separated scopes granted
  // Drive-specific sync state (only for Google provider with Drive scope)
  driveStartPageToken: varchar("drive_start_page_token"),
  driveWatchChannelId: varchar("drive_watch_channel_id"),
  driveWatchExpiration: timestamp("drive_watch_expiration"),
  lastDriveSyncAt: timestamp("last_drive_sync_at"),
  lastSyncError: text("last_sync_error"),
  lastSyncErrorAt: timestamp("last_sync_error_at"),
  consecutiveSyncFailures: integer("consecutive_sync_failures").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  // One auth provider record per user per provider
  unique("uq_auth_provider_user").on(table.userId, table.provider),
  // Quick lookup by provider's user ID
  index("idx_auth_provider_user_id").on(table.providerUserId),
  // Quick lookup for webhook channel IDs
  index("idx_auth_provider_watch_channel").on(table.driveWatchChannelId),
]);

// Subscriptions table - minimal local storage, Stripe is source of truth
export const subscriptions = pgTable("subscriptions", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }).unique(),
  stripeCustomerId: varchar("stripe_customer_id").notNull(),
  stripeSubscriptionId: varchar("stripe_subscription_id"),
  planTier: varchar("plan_tier", { enum: ["basic", "premium", "elite"] }).notNull(),
  billingPeriod: varchar("billing_period", { enum: ["monthly", "annual"] }).notNull().default("monthly"),
  status: varchar("status", { enum: ["trialing", "active", "canceled", "past_due", "unpaid", "incomplete"] }).notNull().default("active"),
  currentPeriodEnd: timestamp("current_period_end"),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false), // True if auto-renewal is turned off
  hasUsedTrial: boolean("has_used_trial").default(false), // True if user has ever had a trial (prevents second trial)
  complimentary: boolean("complimentary").default(false), // True for company employees with free access
  discountCodeType: varchar("discount_code_type"), // From Stripe coupon metadata
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_subscriptions_user_id").on(table.userId),
  index("idx_subscriptions_stripe_customer").on(table.stripeCustomerId),
  index("idx_subscriptions_stripe_subscription").on(table.stripeSubscriptionId),
  index("idx_subscriptions_status").on(table.status),
  index("idx_subscriptions_plan_tier").on(table.planTier),
]);

// Processed Stripe webhook events - for idempotency/replay protection
export const stripeEvents = pgTable("stripe_events", {
  id: varchar("id").primaryKey(), // Stripe event ID (e.g., evt_xxx)
  type: varchar("type").notNull(), // Event type (e.g., checkout.session.completed)
  processedAt: timestamp("processed_at").defaultNow().notNull(),
}, (table) => [
  index("idx_stripe_events_type").on(table.type),
  index("idx_stripe_events_processed_at").on(table.processedAt),
]);

export const conversations = pgTable("conversations", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title").notNull(),
  tokenCount: integer("token_count").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  role: varchar("role", { enum: ["user", "assistant", "system"] }).notNull(),
  content: text("content").notNull(),
  tokenCount: integer("token_count").default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const documents = pgTable("documents", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }), // Nullable for system documents
  type: varchar("type").notNull(), // 'market-research', 'pitch-deck', etc.
  title: varchar("title").notNull(),
  status: varchar("status", { enum: ["not_generated", "generated", "linked", "upload_failed"] }).default("not_generated"),
  isSystemDocument: boolean("is_system_document").default(false), // For core reference docs
  filePath: varchar("file_path"), // Path to source file for system documents
  fileHash: varchar("file_hash"), // Hash to detect file changes
  googleDocId: varchar("google_doc_id"),
  googleDocUrl: varchar("google_doc_url"),
  driveRevisionId: varchar("drive_revision_id"), // Google Drive revision ID for change detection
  content: text("content"), // Document content for RAG (fetched from Google Drive)
  tokenCount: integer("token_count").default(0),
  lastSyncedAt: timestamp("last_synced_at"), // Last time content was fetched from Drive
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_documents_user_id").on(table.userId),
  index("idx_documents_google_doc_id").on(table.googleDocId),
  index("idx_documents_system").on(table.isSystemDocument),
  index("idx_documents_file_path").on(table.filePath),
]);

export const documentConversations = pgTable("document_conversations", {
  id: serial("id").primaryKey(),
  documentId: integer("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
  conversationId: integer("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow(),
});

// Document chunks and embeddings for RAG
export const documentChunks = pgTable("document_chunks", {
  id: serial("id").primaryKey(),
  documentId: integer("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
  chunkIndex: integer("chunk_index").notNull(), // Position in document
  content: text("content").notNull(), // The actual text chunk
  metadata: jsonb("metadata"), // Headers, page numbers, etc.
  tokenCount: integer("token_count").default(0),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_document_chunks_doc_id").on(table.documentId),
  index("idx_document_chunks_doc_chunk").on(table.documentId, table.chunkIndex),
  // Ensure unique chunk indices per document
  unique("uq_document_chunks_doc_chunk").on(table.documentId, table.chunkIndex),
]);

// Document embeddings (supports fresh/stale dual storage)
export const documentEmbeddings = pgTable("document_embeddings", {
  id: serial("id").primaryKey(),
  chunkId: integer("chunk_id").notNull().references(() => documentChunks.id, { onDelete: "cascade" }),
  embedding: vector("embedding", { dimensions: 1536 }), // OpenAI text-embedding-3-small dimensions
  model: varchar("model").notNull().default("text-embedding-3-small"), // OpenAI model used - must be 1536-dimensional
  isFresh: boolean("is_fresh").notNull().default(true), // true = current, false = stale
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_embeddings_chunk_id").on(table.chunkId),
  index("idx_embeddings_fresh").on(table.isFresh),
  index("idx_embeddings_model").on(table.model),
  // Vector similarity index for efficient RAG queries
  index("idx_embeddings_vector_cosine").using("hnsw", table.embedding.op("vector_cosine_ops")),
  // Ensure only one fresh embedding per chunk/model combination
  uniqueIndex("uq_embeddings_fresh").on(table.chunkId, table.model).where(sql`is_fresh = true`),
  // Constraint: Only allow 1536-dimensional models to prevent dimension mismatches
  check("chk_embeddings_model_dimension", sql`model IN ('text-embedding-3-small')`),
]);

// Background job queue for embedding processing
export const embeddingJobs = pgTable("embedding_jobs", {
  id: serial("id").primaryKey(),
  documentId: integer("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }), // Nullable for system documents
  status: varchar("status", { enum: ["pending", "processing", "completed", "failed"] }).notNull().default("pending"),
  trigger: varchar("trigger", { enum: ["new_document", "document_updated", "external_import", "manual_retry"] }).notNull(),
  // Job concurrency control fields
  lockedBy: varchar("locked_by"), // Worker ID that claimed this job
  lockedAt: timestamp("locked_at"), // When job was claimed
  leaseUntil: timestamp("lease_until"), // Job lease expiration
  scheduledAt: timestamp("scheduled_at").defaultNow(), // When job should run
  errorMessage: text("error_message"), // For failed jobs
  retryCount: integer("retry_count").default(0),
  maxRetries: integer("max_retries").default(3),
  processingStartedAt: timestamp("processing_started_at"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_embedding_jobs_status").on(table.status),
  index("idx_embedding_jobs_user_id").on(table.userId),
  index("idx_embedding_jobs_document_id").on(table.documentId),
  index("idx_embedding_jobs_scheduled").on(table.scheduledAt),
  index("idx_embedding_jobs_lease").on(table.leaseUntil),
  // Composite index for efficient worker polling
  index("idx_embedding_jobs_status_scheduled").on(table.status, table.scheduledAt),
  // Prevent duplicate active jobs for the same document
  uniqueIndex("uq_embedding_jobs_active").on(table.documentId).where(sql`status IN ('pending', 'processing')`),
]);

// Document embedding status tracking
export const documentEmbeddingStatus = pgTable("document_embedding_status", {
  id: serial("id").primaryKey(),
  documentId: integer("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }).unique(),
  status: varchar("status", { enum: ["not_embedded", "embedding", "up_to_date", "needs_update", "failed", "access_denied"] }).notNull().default("not_embedded"),
  lastEmbeddedAt: timestamp("last_embedded_at"),
  lastContentHash: varchar("last_content_hash"), // To detect content changes
  chunkCount: integer("chunk_count").default(0),
  embeddingCount: integer("embedding_count").default(0),
  errorMessage: text("error_message"), // Latest error if any
  retryAfter: timestamp("retry_after"), // For rate limiting/backoff
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("idx_doc_embedding_status_status").on(table.status),
  index("idx_doc_embedding_status_doc_id").on(table.documentId),
]);

// Token pricing configuration for OpenAI models
export const tokenPricing = pgTable("token_pricing", {
  id: serial("id").primaryKey(),
  model: varchar("model").notNull(), // e.g., 'gpt-4o', 'gpt-5', 'text-embedding-3-small'
  inputPricePer1M: integer("input_price_per_1m").notNull(), // Price in micro-dollars per 1M tokens
  outputPricePer1M: integer("output_price_per_1m").notNull(), // Price in micro-dollars per 1M tokens
  cachedInputPricePer1M: integer("cached_input_price_per_1m").notNull(), // Cached input price (50% discount)
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  unique("uq_token_pricing_model").on(table.model),
]);

// Usage periods for tracking user token usage per billing period
export const usagePeriods = pgTable("usage_periods", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  baseLimitCentsUsd: real("base_limit_cents_usd").notNull(), // Base tier limit before rollover
  rolloverCentsUsd: real("rollover_cents_usd").default(0), // Rolled over from previous period
  limitCentsUsd: real("limit_cents_usd").notNull(), // Total limit = base + rollover (capped at 2x base)
  promptTokensUsed: integer("prompt_tokens_used").default(0),
  completionTokensUsed: integer("completion_tokens_used").default(0),
  cachedTokensUsed: integer("cached_tokens_used").default(0),
  costCentsUsed: real("cost_cents_used").default(0), // Actual cost incurred in cents (supports fractional)
  status: varchar("status", { enum: ["active", "closed", "limit_reached"] }).notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("idx_usage_periods_user_id").on(table.userId),
  index("idx_usage_periods_status").on(table.status),
  index("idx_usage_periods_user_status").on(table.userId, table.status),
]);

// Relations
export const usersRelations = relations(users, ({ many, one }) => ({
  conversations: many(conversations),
  documents: many(documents),
  subscription: one(subscriptions),
  usagePeriods: many(usagePeriods),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  user: one(users, {
    fields: [subscriptions.userId],
    references: [users.id],
  }),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  user: one(users, {
    fields: [conversations.userId],
    references: [users.id],
  }),
  messages: many(messages),
  documentConversations: many(documentConversations),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  user: one(users, {
    fields: [documents.userId],
    references: [users.id],
  }),
  documentConversations: many(documentConversations),
  chunks: many(documentChunks),
  embeddingJobs: many(embeddingJobs),
  embeddingStatus: one(documentEmbeddingStatus),
}));

export const documentChunksRelations = relations(documentChunks, ({ one, many }) => ({
  document: one(documents, {
    fields: [documentChunks.documentId],
    references: [documents.id],
  }),
  embeddings: many(documentEmbeddings),
}));

export const documentEmbeddingsRelations = relations(documentEmbeddings, ({ one }) => ({
  chunk: one(documentChunks, {
    fields: [documentEmbeddings.chunkId],
    references: [documentChunks.id],
  }),
}));

export const embeddingJobsRelations = relations(embeddingJobs, ({ one }) => ({
  document: one(documents, {
    fields: [embeddingJobs.documentId],
    references: [documents.id],
  }),
  user: one(users, {
    fields: [embeddingJobs.userId],
    references: [users.id],
  }),
}));

export const documentEmbeddingStatusRelations = relations(documentEmbeddingStatus, ({ one }) => ({
  document: one(documents, {
    fields: [documentEmbeddingStatus.documentId],
    references: [documents.id],
  }),
}));

export const documentConversationsRelations = relations(documentConversations, ({ one }) => ({
  document: one(documents, {
    fields: [documentConversations.documentId],
    references: [documents.id],
  }),
  conversation: one(conversations, {
    fields: [documentConversations.conversationId],
    references: [conversations.id],
  }),
}));

export const usagePeriodsRelations = relations(usagePeriods, ({ one }) => ({
  user: one(users, {
    fields: [usagePeriods.userId],
    references: [users.id],
  }),
}));

// Insert schemas
export const insertConversationSchema = createInsertSchema(conversations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertMessageSchema = createInsertSchema(messages).omit({
  id: true,
  createdAt: true,
});

export const insertDocumentSchema = createInsertSchema(documents).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertDocumentChunkSchema = createInsertSchema(documentChunks).omit({
  id: true,
  createdAt: true,
});

export const insertDocumentEmbeddingSchema = createInsertSchema(documentEmbeddings).omit({
  id: true,
  createdAt: true,
});

export const insertEmbeddingJobSchema = createInsertSchema(embeddingJobs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertDocumentEmbeddingStatusSchema = createInsertSchema(documentEmbeddingStatus).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertAuthProviderSchema = createInsertSchema(authProviders).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertSubscriptionSchema = createInsertSchema(subscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertTokenPricingSchema = createInsertSchema(tokenPricing).omit({
  id: true,
  updatedAt: true,
});

export const insertUsagePeriodSchema = createInsertSchema(usagePeriods).omit({
  id: true,
  createdAt: true,
});

// Types
export type UpsertUser = typeof users.$inferInsert;
// User type with API-added fields for Google Drive connection status
export type User = typeof users.$inferSelect & {
  googleAccessToken?: string | null; // Added by API based on auth_providers table
};
export type AuthProvider = typeof authProviders.$inferSelect;
export type InsertAuthProvider = z.infer<typeof insertAuthProviderSchema>;
export type Subscription = typeof subscriptions.$inferSelect;
export type InsertSubscription = z.infer<typeof insertSubscriptionSchema>;
export type Conversation = typeof conversations.$inferSelect;
export type InsertConversation = z.infer<typeof insertConversationSchema>;
export type Message = typeof messages.$inferSelect;
export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type Document = typeof documents.$inferSelect;
export type InsertDocument = z.infer<typeof insertDocumentSchema>;
export type DocumentChunk = typeof documentChunks.$inferSelect;
export type InsertDocumentChunk = z.infer<typeof insertDocumentChunkSchema>;
export type DocumentEmbedding = typeof documentEmbeddings.$inferSelect;
export type InsertDocumentEmbedding = z.infer<typeof insertDocumentEmbeddingSchema>;
export type EmbeddingJob = typeof embeddingJobs.$inferSelect;
export type InsertEmbeddingJob = z.infer<typeof insertEmbeddingJobSchema>;
export type DocumentEmbeddingStatus = typeof documentEmbeddingStatus.$inferSelect;
export type InsertDocumentEmbeddingStatus = z.infer<typeof insertDocumentEmbeddingStatusSchema>;
export type TokenPricing = typeof tokenPricing.$inferSelect;
export type InsertTokenPricing = z.infer<typeof insertTokenPricingSchema>;
export type UsagePeriod = typeof usagePeriods.$inferSelect;
export type InsertUsagePeriod = z.infer<typeof insertUsagePeriodSchema>;
