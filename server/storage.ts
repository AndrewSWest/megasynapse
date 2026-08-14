import {
  users,
  authProviders,
  subscriptions,
  stripeEvents,
  conversations,
  messages,
  documents,
  documentConversations,
  embeddingJobs,
  documentChunks,
  documentEmbeddings,
  documentEmbeddingStatus,
  tokenPricing,
  usagePeriods,
  type User,
  type UpsertUser,
  type AuthProvider,
  type InsertAuthProvider,
  type Subscription,
  type InsertSubscription,
  type Conversation,
  type InsertConversation,
  type Message,
  type InsertMessage,
  type Document,
  type InsertDocument,
  type EmbeddingJob,
  type InsertEmbeddingJob,
  type DocumentChunk,
  type InsertDocumentChunk,
  type DocumentEmbedding,
  type InsertDocumentEmbedding,
  type DocumentEmbeddingStatus,
  type InsertDocumentEmbeddingStatus,
  type TokenPricing,
  type InsertTokenPricing,
  type UsagePeriod,
  type InsertUsagePeriod,
} from "@shared/schema";
import { db } from "./db";
import { eq, desc, and, or, lt, sql, isNull, inArray } from "drizzle-orm";

// Interface for storage operations
export interface IStorage {
  // User operations
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getAllUsers(): Promise<User[]>;
  upsertUser(user: UpsertUser): Promise<User>;
  updateUser(userId: string, updates: Partial<User>): Promise<User>;
  
  // Auth provider operations
  getAuthProvider(userId: string, provider: string): Promise<AuthProvider | undefined>;
  getAuthProviderByProviderUserId(provider: string, providerUserId: string): Promise<AuthProvider | undefined>;
  upsertAuthProvider(authProvider: InsertAuthProvider): Promise<AuthProvider>;
  updateAuthProvider(userId: string, provider: string, updates: Partial<AuthProvider>): Promise<AuthProvider>;
  getUserByDriveWatchChannelId(channelId: string): Promise<{ user: User; authProvider: AuthProvider } | undefined>;
  
  // Conversation operations
  getUserConversations(userId: string): Promise<Conversation[]>;
  getConversation(id: number): Promise<Conversation | undefined>;
  createConversation(conversation: InsertConversation): Promise<Conversation>;
  updateConversationTokens(id: number, tokenCount: number): Promise<void>;
  deleteConversation(id: number): Promise<void>;
  
  // Message operations
  getConversationMessages(conversationId: number): Promise<Message[]>;
  createMessage(message: InsertMessage): Promise<Message>;
  
  // Document operations
  getUserDocuments(userId: string): Promise<Document[]>;
  getDocument(id: number): Promise<Document | undefined>;
  getDocumentByType(userId: string, type: string): Promise<Document | undefined>;
  createDocument(document: InsertDocument): Promise<Document>;
  updateDocument(id: number, updates: Partial<Document>): Promise<Document>;
  deleteDocument(id: number): Promise<void>;
  getStaleDocuments(limit: number): Promise<Array<{ id: number; googleDocId: string; userId: string }>>;
  
  // Document-Conversation associations
  linkDocumentToConversation(documentId: number, conversationId: number): Promise<void>;
  
  // Embedding job operations
  createEmbeddingJob(job: InsertEmbeddingJob): Promise<EmbeddingJob>;
  claimNextJob(workerId: string, leaseMinutes?: number): Promise<EmbeddingJob | undefined>;
  updateJobStatus(jobId: number, status: string, updates?: Partial<EmbeddingJob>): Promise<void>;
  retryFailedJob(jobId: number): Promise<void>;
  getJobsForDocument(documentId: number): Promise<EmbeddingJob[]>;
  getEmbeddingJob(jobId: number): Promise<EmbeddingJob | undefined>;
  
  // Document chunk operations
  createDocumentChunks(chunks: InsertDocumentChunk[]): Promise<DocumentChunk[]>;
  getDocumentChunks(documentId: number): Promise<DocumentChunk[]>;
  getDocumentChunkById(chunkId: number): Promise<DocumentChunk | null>;
  deleteDocumentChunks(documentId: number): Promise<void>;
  
  // Document embedding operations
  createDocumentEmbeddings(embeddings: InsertDocumentEmbedding[]): Promise<DocumentEmbedding[]>;
  markEmbeddingsStale(chunkIds: number[]): Promise<void>;
  getDocumentEmbeddings(documentId: number, onlyFresh?: boolean): Promise<DocumentEmbedding[]>;
  
  // Document embedding status operations
  upsertDocumentEmbeddingStatus(status: InsertDocumentEmbeddingStatus): Promise<DocumentEmbeddingStatus>;
  getDocumentEmbeddingStatus(documentId: number): Promise<DocumentEmbeddingStatus | undefined>;
  updateDocumentEmbeddingStatus(documentId: number, updates: Partial<DocumentEmbeddingStatus>): Promise<void>;
  
