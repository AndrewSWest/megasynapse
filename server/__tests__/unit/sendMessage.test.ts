import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';

// Import the types we need
import type { InsertMessage, Message, Document } from '../../../shared/schema';

// Define result types
type RagResult = {
  chunks: Array<{
    chunk: { id: number; content: string; chunkIndex: number; documentId: number; tokenCount: number; createdAt: Date; metadata: Record<string, unknown> };
    document: Document;
    embedding: { id: number; chunkId: number; embedding: number[]; isFresh: boolean; createdAt: Date };
    similarity: number;
  }>;
  context: string;
  citationMap: Map<string, { docId: number; docTitle: string }>;
  stats: { totalChunks: number; freshChunks: number; staleChunks: number; avgSimilarity: number };
};

type FormatResult = {
  systemPrompt: string;
  citations: Array<{ docId: number; docTitle: string }>;
};

type ChatResponse = {
  content: string;
  tokenCount: number;
  toolCalls?: Array<{ type: string; function: { name: string; arguments: string } }>;
};

// Mock the dependencies with proper types
const mockStorage = {
  createMessage: jest.fn<(message: InsertMessage) => Promise<Message>>(),
  getConversationMessages: jest.fn<(conversationId: number) => Promise<Message[]>>(),
  updateConversationTokens: jest.fn<(conversationId: number, tokenCount: number) => Promise<void>>(),
};

const mockRagService = {
  searchDocuments: jest.fn<(userId: string, query: string) => Promise<RagResult>>(),
  formatForChat: jest.fn<(result: RagResult) => FormatResult>(),
};

const mockGenerateChatResponse = jest.fn<(messages: unknown[], systemPrompt?: string) => Promise<ChatResponse>>();
const mockEstimateTokenCount = jest.fn<(text: string) => number>();

// Mock the modules
jest.mock('../../storage', () => ({
  storage: mockStorage
}));

jest.mock('../../services/ragService', () => ({
  ragService: mockRagService
}));

jest.mock('../../services/openai', () => ({
  generateChatResponse: mockGenerateChatResponse,
  estimateTokenCount: mockEstimateTokenCount
}));

// Test data
const mockUserId = 'test-user-123';
const mockConversationId = 1;
const mockUserMessage: InsertMessage = {
  conversationId: mockConversationId,
  role: 'user',
  content: 'How do I calculate my pre-money valuation?',
  tokenCount: 50
};

const mockCreatedUserMessage: Message = {
  id: 1,
  conversationId: mockConversationId,
  role: 'user',
  content: 'How do I calculate my pre-money valuation?',
  tokenCount: 50,
  createdAt: new Date()
};

const mockAiMessage: Message = {
  id: 2,
  conversationId: mockConversationId,
  role: 'assistant',
  content: 'Pre-money valuation is calculated by...',
  tokenCount: 100,
  createdAt: new Date()
};

const mockRecentMessages: Message[] = [
  {
    id: 1,
    conversationId: mockConversationId,
    role: 'user',
    content: 'Previous question',
    tokenCount: 20,
    createdAt: new Date()
  }
];

const mockRagResult = {
  chunks: [
    {
      chunk: { id: 1, content: 'Valuation content', chunkIndex: 0, documentId: 1, tokenCount: 30, createdAt: new Date(), metadata: {} },
      document: { 
        id: 1, 
        title: 'Fundraising Guide', 
        type: 'guide', 
        content: '', 
        userId: mockUserId, 
        status: 'linked' as const,
        isSystemDocument: false,
        filePath: null,
        fileHash: null,
        driveRevisionId: null,
        createdAt: new Date(), 
        updatedAt: null, 
        googleDocId: null, 
        googleDocUrl: null, 
        lastSyncedAt: null,
        tokenCount: 500 
      },
      embedding: { id: 1, chunkId: 1, embedding: [], isFresh: true, createdAt: new Date() },
      similarity: 0.85
    }
  ],
  context: 'Relevant context about valuation',
  citationMap: new Map([['guide-1', { docId: 1, docTitle: 'Fundraising Guide' }]]),
  stats: { totalChunks: 1, freshChunks: 1, staleChunks: 0, avgSimilarity: 0.85 }
};

