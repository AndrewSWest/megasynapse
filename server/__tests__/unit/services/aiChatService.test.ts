/**
 * Unit tests for AI Chat Service - Document Generation Tool Calls
 * 
 * These tests focus on the generate_document tool call flow,
 * with special attention to auth/token handling which was previously buggy.
 * 
 * Bug History:
 * - FIXED: Code was checking user.googleAccessToken (doesn't exist) instead of
 *   authProvider.accessToken from auth_providers table. This caused all document
 *   uploads to Google Drive to silently fail.
 * 
 * Architecture Note (Amendment Flow):
 * - The `generateDocumentContent` function in openai.ts supports amendment via
 *   the optional `existingContent` parameter (action: 'amend' mode).
 * - However, the AI chat service currently only supports NEW document generation.
 * - Document amendment via chat is NOT YET IMPLEMENTED in aiChatService.ts.
 * - When the feature is added, tests should be added to cover:
 *   1. Amending existing documents via chat
 *   2. Auth token handling for amendment (same as generation)
 *   3. Updating vs creating Google Docs
 *   4. Error handling for amendment failures
 */

import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import type { Message, Document, InsertMessage, InsertDocument, Conversation } from '../../../../shared/schema';

// Mock types
type ChatResponse = {
  content: string;
  tokenCount: number;
  totalTokens: number;
  toolCalls?: Array<{ type: string; function: { name: string; arguments: string } }>;
};

type DocGenerationResponse = {
  title: string;
  content: string;
  needsMoreInfo: boolean;
};

type RagResult = {
  chunks: Array<any>;
  context: string;
  citationMap: Map<string, { docId: number; docTitle: string; docUrl?: string }>;
  stats: { totalChunks: number; freshChunks: number; staleChunks: number; avgSimilarity: number };
};

// Mock storage
const mockStorage = {
  createMessage: jest.fn<(message: InsertMessage) => Promise<Message>>(),
  getConversationMessages: jest.fn<(conversationId: number) => Promise<Message[]>>(),
  updateConversationTokens: jest.fn<(conversationId: number, tokenCount: number) => Promise<void>>(),
  getConversation: jest.fn<(conversationId: number) => Promise<Conversation | undefined>>(),
  createDocument: jest.fn<(document: InsertDocument) => Promise<Document>>(),
  linkDocumentToConversation: jest.fn<(documentId: number, conversationId: number) => Promise<void>>(),
  getAuthProvider: jest.fn<(userId: string, provider: string) => Promise<any>>(),
  getUser: jest.fn<(userId: string) => Promise<any>>(),
};

// Mock OpenAI functions
const mockGenerateChatResponse = jest.fn<(...args: any[]) => Promise<ChatResponse>>();
const mockGenerateDocumentContent = jest.fn<(...args: any[]) => Promise<DocGenerationResponse>>();
const mockEstimateTokenCount = jest.fn<(text: string) => number>();

// Mock Google Drive
const mockCreateGoogleDoc = jest.fn<(...args: any[]) => Promise<{ id: string; url: string }>>();

// Mock RAG Service
const mockRagServiceInstance = {
  searchDocuments: jest.fn<(...args: any[]) => Promise<RagResult>>(),
};
const mockCreateRAGService = jest.fn(() => mockRagServiceInstance);

// Mock Embedding Job Service
const mockEmbeddingJobServiceInstance = {
  enqueueJob: jest.fn<(...args: any[]) => Promise<void>>(),
};
const mockCreateEmbeddingJobService = jest.fn(() => mockEmbeddingJobServiceInstance);