  // RAG semantic search operations
  searchSimilarChunks(
    userId: string,
    queryEmbedding: number[],
    options: {
      limit?: number;
      similarityThreshold?: number;
      documentIds?: number[];
      preferFresh?: boolean;
    }
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>>;

  // Split search methods for guaranteed results from both sources
  searchCoreDocuments(
    queryEmbedding: number[],
    options?: {
      limit?: number;
      similarityThreshold?: number;
      preferFresh?: boolean;
    }
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>>;

  searchUserDocuments(
    userId: string,
    queryEmbedding: number[],
    options?: {
      limit?: number;
      similarityThreshold?: number;
      documentIds?: number[];
      preferFresh?: boolean;
    }
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>>;

  getUserEmbeddingStats(userId: string): Promise<{
    totalDocuments: number;
    embeddedDocuments: number;
    totalChunks: number;
    freshEmbeddings: number;
    staleEmbeddings: number;
  }>;
  
  // Subscription operations
  getSubscription(userId: string): Promise<Subscription | undefined>;
  getSubscriptionByStripeCustomerId(stripeCustomerId: string): Promise<Subscription | undefined>;
  getSubscriptionByStripeSubscriptionId(stripeSubscriptionId: string): Promise<Subscription | undefined>;
  createSubscription(subscription: InsertSubscription): Promise<Subscription>;
  updateSubscription(userId: string, updates: Partial<Subscription>): Promise<Subscription>;
  upsertSubscription(subscription: InsertSubscription): Promise<Subscription>;
  deleteSubscription(userId: string): Promise<void>;
  countActivePremiumSubscriptions(): Promise<number>;
  
  // Stripe event idempotency operations
  isStripeEventProcessed(eventId: string): Promise<boolean>;
  markStripeEventProcessed(eventId: string, eventType: string): Promise<void>;
  cleanupOldStripeEvents(retentionDays: number): Promise<number>;
  
  // Token pricing operations
  getTokenPricing(model: string): Promise<TokenPricing | undefined>;
  getAllTokenPricing(): Promise<TokenPricing[]>;
  upsertTokenPricing(data: InsertTokenPricing): Promise<TokenPricing>;
  
  // Usage period operations
  getActiveUsagePeriod(userId: string): Promise<UsagePeriod | undefined>;
  getLastClosedUsagePeriod(userId: string): Promise<UsagePeriod | undefined>;
  createUsagePeriod(data: InsertUsagePeriod): Promise<UsagePeriod>;
  updateUsagePeriodUsage(
    periodId: number,
    promptTokens: number,
    completionTokens: number,
    cachedTokens: number,
    costCents: number
  ): Promise<UsagePeriod>;
  closeUsagePeriod(periodId: number, status?: "closed" | "limit_reached"): Promise<UsagePeriod>;
}

export class DatabaseStorage implements IStorage {
  // User operations
  // (IMPORTANT) these user operations are mandatory for Replit Auth.

  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getAllUsers(): Promise<User[]> {
    return await db.select().from(users);
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    const [user] = await db
      .insert(users)
      .values(userData)
      .onConflictDoUpdate({
        target: users.id,
        set: {
          ...userData,
          updatedAt: new Date(),
        },
      })
      .returning();
    return user;
  }

  async updateUser(userId: string, updates: Partial<User>): Promise<User> {
    const [updatedUser] = await db
      .update(users)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return updatedUser;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    // Case-insensitive email lookup to handle Stripe emails with different casing
    const [user] = await db
      .select()
      .from(users)
      .where(sql`LOWER(${users.email}) = LOWER(${email})`);
    return user;
  }

  // Auth provider operations
  async getAuthProvider(userId: string, provider: string): Promise<AuthProvider | undefined> {
    const [authProvider] = await db
      .select()
      .from(authProviders)
      .where(and(eq(authProviders.userId, userId), eq(authProviders.provider, provider)));
    return authProvider;
  }

  async getAuthProviderByProviderUserId(provider: string, providerUserId: string): Promise<AuthProvider | undefined> {
    const [authProvider] = await db
      .select()
      .from(authProviders)
      .where(and(eq(authProviders.provider, provider), eq(authProviders.providerUserId, providerUserId)));
    return authProvider;
  }

  async upsertAuthProvider(authProviderData: InsertAuthProvider): Promise<AuthProvider> {
    const [authProvider] = await db
      .insert(authProviders)
      .values(authProviderData)
      .onConflictDoUpdate({
        target: [authProviders.userId, authProviders.provider],
        set: {
          ...authProviderData,
          updatedAt: new Date(),
        },
      })
      .returning();
    return authProvider;
  }

  async updateAuthProvider(userId: string, provider: string, updates: Partial<AuthProvider>): Promise<AuthProvider> {
    const [updatedAuthProvider] = await db
      .update(authProviders)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(authProviders.userId, userId), eq(authProviders.provider, provider)))
      .returning();
    return updatedAuthProvider;
  }

  async getUserByDriveWatchChannelId(channelId: string): Promise<{ user: User; authProvider: AuthProvider } | undefined> {
    const result = await db
      .select()
      .from(authProviders)
      .innerJoin(users, eq(authProviders.userId, users.id))
      .where(eq(authProviders.driveWatchChannelId, channelId))
      .limit(1);
    
    if (result.length === 0) return undefined;
    
    return {
      user: result[0].users,
      authProvider: result[0].auth_providers,
    };
  }

  // Conversation operations
  async getUserConversations(userId: string): Promise<Conversation[]> {
    return await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, userId))
      .orderBy(desc(conversations.updatedAt));
  }

  async getConversation(id: number): Promise<Conversation | undefined> {
    const [conversation] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, id));
    return conversation;
  }

  async createConversation(conversation: InsertConversation): Promise<Conversation> {
    const [newConversation] = await db
      .insert(conversations)
      .values(conversation)
      .returning();
    return newConversation;
  }

  async updateConversationTokens(id: number, tokenCount: number): Promise<void> {
    await db
      .update(conversations)
      .set({ tokenCount, updatedAt: new Date() })
      .where(eq(conversations.id, id));
  }

  async updateConversation(id: number, updates: Partial<Conversation>): Promise<Conversation> {
    const [updatedConversation] = await db
      .update(conversations)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(conversations.id, id))
      .returning();
    return updatedConversation;
  }

  async deleteConversation(id: number): Promise<void> {
    await db.delete(conversations).where(eq(conversations.id, id));
  }

  // Message operations
  async getConversationMessages(conversationId: number): Promise<Message[]> {
    return await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(messages.createdAt);
  }

  async createMessage(message: InsertMessage): Promise<Message> {
    const [newMessage] = await db
      .insert(messages)
      .values(message)
      .returning();
    return newMessage;
  }

  // Document operations
  async getUserDocuments(userId: string): Promise<Document[]> {
    return await db
      .select()
      .from(documents)
      .where(eq(documents.userId, userId))
      .orderBy(documents.type);
  }

  async getDocument(id: number): Promise<Document | undefined> {
    const [document] = await db
      .select()
      .from(documents)
      .where(eq(documents.id, id));
    return document;
  }

  async getDocumentByType(userId: string, type: string): Promise<Document | undefined> {
    const [document] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.userId, userId), eq(documents.type, type)));
    return document;
  }

  async createDocument(document: InsertDocument): Promise<Document> {
    const [newDocument] = await db
      .insert(documents)
      .values(document)
      .returning();
    return newDocument;
  }

  async updateDocument(id: number, updates: Partial<Document>): Promise<Document> {
    const [updatedDocument] = await db
      .update(documents)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(documents.id, id))
      .returning();
    return updatedDocument;
  }

  async deleteDocument(id: number): Promise<void> {
    await db.delete(documents).where(eq(documents.id, id));
  }

  // System document operations
  async getSystemDocumentByPath(filePath: string): Promise<Document | undefined> {
    const [document] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.isSystemDocument, true), eq(documents.filePath, filePath)));
    return document;
  }

  async getSystemDocuments(): Promise<Document[]> {
    return await db
      .select()
      .from(documents)
      .where(eq(documents.isSystemDocument, true))
      .orderBy(documents.createdAt);
  }

  async getCoreDocumentStats(): Promise<{
    totalDocuments: number;
    documentsWithEmbeddings: number;
    pendingJobs: number;
  }> {
    // Get total system documents
    const totalDocsResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(documents)
      .where(eq(documents.isSystemDocument, true));
    
    // Get documents with embeddings
    const docsWithEmbeddingsResult = await db
      .select({ count: sql<number>`count(distinct ${documents.id})` })
      .from(documents)
      .innerJoin(documentChunks, eq(documentChunks.documentId, documents.id))
      .innerJoin(documentEmbeddings, and(
        eq(documentEmbeddings.chunkId, documentChunks.id),
        eq(documentEmbeddings.isFresh, true)
      ))
      .where(eq(documents.isSystemDocument, true));

    // Get pending embedding jobs for system documents
    const pendingJobsResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(embeddingJobs)
      .innerJoin(documents, eq(documents.id, embeddingJobs.documentId))
      .where(and(
        eq(documents.isSystemDocument, true),
        sql`${embeddingJobs.status} IN ('pending', 'processing')`
      ));

    return {
      totalDocuments: totalDocsResult[0]?.count || 0,
      documentsWithEmbeddings: docsWithEmbeddingsResult[0]?.count || 0,
      pendingJobs: pendingJobsResult[0]?.count || 0,
    };
  }

  // RAG semantic search that includes both user and system documents
  async searchSimilarChunksIncludingSystem(
    userId: string, 
    queryEmbedding: number[], 
    options: {
      limit?: number;
      similarityThreshold?: number;
      documentIds?: number[];
      preferFresh?: boolean;
    } = {}
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>> {
    const {
      limit = 10,
      similarityThreshold = 0.7,
      documentIds,
      preferFresh = true,
    } = options;

    const embeddingVector = `[${queryEmbedding.join(',')}]`;
    
    // Build conditions for both user and system documents
    const conditions = [
      sql`1 - (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) >= ${similarityThreshold}`,
    ];

    // User documents OR system documents
    conditions.push(
      or(
        eq(documents.userId, userId),      // User's documents
        eq(documents.isSystemDocument, true) // System documents
      )!
    );

    // Optional: specific document IDs
    if (documentIds && documentIds.length > 0) {
      conditions.push(sql`${documents.id} = ANY(${documentIds})`);
    }

    // Optional: prefer fresh embeddings
    if (preferFresh) {
      conditions.push(eq(documentEmbeddings.isFresh, true));
    }

    const results = await db
      .select({
        // Chunk data
        chunkId: documentChunks.id,
        chunkIndex: documentChunks.chunkIndex,
        chunkContent: documentChunks.content,
        chunkMetadata: documentChunks.metadata,
        chunkTokenCount: documentChunks.tokenCount,
        chunkCreatedAt: documentChunks.createdAt,
        
        // Document data
        docId: documents.id,
        docUserId: documents.userId,
        docType: documents.type,
        docTitle: documents.title,
        docStatus: documents.status,
        docIsSystemDocument: documents.isSystemDocument,
        docFilePath: documents.filePath,
        docFileHash: documents.fileHash,
        docGoogleDocId: documents.googleDocId,
        docGoogleDocUrl: documents.googleDocUrl,
        docDriveRevisionId: documents.driveRevisionId,
        docContent: documents.content,
        docTokenCount: documents.tokenCount,
        docLastSyncedAt: documents.lastSyncedAt,
        docCreatedAt: documents.createdAt,
        docUpdatedAt: documents.updatedAt,
        
        // Embedding data
        embeddingId: documentEmbeddings.id,
        embedding: documentEmbeddings.embedding,
        embeddingModel: documentEmbeddings.model,
        embeddingIsFresh: documentEmbeddings.isFresh,
        embeddingCreatedAt: documentEmbeddings.createdAt,
        
        // Similarity score (1 - cosine distance = cosine similarity)
        similarity: sql<number>`1 - (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector)`,
      })
      .from(documentEmbeddings)
      .innerJoin(documentChunks, eq(documentEmbeddings.chunkId, documentChunks.id))
      .innerJoin(documents, eq(documentChunks.documentId, documents.id))
      .where(and(...conditions))
      .orderBy(sql`${documentEmbeddings.embedding} <=> ${embeddingVector}::vector`)
      .limit(limit);

    // Transform results to match expected interface
    return results.map(row => ({
      chunk: {
        id: row.chunkId,
        documentId: row.docId,
        chunkIndex: row.chunkIndex,
        content: row.chunkContent,
        metadata: row.chunkMetadata,
        tokenCount: row.chunkTokenCount,
        createdAt: row.chunkCreatedAt,
      },
      document: {
        id: row.docId,
        userId: row.docUserId,
        type: row.docType,
        title: row.docTitle,
        status: row.docStatus,
        isSystemDocument: row.docIsSystemDocument,
        filePath: row.docFilePath,
        fileHash: row.docFileHash,
        googleDocId: row.docGoogleDocId,
        googleDocUrl: row.docGoogleDocUrl,
        driveRevisionId: row.docDriveRevisionId,
        content: row.docContent,
        tokenCount: row.docTokenCount,
        lastSyncedAt: row.docLastSyncedAt,
        createdAt: row.docCreatedAt,
        updatedAt: row.docUpdatedAt,
      },
      embedding: {
        id: row.embeddingId,
        chunkId: row.chunkId,
        embedding: row.embedding,
        model: row.embeddingModel,
        isFresh: row.embeddingIsFresh,
        createdAt: row.embeddingCreatedAt,
      },
      similarity: row.similarity,
    }));
  }

  // Search ONLY core/system documents (for split search)
  async searchCoreDocuments(
    queryEmbedding: number[],
    options: {
      limit?: number;
      similarityThreshold?: number;
      preferFresh?: boolean;
    } = {}
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>> {
    const {
      limit = 50,
      similarityThreshold = 0.0,
      preferFresh = true,
    } = options;

    const embeddingVector = `[${queryEmbedding.join(',')}]`;

    // Handle NaN when comparing with zero-vector embeddings (CI uses MinimalEmbeddingModel)
    // NaN is the only value where x != x, so we use CASE to detect and replace it with 0
    const conditions = [
      sql`CASE WHEN (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) != (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) THEN 0 ELSE 1 - (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) END >= ${similarityThreshold}`,
      eq(documents.isSystemDocument, true), // Only system/core documents
    ];

    if (preferFresh) {
      conditions.push(eq(documentEmbeddings.isFresh, true));
    }

    const results = await db
      .select({
        chunkId: documentChunks.id,
        chunkIndex: documentChunks.chunkIndex,
        chunkContent: documentChunks.content,
        chunkMetadata: documentChunks.metadata,
        chunkTokenCount: documentChunks.tokenCount,
        chunkCreatedAt: documentChunks.createdAt,
        docId: documents.id,
        docUserId: documents.userId,
        docType: documents.type,
        docTitle: documents.title,
        docStatus: documents.status,
        docIsSystemDocument: documents.isSystemDocument,
        docFilePath: documents.filePath,
        docFileHash: documents.fileHash,
        docGoogleDocId: documents.googleDocId,
        docGoogleDocUrl: documents.googleDocUrl,
        docDriveRevisionId: documents.driveRevisionId,
        docContent: documents.content,
        docTokenCount: documents.tokenCount,
        docLastSyncedAt: documents.lastSyncedAt,
        docCreatedAt: documents.createdAt,
        docUpdatedAt: documents.updatedAt,
        embeddingId: documentEmbeddings.id,
        embedding: documentEmbeddings.embedding,
        embeddingModel: documentEmbeddings.model,
        embeddingIsFresh: documentEmbeddings.isFresh,
        embeddingCreatedAt: documentEmbeddings.createdAt,
        // Handle NaN (zero-vector comparisons return NaN, and NaN != NaN)
        similarity: sql<number>`CASE WHEN (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) != (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) THEN 0 ELSE 1 - (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) END`,
      })
      .from(documentEmbeddings)
      .innerJoin(documentChunks, eq(documentEmbeddings.chunkId, documentChunks.id))
      .innerJoin(documents, eq(documentChunks.documentId, documents.id))
      .where(and(...conditions))
      .orderBy(sql`${documentEmbeddings.embedding} <=> ${embeddingVector}::vector`)
      .limit(limit);

    return results.map(row => ({
      chunk: {
        id: row.chunkId,
        documentId: row.docId,
        chunkIndex: row.chunkIndex,
        content: row.chunkContent,
        metadata: row.chunkMetadata,
        tokenCount: row.chunkTokenCount,
        createdAt: row.chunkCreatedAt,
      },
      document: {
        id: row.docId,
        userId: row.docUserId,
        type: row.docType,
        title: row.docTitle,
        status: row.docStatus,
        isSystemDocument: row.docIsSystemDocument,
        filePath: row.docFilePath,
        fileHash: row.docFileHash,
        googleDocId: row.docGoogleDocId,
        googleDocUrl: row.docGoogleDocUrl,
        driveRevisionId: row.docDriveRevisionId,
        content: row.docContent,
        tokenCount: row.docTokenCount,
        lastSyncedAt: row.docLastSyncedAt,
        createdAt: row.docCreatedAt,
        updatedAt: row.docUpdatedAt,
      },
      embedding: {
        id: row.embeddingId,
        chunkId: row.chunkId,
        embedding: row.embedding,
        model: row.embeddingModel,
        isFresh: row.embeddingIsFresh,
        createdAt: row.embeddingCreatedAt,
      },
      similarity: row.similarity,
    }));
  }

  // Search ONLY user documents (for split search)
  async searchUserDocuments(
    userId: string,
    queryEmbedding: number[],
    options: {
      limit?: number;
      similarityThreshold?: number;
      documentIds?: number[];
      preferFresh?: boolean;
    } = {}
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>> {
    const {
      limit = 50,
      similarityThreshold = 0.0,
      documentIds,
      preferFresh = true,
    } = options;

    const embeddingVector = `[${queryEmbedding.join(',')}]`;

    // Handle NaN when comparing with zero-vector embeddings (CI uses MinimalEmbeddingModel)
    // NaN is the only value where x != x, so we use CASE to detect and replace it with 0
    const conditions = [
      sql`CASE WHEN (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) != (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) THEN 0 ELSE 1 - (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) END >= ${similarityThreshold}`,
      eq(documents.userId, userId), // Only this user's documents
      eq(documents.isSystemDocument, false), // Exclude system documents
    ];

    if (documentIds && documentIds.length > 0) {
      conditions.push(sql`${documents.id} = ANY(${documentIds})`);
    }

    if (preferFresh) {
      conditions.push(eq(documentEmbeddings.isFresh, true));
    }

    const results = await db
      .select({
        chunkId: documentChunks.id,
        chunkIndex: documentChunks.chunkIndex,
        chunkContent: documentChunks.content,
        chunkMetadata: documentChunks.metadata,
        chunkTokenCount: documentChunks.tokenCount,
        chunkCreatedAt: documentChunks.createdAt,
        docId: documents.id,
        docUserId: documents.userId,
        docType: documents.type,
        docTitle: documents.title,
        docStatus: documents.status,
        docIsSystemDocument: documents.isSystemDocument,
        docFilePath: documents.filePath,
        docFileHash: documents.fileHash,
        docGoogleDocId: documents.googleDocId,
        docGoogleDocUrl: documents.googleDocUrl,
        docDriveRevisionId: documents.driveRevisionId,
        docContent: documents.content,
        docTokenCount: documents.tokenCount,
        docLastSyncedAt: documents.lastSyncedAt,
        docCreatedAt: documents.createdAt,
        docUpdatedAt: documents.updatedAt,
        embeddingId: documentEmbeddings.id,
        embedding: documentEmbeddings.embedding,
        embeddingModel: documentEmbeddings.model,
        embeddingIsFresh: documentEmbeddings.isFresh,
        embeddingCreatedAt: documentEmbeddings.createdAt,
        // Handle NaN (zero-vector comparisons return NaN, and NaN != NaN)
        similarity: sql<number>`CASE WHEN (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) != (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) THEN 0 ELSE 1 - (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) END`,
      })
      .from(documentEmbeddings)
      .innerJoin(documentChunks, eq(documentEmbeddings.chunkId, documentChunks.id))
      .innerJoin(documents, eq(documentChunks.documentId, documents.id))
      .where(and(...conditions))
      .orderBy(sql`${documentEmbeddings.embedding} <=> ${embeddingVector}::vector`)
      .limit(limit);

    return results.map(row => ({
      chunk: {
        id: row.chunkId,
        documentId: row.docId,
        chunkIndex: row.chunkIndex,
        content: row.chunkContent,
        metadata: row.chunkMetadata,
        tokenCount: row.chunkTokenCount,
        createdAt: row.chunkCreatedAt,
      },
      document: {
        id: row.docId,
        userId: row.docUserId,
        type: row.docType,
        title: row.docTitle,
        status: row.docStatus,
        isSystemDocument: row.docIsSystemDocument,
        filePath: row.docFilePath,
        fileHash: row.docFileHash,
        googleDocId: row.docGoogleDocId,
        googleDocUrl: row.docGoogleDocUrl,
        driveRevisionId: row.docDriveRevisionId,
        content: row.docContent,
        tokenCount: row.docTokenCount,
        lastSyncedAt: row.docLastSyncedAt,
        createdAt: row.docCreatedAt,
        updatedAt: row.docUpdatedAt,
      },
      embedding: {
        id: row.embeddingId,
        chunkId: row.chunkId,
        embedding: row.embedding,
        model: row.embeddingModel,
        isFresh: row.embeddingIsFresh,
        createdAt: row.embeddingCreatedAt,
      },
      similarity: row.similarity,
    }));
  }

  async getStaleDocuments(limit: number): Promise<Array<{ id: number; googleDocId: string; userId: string }>> {
    const results = await db
      .select({
        id: documents.id,
        googleDocId: documents.googleDocId,
        userId: documents.userId,
      })
      .from(documents)
      .where(
        and(
          isNull(documents.lastSyncedAt),
          sql`${documents.googleDocId} IS NOT NULL`,
          sql`${documents.userId} IS NOT NULL`
        )
      )
      .orderBy(documents.updatedAt)
      .limit(limit);

    return results.filter((r): r is { id: number; googleDocId: string; userId: string } => 
      r.googleDocId !== null && r.userId !== null
    );
  }

  // Document-Conversation associations
  async linkDocumentToConversation(documentId: number, conversationId: number): Promise<void> {
    await db
      .insert(documentConversations)
      .values({ documentId, conversationId })
      .onConflictDoNothing();
  }

  // Embedding job operations
  async createEmbeddingJob(job: InsertEmbeddingJob): Promise<EmbeddingJob> {
    const [newJob] = await db
      .insert(embeddingJobs)
      .values(job)
      .returning();
    return newJob;
  }

  async claimNextJob(workerId: string, leaseMinutes: number = 10): Promise<EmbeddingJob | undefined> {
    const leaseUntil = new Date(Date.now() + leaseMinutes * 60 * 1000);
    const now = new Date();
    
    // CRITICAL FIX: Use SELECT FOR UPDATE SKIP LOCKED for atomic single-row claiming
    // This prevents multiple workers from claiming the same job
    return await db.transaction(async (tx) => {
      // Step 1: Reclaim jobs from dead workers (expired leases)
      await tx
        .update(embeddingJobs)
        .set({
          status: "pending",
          lockedBy: null,
          lockedAt: null,
          leaseUntil: null,
          processingStartedAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(embeddingJobs.status, "processing"),
            lt(embeddingJobs.leaseUntil, now)
          )
        );

      // Step 2: Atomically claim exactly ONE job using SELECT FOR UPDATE SKIP LOCKED
      const [jobToClaim] = await tx
        .select()
        .from(embeddingJobs)
        .where(
          and(
            eq(embeddingJobs.status, "pending"),
            lt(embeddingJobs.scheduledAt, now)
          )
        )
        .orderBy(embeddingJobs.scheduledAt)
        .limit(1)
        .for('update', { skipLocked: true });

      if (!jobToClaim) {
        return undefined;
      }

      // Step 3: Update the claimed job
      const [claimedJob] = await tx
        .update(embeddingJobs)
        .set({
          status: "processing",
          lockedBy: workerId,
          lockedAt: now,
          leaseUntil,
          processingStartedAt: now,
          updatedAt: now,
        })
        .where(eq(embeddingJobs.id, jobToClaim.id))
        .returning();

      return claimedJob;
    });
  }

  async updateJobStatus(jobId: number, status: string, updates?: Partial<EmbeddingJob>): Promise<void> {
    const updateData: any = {
      status,
      updatedAt: new Date(),
      ...updates,
    };

    if (status === "completed") {
      updateData.completedAt = new Date();
    }

    await db
      .update(embeddingJobs)
      .set(updateData)
      .where(eq(embeddingJobs.id, jobId));
  }

  async retryFailedJob(jobId: number): Promise<void> {
    await db
      .update(embeddingJobs)
      .set({
        status: "pending",
        lockedBy: null,
        lockedAt: null,
        leaseUntil: null,
        processingStartedAt: null,
        errorMessage: null,
        trigger: "manual_retry",
        scheduledAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(embeddingJobs.id, jobId));
  }

  async getJobsForDocument(documentId: number): Promise<EmbeddingJob[]> {
    return await db
      .select()
      .from(embeddingJobs)
      .where(eq(embeddingJobs.documentId, documentId))
      .orderBy(desc(embeddingJobs.createdAt));
  }

  async getEmbeddingJob(jobId: number): Promise<EmbeddingJob | undefined> {
    const [job] = await db
      .select()
      .from(embeddingJobs)
      .where(eq(embeddingJobs.id, jobId));
    return job;
  }

  // Document chunk operations
  async createDocumentChunks(chunks: InsertDocumentChunk[]): Promise<DocumentChunk[]> {
    if (chunks.length === 0) return [];
    
    const newChunks = await db
      .insert(documentChunks)
      .values(chunks)
      .returning();
    return newChunks;
  }

  async getDocumentChunks(documentId: number): Promise<DocumentChunk[]> {
    return await db
      .select()
      .from(documentChunks)
      .where(eq(documentChunks.documentId, documentId))
      .orderBy(documentChunks.chunkIndex);
  }

  async getDocumentChunkById(chunkId: number): Promise<DocumentChunk | null> {
    const result = await db
      .select()
      .from(documentChunks)
      .where(eq(documentChunks.id, chunkId))
      .limit(1);
    return result[0] || null;
  }

  async deleteDocumentChunks(documentId: number): Promise<void> {
    await db
      .delete(documentChunks)
      .where(eq(documentChunks.documentId, documentId));
  }

  // Document embedding operations
  async createDocumentEmbeddings(embeddings: InsertDocumentEmbedding[]): Promise<DocumentEmbedding[]> {
    if (embeddings.length === 0) return [];
    
    const newEmbeddings = await db
      .insert(documentEmbeddings)
      .values(embeddings)
      .returning();
    return newEmbeddings;
  }

  async markEmbeddingsStale(chunkIds: number[]): Promise<void> {
    if (chunkIds.length === 0) return;
    
    await db
      .update(documentEmbeddings)
      .set({ isFresh: false })
      .where(
        and(
          inArray(documentEmbeddings.chunkId, chunkIds),
          eq(documentEmbeddings.isFresh, true)
        )
      );
  }

  async getDocumentEmbeddings(documentId: number, onlyFresh: boolean = true): Promise<DocumentEmbedding[]> {
    const conditions = [eq(documentChunks.documentId, documentId)];
    
    if (onlyFresh) {
      conditions.push(eq(documentEmbeddings.isFresh, true));
    }

    return await db
      .select({
        id: documentEmbeddings.id,
        chunkId: documentEmbeddings.chunkId,
        embedding: documentEmbeddings.embedding,
        model: documentEmbeddings.model,
        isFresh: documentEmbeddings.isFresh,
        createdAt: documentEmbeddings.createdAt,
      })
      .from(documentEmbeddings)
      .innerJoin(documentChunks, eq(documentEmbeddings.chunkId, documentChunks.id))
      .where(and(...conditions))
      .orderBy(documentChunks.chunkIndex);
  }

  // Document embedding status operations
  async upsertDocumentEmbeddingStatus(status: InsertDocumentEmbeddingStatus): Promise<DocumentEmbeddingStatus> {
    const [upsertedStatus] = await db
      .insert(documentEmbeddingStatus)
      .values(status)
      .onConflictDoUpdate({
        target: documentEmbeddingStatus.documentId,
        set: {
          ...status,
          updatedAt: new Date(),
        },
      })
      .returning();
    return upsertedStatus;
  }

  async getDocumentEmbeddingStatus(documentId: number): Promise<DocumentEmbeddingStatus | undefined> {
    const [status] = await db
      .select()
      .from(documentEmbeddingStatus)
      .where(eq(documentEmbeddingStatus.documentId, documentId));
    return status;
  }

  async updateDocumentEmbeddingStatus(documentId: number, updates: Partial<DocumentEmbeddingStatus>): Promise<void> {
    await db
      .update(documentEmbeddingStatus)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(documentEmbeddingStatus.documentId, documentId));
  }

  // RAG semantic search operations
  async searchSimilarChunks(
    userId: string, 
    queryEmbedding: number[], 
    options: {
      limit?: number;
      similarityThreshold?: number;
      documentIds?: number[];
      preferFresh?: boolean;
    } = {}
  ): Promise<Array<{
    chunk: DocumentChunk;
    document: Document;
    embedding: DocumentEmbedding;
    similarity: number;
  }>> {
    const {
      limit = 10,
      similarityThreshold = 0.7,
      documentIds,
      preferFresh = true,
    } = options;

    // Convert embedding array to pgvector format
    const embeddingVector = `[${queryEmbedding.join(',')}]`;
    
    // Build dynamic conditions
    const conditions = [eq(documents.userId, userId)];
    
    
    if (documentIds && documentIds.length > 0) {
      conditions.push(sql`${documents.id} = ANY(${documentIds})`);
    }
    
    if (preferFresh) {
      conditions.push(eq(documentEmbeddings.isFresh, true));
    }

    // Use cosine similarity for semantic search
    const results = await db
      .select({
        // Chunk data
        chunkId: documentChunks.id,
        chunkContent: documentChunks.content,
        chunkIndex: documentChunks.chunkIndex,
        chunkMetadata: documentChunks.metadata,
        chunkTokenCount: documentChunks.tokenCount,
        chunkCreatedAt: documentChunks.createdAt,
        
        // Document data
        docId: documents.id,
        docUserId: documents.userId,
        docType: documents.type,
        docTitle: documents.title,
        docStatus: documents.status,
        docIsSystemDocument: documents.isSystemDocument,
        docFilePath: documents.filePath,
        docFileHash: documents.fileHash,
        docGoogleDocId: documents.googleDocId,
        docGoogleDocUrl: documents.googleDocUrl,
        docDriveRevisionId: documents.driveRevisionId,
        docContent: documents.content,
        docTokenCount: documents.tokenCount,
        docLastSyncedAt: documents.lastSyncedAt,
        docCreatedAt: documents.createdAt,
        docUpdatedAt: documents.updatedAt,
        
        // Embedding data
        embeddingId: documentEmbeddings.id,
        embedding: documentEmbeddings.embedding,
        embeddingModel: documentEmbeddings.model,
        embeddingIsFresh: documentEmbeddings.isFresh,
        embeddingCreatedAt: documentEmbeddings.createdAt,
        
        // Similarity score (1 - cosine distance = cosine similarity)
        similarity: sql<number>`1 - (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector)`,
      })
      .from(documentEmbeddings)
      .innerJoin(documentChunks, eq(documentEmbeddings.chunkId, documentChunks.id))
      .innerJoin(documents, eq(documentChunks.documentId, documents.id))
      .where(and(...conditions, sql`1 - (${documentEmbeddings.embedding} <=> ${embeddingVector}::vector) >= ${similarityThreshold}`))
      .orderBy(sql`${documentEmbeddings.embedding} <=> ${embeddingVector}::vector`)
      .limit(limit);

    // Transform results to match expected interface
    return results.map(row => ({
      chunk: {
        id: row.chunkId,
        documentId: row.docId,
        chunkIndex: row.chunkIndex,
        content: row.chunkContent,
        metadata: row.chunkMetadata,
        tokenCount: row.chunkTokenCount,
        createdAt: row.chunkCreatedAt,
      },
      document: {
        id: row.docId,
        userId: row.docUserId,
        type: row.docType,
        title: row.docTitle,
        status: row.docStatus,
        isSystemDocument: row.docIsSystemDocument,
        filePath: row.docFilePath,
        fileHash: row.docFileHash,
        googleDocId: row.docGoogleDocId,
        googleDocUrl: row.docGoogleDocUrl,
        driveRevisionId: row.docDriveRevisionId,
        content: row.docContent,
        tokenCount: row.docTokenCount,
        lastSyncedAt: row.docLastSyncedAt,
        createdAt: row.docCreatedAt,
        updatedAt: row.docUpdatedAt,
      },
      embedding: {
        id: row.embeddingId,
        chunkId: row.chunkId,
        embedding: row.embedding,
        model: row.embeddingModel,
        isFresh: row.embeddingIsFresh,
        createdAt: row.embeddingCreatedAt,
      },
      similarity: row.similarity,
    }));
  }

  async getUserEmbeddingStats(userId: string): Promise<{
    totalDocuments: number;
    embeddedDocuments: number;
    totalChunks: number;
    freshEmbeddings: number;
    staleEmbeddings: number;
  }> {
    const [stats] = await db
      .select({
        totalDocuments: sql<number>`COUNT(DISTINCT ${documents.id})`,
        embeddedDocuments: sql<number>`COUNT(DISTINCT CASE WHEN ${documentEmbeddings.id} IS NOT NULL THEN ${documents.id} END)`,
        totalChunks: sql<number>`COUNT(DISTINCT ${documentChunks.id})`,
        freshEmbeddings: sql<number>`COUNT(CASE WHEN ${documentEmbeddings.isFresh} = true THEN 1 END)`,
        staleEmbeddings: sql<number>`COUNT(CASE WHEN ${documentEmbeddings.isFresh} = false THEN 1 END)`,
      })
      .from(documents)
      .leftJoin(documentChunks, eq(documents.id, documentChunks.documentId))
      .leftJoin(documentEmbeddings, eq(documentChunks.id, documentEmbeddings.chunkId))
      .where(eq(documents.userId, userId));

    return {
      totalDocuments: stats.totalDocuments,
      embeddedDocuments: stats.embeddedDocuments,
      totalChunks: stats.totalChunks,
      freshEmbeddings: stats.freshEmbeddings,
      staleEmbeddings: stats.staleEmbeddings,
    };
  }

  // Subscription operations
  async getSubscription(userId: string): Promise<Subscription | undefined> {
    const [subscription] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId));
    return subscription;
  }

  async getSubscriptionByStripeCustomerId(stripeCustomerId: string): Promise<Subscription | undefined> {
    const [subscription] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.stripeCustomerId, stripeCustomerId));
    return subscription;
  }

  async getSubscriptionByStripeSubscriptionId(stripeSubscriptionId: string): Promise<Subscription | undefined> {
    const [subscription] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.stripeSubscriptionId, stripeSubscriptionId));
    return subscription;
  }

  async createSubscription(subscription: InsertSubscription): Promise<Subscription> {
    const [newSubscription] = await db
      .insert(subscriptions)
      .values(subscription)
      .returning();
    return newSubscription;
  }

  async updateSubscription(userId: string, updates: Partial<Subscription>): Promise<Subscription> {
    const [updatedSubscription] = await db
      .update(subscriptions)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(subscriptions.userId, userId))
      .returning();
    return updatedSubscription;
  }

  async upsertSubscription(subscription: InsertSubscription): Promise<Subscription> {
    const [result] = await db
      .insert(subscriptions)
      .values(subscription)
      .onConflictDoUpdate({
        target: subscriptions.userId,
        set: {
          stripeCustomerId: subscription.stripeCustomerId,
          stripeSubscriptionId: subscription.stripeSubscriptionId,
          planTier: subscription.planTier,
          billingPeriod: subscription.billingPeriod,
          status: subscription.status,
          currentPeriodEnd: subscription.currentPeriodEnd,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          hasUsedTrial: subscription.hasUsedTrial,
          complimentary: subscription.complimentary,
          discountCodeType: subscription.discountCodeType,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result;
  }

  async deleteSubscription(userId: string): Promise<void> {
    await db
      .delete(subscriptions)
      .where(eq(subscriptions.userId, userId));
  }

  async countActivePremiumSubscriptions(): Promise<number> {
    const [result] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.planTier, "premium"),
          or(
            eq(subscriptions.status, "active"),
            eq(subscriptions.status, "trialing")
          )
        )
      );
    return result?.count ?? 0;
  }

  // Stripe event idempotency operations
  async isStripeEventProcessed(eventId: string): Promise<boolean> {
    const [event] = await db
      .select()
      .from(stripeEvents)
      .where(eq(stripeEvents.id, eventId));
    return !!event;
  }

  async markStripeEventProcessed(eventId: string, eventType: string): Promise<void> {
    await db
      .insert(stripeEvents)
      .values({ id: eventId, type: eventType })
      .onConflictDoNothing();
  }

  async cleanupOldStripeEvents(retentionDays: number): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);
    
    const result = await db
      .delete(stripeEvents)
      .where(lt(stripeEvents.processedAt, cutoffDate))
      .returning({ id: stripeEvents.id });
    
    return result.length;
  }

  // Token pricing operations
  async getTokenPricing(model: string): Promise<TokenPricing | undefined> {
    const [pricing] = await db
      .select()
      .from(tokenPricing)
      .where(eq(tokenPricing.model, model));
    return pricing;
  }

  async getAllTokenPricing(): Promise<TokenPricing[]> {
    return await db.select().from(tokenPricing);
  }

  async upsertTokenPricing(data: InsertTokenPricing): Promise<TokenPricing> {
    const [result] = await db
      .insert(tokenPricing)
      .values(data)
      .onConflictDoUpdate({
        target: tokenPricing.model,
        set: {
          inputPricePer1M: data.inputPricePer1M,
          outputPricePer1M: data.outputPricePer1M,
          cachedInputPricePer1M: data.cachedInputPricePer1M,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result;
  }

  // Usage period operations
  async getActiveUsagePeriod(userId: string): Promise<UsagePeriod | undefined> {
    const [period] = await db
      .select()
      .from(usagePeriods)
      .where(
        and(
          eq(usagePeriods.userId, userId),
          or(
            eq(usagePeriods.status, "active"),
            eq(usagePeriods.status, "limit_reached")
          )
        )
      );
    return period;
  }

  async getLastClosedUsagePeriod(userId: string): Promise<UsagePeriod | undefined> {
    const [period] = await db
      .select()
      .from(usagePeriods)
      .where(and(eq(usagePeriods.userId, userId), eq(usagePeriods.status, "closed")))
      .orderBy(desc(usagePeriods.periodEnd))
      .limit(1);
    return period;
  }

  async createUsagePeriod(data: InsertUsagePeriod): Promise<UsagePeriod> {
    const [period] = await db
      .insert(usagePeriods)
      .values(data)
      .returning();
    return period;
  }

  async updateUsagePeriodUsage(
    periodId: number,
    promptTokens: number,
    completionTokens: number,
    cachedTokens: number,
    costCents: number
  ): Promise<UsagePeriod> {
    const [updated] = await db
      .update(usagePeriods)
      .set({
        promptTokensUsed: sql`${usagePeriods.promptTokensUsed} + ${promptTokens}`,
        completionTokensUsed: sql`${usagePeriods.completionTokensUsed} + ${completionTokens}`,
        cachedTokensUsed: sql`${usagePeriods.cachedTokensUsed} + ${cachedTokens}`,
        costCentsUsed: sql`${usagePeriods.costCentsUsed} + ${costCents}`,
      })
      .where(eq(usagePeriods.id, periodId))
      .returning();
    return updated;
  }

  async closeUsagePeriod(periodId: number, status: "closed" | "limit_reached" = "closed"): Promise<UsagePeriod> {
    const [closed] = await db
      .update(usagePeriods)
      .set({ status })
      .where(eq(usagePeriods.id, periodId))
      .returning();
    return closed;
  }
}

export const storage = new DatabaseStorage();