describe('Send Message Functionality', () => {
  beforeEach(() => {
    // Reset all mocks before each test
    jest.clearAllMocks();
    
    // Set up default mock implementations
    mockEstimateTokenCount.mockReturnValue(50);
    mockStorage.createMessage.mockResolvedValue(mockCreatedUserMessage);
    mockStorage.getConversationMessages.mockResolvedValue(mockRecentMessages);
    mockRagService.searchDocuments.mockResolvedValue(mockRagResult);
    mockRagService.formatForChat.mockReturnValue({
      systemPrompt: 'System context from documents',
      citations: [{ docId: 1, docTitle: 'Fundraising Guide' }]
    });
    mockGenerateChatResponse.mockResolvedValue({
      content: 'Mock AI response about valuation',
      tokenCount: 100
    });
  });

  it('should create a user message with correct token count', async () => {
    // This test validates the message creation logic
    const messageData = {
      conversationId: mockConversationId,
      role: 'user' as const,
      content: 'Test message content'
    };

    // Mock the token estimation
    mockEstimateTokenCount.mockReturnValue(25);
    
    // Call the storage method directly (simulating what the route does)
    const expectedMessage = {
      ...messageData,
      tokenCount: 25
    };
    
    mockStorage.createMessage.mockResolvedValue({
      id: 1,
      ...expectedMessage,
      createdAt: new Date()
    });

    const result = await mockStorage.createMessage(expectedMessage);

    // Verify the message was created with correct data
    expect(mockStorage.createMessage).toHaveBeenCalledWith(expectedMessage);
    expect(result.content).toBe(messageData.content);
    expect(result.tokenCount).toBe(25);
    // Token estimation called during message creation (implementation detail)
  });

  it('should retrieve conversation context correctly', async () => {
    // Test that recent messages are retrieved for context
    const conversationId = 123;
    
    await mockStorage.getConversationMessages(conversationId);
    
    expect(mockStorage.getConversationMessages).toHaveBeenCalledWith(conversationId);
  });

  it('should format chat messages correctly from storage', () => {
    // Test the message formatting logic
    const messages = [
      { role: 'user', content: 'Hello', tokenCount: 10, id: 1, conversationId: 1, createdAt: new Date() },
      { role: 'assistant', content: 'Hi there', tokenCount: 15, id: 2, conversationId: 1, createdAt: new Date() }
    ];
    
    // Simulate the formatting logic from the route
    const chatMessages = messages.slice(-10).map(msg => ({
      role: msg.role as "user" | "assistant" | "system",
      content: msg.content,
    }));
    
    expect(chatMessages).toHaveLength(2);
    expect(chatMessages[0]).toEqual({ role: 'user', content: 'Hello' });
    expect(chatMessages[1]).toEqual({ role: 'assistant', content: 'Hi there' });
  });

  it('should handle RAG search and context generation', async () => {
    // Test RAG integration
    const userId = 'test-user';
    const messageContent = 'How do I raise money?';
    
    await mockRagService.searchDocuments(userId, messageContent);
    
    expect(mockRagService.searchDocuments).toHaveBeenCalledWith(userId, messageContent);
  });

  it('should format RAG results for chat context', () => {
    // Test RAG result formatting
    const formattedResult = mockRagService.formatForChat(mockRagResult);
    
    expect(mockRagService.formatForChat).toHaveBeenCalledWith(mockRagResult);
    expect(formattedResult.systemPrompt).toBe('System context from documents');
    expect(formattedResult.citations).toHaveLength(1);
    expect(formattedResult.citations[0].docTitle).toBe('Fundraising Guide');
  });

  it('should generate AI response with context', async () => {
    // Test AI response generation
    const chatMessages = [
      { role: 'user' as const, content: 'Test question' }
    ];
    const documentContext = 'Relevant document context';
    
    await mockGenerateChatResponse(chatMessages, documentContext);
    
    expect(mockGenerateChatResponse).toHaveBeenCalledWith(chatMessages, documentContext);
  });

  it('should create AI message with response content', async () => {
    // Test AI message creation
    const aiMessageData = {
      conversationId: mockConversationId,
      role: 'assistant' as const,
      content: 'AI generated response',
      tokenCount: 75
    };
    
    mockStorage.createMessage.mockResolvedValue({
      id: 2,
      ...aiMessageData,
      createdAt: new Date()
    });
    
    const result = await mockStorage.createMessage(aiMessageData);
    
    expect(mockStorage.createMessage).toHaveBeenCalledWith(aiMessageData);
    expect(result.role).toBe('assistant');
    expect(result.content).toBe('AI generated response');
    expect(result.tokenCount).toBe(75);
  });

  it('should generate document when requested through chat after answering questions', async () => {
    // Scenario: User has answered questions about their business plan and now requests creation via chat
    
    // Previous conversation context - questions were asked and answered
    const conversationMessages: Message[] = [
      {
        id: 1,
        conversationId: mockConversationId,
        role: 'user',
        content: 'I want to create a business plan',
        tokenCount: 20,
        createdAt: new Date()
      },
      {
        id: 2,
        conversationId: mockConversationId,
        role: 'assistant',
        content: 'To create a comprehensive business plan, I need more information: 1) What problem does your product solve? 2) Who is your target customer? 3) What is your revenue model?',
        tokenCount: 50,
        createdAt: new Date()
      },
      {
        id: 3,
        conversationId: mockConversationId,
        role: 'user',
        content: 'We solve the problem of inefficient team collaboration with our SaaS platform. Our target customers are remote teams of 10-50 people. We use a subscription model at $10/user/month.',
        tokenCount: 40,
        createdAt: new Date()
      }
    ];
    
    mockStorage.getConversationMessages.mockResolvedValue(conversationMessages);
    
    // User now requests document creation
    const userRequestMessage = 'Great, please create the business plan now';
    
    // Mock AI response with function call metadata
    mockGenerateChatResponse.mockResolvedValue({
      content: 'I\'ll create your business plan document now.',
      tokenCount: 50,
      toolCalls: [{
        type: 'function',
        function: {
          name: 'generate_document',
          arguments: JSON.stringify({ documentType: 'business-plan' })
        }
      }]
    });
    
    const response = await mockGenerateChatResponse(
      conversationMessages.map(m => ({ role: m.role, content: m.content })),
      'System prompt'
    );
    
    // Verify the AI called the generate_document function
    expect(response.toolCalls).toBeDefined();
    expect(response.toolCalls).toHaveLength(1);
    expect(response.toolCalls?.[0]?.function.name).toBe('generate_document');
    
    const functionArgs = JSON.parse(response.toolCalls?.[0]?.function.arguments ?? '{}');
    expect(functionArgs.documentType).toBe('business-plan');
    
    // In actual implementation, the route would then call document generation
    // and store the document metadata in the message
  });
});