// Mock logger
const mockLogger = {
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

// Set up mocks before imports
jest.mock('../../../storage', () => ({
  storage: mockStorage
}));

jest.mock('../../../services/openai', () => ({
  generateChatResponse: mockGenerateChatResponse,
  generateDocumentContent: mockGenerateDocumentContent,
  estimateTokenCount: mockEstimateTokenCount,
}));

jest.mock('../../../services/googleDrive', () => ({
  createGoogleDoc: mockCreateGoogleDoc,
}));

jest.mock('../../../services/ragService', () => ({
  createRAGService: mockCreateRAGService,
}));

jest.mock('../../../services/embeddingJobService', () => ({
  createEmbeddingJobService: mockCreateEmbeddingJobService,
}));

jest.mock('../../../utils/logger', () => ({
  logger: mockLogger,
}));

// Mock token usage service - allow AI chat to proceed
jest.mock('../../../services/tokenUsage', () => ({
  checkUsageLimit: jest.fn(() => Promise.resolve({ allowed: true, remainingCents: 10000, limitCents: 20000 })),
  trackTokenUsage: jest.fn(() => Promise.resolve({ success: true, remainingCents: 9900, limitReached: false })),
}));

// Import after mocks
import { sendAiChatMessage } from '../../../services/aiChatService';

// Mock chat model and embedding model
const mockChatModel = {
  generateChat: jest.fn(),
  countTokens: jest.fn(),
};

const mockEmbeddingModel = {
  generateEmbedding: jest.fn(),
  generateEmbeddings: jest.fn(),
};

describe('AI Chat Service - Document Generation Tool Calls', () => {
  const userId = 'test-user-123';
  const conversationId = 1;

  // Common mock data
  const mockUserMessage: Message = {
    id: 1,
    conversationId,
    role: 'user',
    content: 'Please create a business plan for my startup',
    tokenCount: 20,
    createdAt: new Date(),
  };

  const mockAiMessage: Message = {
    id: 2,
    conversationId,
    role: 'assistant',
    content: 'I\'ll create your business plan now.',
    tokenCount: 15,
    createdAt: new Date(),
  };

  const mockConversationMessages: Message[] = [
    {
      id: 1,
      conversationId,
      role: 'user',
      content: 'I want to start a SaaS company',
      tokenCount: 10,
      createdAt: new Date(),
    },
  ];

  const mockRagResult: RagResult = {
    chunks: [],
    context: 'Startup context',
    citationMap: new Map(),
    stats: { totalChunks: 0, freshChunks: 0, staleChunks: 0, avgSimilarity: 0 },
  };

  const mockGeneratedDoc: DocGenerationResponse = {
    title: 'Business Plan: Test Startup',
    content: '# Business Plan\n\nExecutive Summary...',
    needsMoreInfo: false,
  };

  const mockCreatedDocument: Document = {
    id: 1,
    userId,
    type: 'business-plan',
    title: 'Business Plan: Test Startup',
    content: '# Business Plan\n\nExecutive Summary...',
    status: 'linked',
    isSystemDocument: false,
    filePath: null,
    fileHash: null,
    googleDocId: 'doc-123',
    googleDocUrl: 'https://docs.google.com/document/d/doc-123/edit',
    driveRevisionId: null,
    lastSyncedAt: null,
    tokenCount: 100,
    createdAt: new Date(),
    updatedAt: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();

    // Default mock implementations
    mockEstimateTokenCount.mockReturnValue(20);
    mockStorage.createMessage.mockImplementation(async (msg: any) => ({
      id: msg.role === 'user' ? 1 : 2,
      ...msg,
      createdAt: new Date(),
    }));
    mockStorage.getConversationMessages.mockResolvedValue(mockConversationMessages);
    mockStorage.getConversation.mockResolvedValue({ id: conversationId, userId, title: 'Test', tokenCount: 0, createdAt: new Date(), updatedAt: null });
    mockStorage.updateConversationTokens.mockResolvedValue(undefined);
    mockStorage.createDocument.mockResolvedValue(mockCreatedDocument);
    mockStorage.linkDocumentToConversation.mockResolvedValue(undefined);
    
    mockRagServiceInstance.searchDocuments.mockResolvedValue(mockRagResult);
    mockGenerateDocumentContent.mockResolvedValue(mockGeneratedDoc);
    mockEmbeddingJobServiceInstance.enqueueJob.mockResolvedValue(undefined);
  });

  describe('Auth Provider Token Lookup (Bug Regression Tests)', () => {
    it('should correctly fetch tokens from auth_providers table, not users table', async () => {
      // This test specifically validates the bug fix where we were checking
      // user.googleAccessToken instead of authProvider.accessToken
      
      const mockAuthProvider = {
        id: 1,
        userId,
        provider: 'google',
        accessToken: 'valid-access-token-from-auth-providers',
        refreshToken: 'valid-refresh-token-from-auth-providers',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      mockStorage.getAuthProvider.mockResolvedValue(mockAuthProvider);
      mockCreateGoogleDoc.mockResolvedValue({
        id: 'new-doc-id',
        url: 'https://docs.google.com/document/d/new-doc-id/edit',
      });

      // AI response with generate_document tool call
      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating your business plan...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'business-plan' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create a business plan' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      // CRITICAL: Verify we called getAuthProvider, NOT getUser
      expect(mockStorage.getAuthProvider).toHaveBeenCalledWith(userId, 'google');
      
      // Verify we passed the correct tokens from auth_providers
      expect(mockCreateGoogleDoc).toHaveBeenCalledWith(
        mockGeneratedDoc.title,
        mockGeneratedDoc.content,
        userId,
        'valid-access-token-from-auth-providers',
        'valid-refresh-token-from-auth-providers'
      );
    });

    it('should NOT call getUser for token lookup (old buggy pattern)', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token',
        refreshToken: 'refresh',
      });
      mockCreateGoogleDoc.mockResolvedValue({
        id: 'doc-id',
        url: 'https://docs.google.com/document/d/doc-id/edit',
      });

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating document...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'business-plan' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create a business plan' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      // This ensures we're not accidentally calling getUser for token lookup
      // The old bug was: const user = await storage.getUser(userId); if (user?.googleAccessToken)
      // getUser should NOT be called in the document generation flow
      expect(mockStorage.getUser).not.toHaveBeenCalled();
    });
  });

  describe('Google Drive Upload Flow', () => {
    it('should upload to Google Drive when user has valid auth tokens', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'valid-token',
        refreshToken: 'refresh-token',
      });
      mockCreateGoogleDoc.mockResolvedValue({
        id: 'google-doc-123',
        url: 'https://docs.google.com/document/d/google-doc-123/edit',
      });

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating your document...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'market-research' }),
          },
        }],
      });

      const result = await sendAiChatMessage(
        { userId, conversationId, content: 'Create market research' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockCreateGoogleDoc).toHaveBeenCalled();
      expect(mockStorage.createDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          googleDocId: 'google-doc-123',
          googleDocUrl: 'https://docs.google.com/document/d/google-doc-123/edit',
        })
      );
    });

    it('should skip Google Drive upload when user has no auth tokens', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating your document...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'pitch-deck' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create a pitch deck' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockCreateGoogleDoc).not.toHaveBeenCalled();
      expect(mockStorage.createDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          googleDocId: null,
          googleDocUrl: null,
        })
      );
    });

    it('should skip Google Drive upload when accessToken is missing', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        refreshToken: 'refresh-only',
        // accessToken is undefined
      });

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'icp' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create ICP' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockCreateGoogleDoc).not.toHaveBeenCalled();
    });

    it('should still save document locally when Google Drive upload fails', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'valid-token',
        refreshToken: 'refresh-token',
      });
      mockCreateGoogleDoc.mockRejectedValue(new Error('Drive API error'));

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'roadmap' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create roadmap' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      // Document should still be created locally
      expect(mockStorage.createDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'roadmap',
          googleDocId: null,
          googleDocUrl: null,
        })
      );
      
      // Error should be logged
      expect(mockLogger.error).toHaveBeenCalledWith(
        '[Document Generation] Failed to create Google Doc:',
        expect.any(Error)
      );
    });

    it('should pass refreshToken as undefined when not available', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'valid-token',
        refreshToken: null, // No refresh token
      });
      mockCreateGoogleDoc.mockResolvedValue({
        id: 'doc-id',
        url: 'https://docs.google.com/document/d/doc-id/edit',
      });

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'prd' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create PRD' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockCreateGoogleDoc).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        userId,
        'valid-token',
        undefined // refreshToken should be undefined, not null
      );
    });
  });

  describe('Document Type Validation', () => {
    const validDocumentTypes = [
      'business-plan', 'market-research', 'pitch-deck', 'testimonials',
      'branding-guide', 'icp', 'roadmap', 'assumptions-risks',
      'customer-interviews', 'experiment-plan', 'prd', 'gtm',
      'traction', 'vision-mission', 'recruiting'
    ];

    validDocumentTypes.forEach(docType => {
      it(`should accept valid document type: ${docType}`, async () => {
        mockStorage.getAuthProvider.mockResolvedValue(null);
        
        mockGenerateChatResponse.mockResolvedValue({
          content: 'Creating...',
          tokenCount: 10,
          totalTokens: 30,
          toolCalls: [{
            type: 'function',
            function: {
              name: 'generate_document',
              arguments: JSON.stringify({ documentType: docType }),
            },
          }],
        });

        await sendAiChatMessage(
          { userId, conversationId, content: `Create ${docType}` },
          { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
        );

        expect(mockGenerateDocumentContent).toHaveBeenCalled();
        expect(mockStorage.createDocument).toHaveBeenCalledWith(
          expect.objectContaining({ type: docType })
        );
      });
    });

    it('should reject invalid document type and not create document', async () => {
      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'invalid-type' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create invalid' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockGenerateDocumentContent).not.toHaveBeenCalled();
      expect(mockStorage.createDocument).not.toHaveBeenCalled();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        '[Document Generation] Invalid documentType requested: invalid-type'
      );
    });
  });

  describe('Document Generation Flow', () => {
    it('should not create document when AI needs more info', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);
      mockGenerateDocumentContent.mockResolvedValue({
        title: '',
        content: '',
        needsMoreInfo: true,
      });

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'business-plan' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create business plan' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockStorage.createDocument).not.toHaveBeenCalled();
      expect(mockCreateGoogleDoc).not.toHaveBeenCalled();
    });

    it('should link document to conversation after creation', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'gtm' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create GTM strategy' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockStorage.linkDocumentToConversation).toHaveBeenCalledWith(
        mockCreatedDocument.id,
        conversationId
      );
    });

    it('should enqueue embedding job after document creation', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'vision-mission' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create vision & mission' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockEmbeddingJobServiceInstance.enqueueJob).toHaveBeenCalledWith(
        mockCreatedDocument.id,
        userId,
        'new_document'
      );
    });

    it('should return generated document in result', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Here is your document.',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'recruiting' }),
          },
        }],
      });

      const result = await sendAiChatMessage(
        { userId, conversationId, content: 'Create recruiting guide' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(result.status).toBe('success');
      if (result.status === 'success') {
        expect(result.generatedDocument).toBeDefined();
        expect(result.generatedDocument?.id).toBe(mockCreatedDocument.id);
      }
    });
  });

  describe('Error Handling', () => {
    it('should handle JSON parse errors in tool arguments gracefully', async () => {
      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: 'invalid json{',
          },
        }],
      });

      // Should not throw, should handle gracefully
      const result = await sendAiChatMessage(
        { userId, conversationId, content: 'Create something' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockLogger.error).toHaveBeenCalledWith(
        '[Document Generation] Error generating document from tool call:',
        expect.any(Error)
      );
      expect(result.status).toBe('success');
      if (result.status === 'success') {
        expect(result.generatedDocument).toBeNull();
      }
    });

    it('should handle document generation errors gracefully', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);
      mockGenerateDocumentContent.mockRejectedValue(new Error('AI generation failed'));

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'business-plan' }),
          },
        }],
      });

      const result = await sendAiChatMessage(
        { userId, conversationId, content: 'Create business plan' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockLogger.error).toHaveBeenCalled();
      expect(result.status).toBe('success');
      if (result.status === 'success') {
        expect(result.generatedDocument).toBeNull();
      }
    });

    it('should handle storage errors gracefully', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);
      mockStorage.createDocument.mockRejectedValue(new Error('Database error'));

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'traction' }),
          },
        }],
      });

      const result = await sendAiChatMessage(
        { userId, conversationId, content: 'Create traction doc' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockLogger.error).toHaveBeenCalled();
      expect(result.status).toBe('success');
      if (result.status === 'success') {
        expect(result.generatedDocument).toBeNull();
      }
    });
  });

  describe('Multiple Tool Calls', () => {
    it('should handle multiple generate_document calls in sequence', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);
      
      let callCount = 0;
      mockStorage.createDocument.mockImplementation(async (doc: any) => ({
        id: ++callCount,
        ...doc,
        status: 'generated',
        createdAt: new Date(),
        updatedAt: null,
      }));

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating multiple documents...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [
          {
            type: 'function',
            function: {
              name: 'generate_document',
              arguments: JSON.stringify({ documentType: 'business-plan' }),
            },
          },
          {
            type: 'function',
            function: {
              name: 'generate_document',
              arguments: JSON.stringify({ documentType: 'pitch-deck' }),
            },
          },
        ],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create business plan and pitch deck' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      expect(mockGenerateDocumentContent).toHaveBeenCalledTimes(2);
      expect(mockStorage.createDocument).toHaveBeenCalledTimes(2);
    });
  });

  describe('Amendment Flow (Not Yet Implemented)', () => {
    /**
     * These tests document that document amendment via AI chat is NOT YET IMPLEMENTED.
     * The underlying `generateDocumentContent` function supports amendment via
     * the `existingContent` parameter, but `sendAiChatMessage` does not currently
     * pass this parameter or support an `amend_document` tool call.
     * 
     * When amendment support is added, these tests should be updated to:
     * 1. Test amend_document tool calls with existing document IDs
     * 2. Verify auth token handling for amendment
     * 3. Test Google Doc UPDATE (vs create) flow
     * 4. Handle errors for documents that don't exist or aren't owned by user
     */

    it('should NOT pass existingContent to generateDocumentContent (amendment not implemented)', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ documentType: 'business-plan' }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Create business plan' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      // Current implementation does NOT pass existingContent
      // This test documents the current behavior and will fail if
      // amendment is accidentally partially implemented without full support
      expect(mockGenerateDocumentContent).toHaveBeenCalledWith(
        expect.anything(), // chatModel
        'business-plan',   // documentType
        expect.any(String) // conversationContext
        // NOTE: No 4th parameter (existingContent) - amendment not supported
      );

      // Verify exactly 3 arguments were passed (no existingContent)
      expect(mockGenerateDocumentContent.mock.calls[0]).toHaveLength(3);
    });

    it('should only support generate_document tool, not amend_document tool', async () => {
      // If an AI model tried to call 'amend_document', it would be ignored
      // because only 'generate_document' is handled
      mockGenerateChatResponse.mockResolvedValue({
        content: 'Amending...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'amend_document', // This tool doesn't exist
            arguments: JSON.stringify({ 
              documentType: 'business-plan',
              documentId: 123,
              existingContent: 'Old content...'
            }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Update my business plan' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      // No document operations should occur - tool is not recognized
      expect(mockGenerateDocumentContent).not.toHaveBeenCalled();
      expect(mockStorage.createDocument).not.toHaveBeenCalled();
    });

    it('generate_document ignores documentId parameter (amendment not supported)', async () => {
      // Even if an AI model passes a documentId, it would be ignored
      // because the current implementation only creates new documents
      mockStorage.getAuthProvider.mockResolvedValue(null);

      mockGenerateChatResponse.mockResolvedValue({
        content: 'Creating...',
        tokenCount: 10,
        totalTokens: 30,
        toolCalls: [{
          type: 'function',
          function: {
            name: 'generate_document',
            arguments: JSON.stringify({ 
              documentType: 'business-plan',
              documentId: 999 // This would be ignored
            }),
          },
        }],
      });

      await sendAiChatMessage(
        { userId, conversationId, content: 'Update document 999' },
        { chatModel: mockChatModel as any, embeddingModel: mockEmbeddingModel as any }
      );

      // A NEW document is created, not an update to document 999
      expect(mockStorage.createDocument).toHaveBeenCalled();
      // No call to getDocument(999) or updateDocument
      // This documents that documentId in args is currently ignored
    });
  });
});
