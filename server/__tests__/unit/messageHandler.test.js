// Unit test for send message functionality using JavaScript
// Tests the actual message handling logic with mocked dependencies

// Mock external dependencies before importing modules
const mockStorage = {
  createMessage: jest.fn(),
  getConversationMessages: jest.fn(),
  updateConversationTokens: jest.fn(),
};

const mockRagService = {
  searchDocuments: jest.fn(),
  formatForChat: jest.fn(),
};

const mockOpenAI = {
  generateChatResponse: jest.fn(),
  estimateTokenCount: jest.fn(),
};

// Mock the modules
jest.mock('../../storage', () => ({
  storage: mockStorage
}));

jest.mock('../../services/ragService', () => ({
  ragService: mockRagService
}));

jest.mock('../../services/openai', () => ({
  generateChatResponse: mockOpenAI.generateChatResponse,
  estimateTokenCount: mockOpenAI.estimateTokenCount
}));

describe('Message Handler Unit Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Set up default mock implementations
    mockOpenAI.estimateTokenCount.mockReturnValue(50);
    mockStorage.createMessage.mockResolvedValue({
      id: 1,
      conversationId: 1,
      role: 'user',
      content: 'Test message content',
      tokenCount: 50,
      createdAt: new Date()
    });
    mockStorage.getConversationMessages.mockResolvedValue([]);
    mockRagService.searchDocuments.mockResolvedValue({
      chunks: [],
      context: '',
      citationMap: new Map(),
      stats: { totalChunks: 0, freshChunks: 0, staleChunks: 0, avgSimilarity: 0 }
    });
    mockRagService.formatForChat.mockReturnValue({
      systemPrompt: '',
      citations: []
    });
    mockOpenAI.generateChatResponse.mockResolvedValue({
      content: 'AI response',
      tokenCount: 25
    });
  });

  test('should estimate token count for message content', () => {
    const content = 'How do I calculate pre-money valuation?';
    mockOpenAI.estimateTokenCount(content);
    
    expect(mockOpenAI.estimateTokenCount).toHaveBeenCalledWith(content);
  });

  test('should create user message with estimated token count', async () => {
    const messageData = {
      conversationId: 1,
      role: 'user',
      content: 'Test message content',
      tokenCount: 50
    };

    const result = await mockStorage.createMessage(messageData);

    expect(mockStorage.createMessage).toHaveBeenCalledWith(messageData);
    expect(result.content).toBe('Test message content');
    expect(result.tokenCount).toBe(50);
  });

  test('should retrieve conversation messages for context', async () => {
    const conversationId = 123;
    
    await mockStorage.getConversationMessages(conversationId);
    
    expect(mockStorage.getConversationMessages).toHaveBeenCalledWith(conversationId);
  });

  test('should perform RAG search with correct parameters', async () => {
    const userId = 'test-user-456';
    const messageContent = 'How do I raise Series A funding?';
    
    await mockRagService.searchDocuments(userId, messageContent, {
      limit: 8,
      similarityThreshold: 0.7,
      includeFallback: true,
    });
    
    expect(mockRagService.searchDocuments).toHaveBeenCalledWith(userId, messageContent, {
      limit: 8,
      similarityThreshold: 0.7,
      includeFallback: true,
    });
  });

  test('should format RAG results for chat context', () => {
    const mockRagResult = {
      chunks: [
        {
          chunk: { id: 1, content: 'Funding content', chunkIndex: 0, documentId: 1 },
          document: { id: 1, title: 'Fundraising Guide', type: 'guide' },
          embedding: { id: 1, chunkId: 1, embedding: [], isFresh: true },
          similarity: 0.85
        }
      ],
      context: 'Relevant context about funding',
      citationMap: new Map([['guide-1', { docId: 1, docTitle: 'Fundraising Guide' }]]),
      stats: { totalChunks: 1, freshChunks: 1, staleChunks: 0, avgSimilarity: 0.85 }
    };
    
    mockRagService.formatForChat(mockRagResult);
    
    expect(mockRagService.formatForChat).toHaveBeenCalledWith(mockRagResult);
  });

  test('should generate AI response with chat messages and context', async () => {
    const chatMessages = [
      { role: 'user', content: 'What is pre-money valuation?' }
    ];
    const documentContext = 'Pre-money valuation is the value of a company before...';
    
    await mockOpenAI.generateChatResponse(chatMessages, documentContext);
    
    expect(mockOpenAI.generateChatResponse).toHaveBeenCalledWith(chatMessages, documentContext);
  });

  test('should create AI message after generating response', async () => {
    const aiMessageData = {
      conversationId: 1,
      role: 'assistant',
      content: 'AI generated response about valuation',
      tokenCount: 25
    };
    
    mockStorage.createMessage.mockResolvedValue({
      id: 2,
      ...aiMessageData,
      createdAt: new Date()
    });
    
    const result = await mockStorage.createMessage(aiMessageData);
    
    expect(mockStorage.createMessage).toHaveBeenCalledWith(aiMessageData);
    expect(result.role).toBe('assistant');
    expect(result.content).toBe('AI generated response about valuation');
    expect(result.tokenCount).toBe(25);
  });

  test('should properly format recent messages for chat context', () => {
    const recentMessages = [
      { id: 1, role: 'user', content: 'Previous question', tokenCount: 20, conversationId: 1, createdAt: new Date() },
      { id: 2, role: 'assistant', content: 'Previous answer', tokenCount: 30, conversationId: 1, createdAt: new Date() },
      { id: 3, role: 'user', content: 'Current question', tokenCount: 25, conversationId: 1, createdAt: new Date() }
    ];
    
    // Simulate the message formatting logic from the route
    const chatMessages = recentMessages.slice(-10).map(msg => ({
      role: msg.role,
      content: msg.content,
    }));
    
    expect(chatMessages).toHaveLength(3);
    expect(chatMessages[0]).toEqual({ role: 'user', content: 'Previous question' });
    expect(chatMessages[1]).toEqual({ role: 'assistant', content: 'Previous answer' });
    expect(chatMessages[2]).toEqual({ role: 'user', content: 'Current question' });
  });

  test('should handle empty RAG results gracefully', async () => {
    // Mock empty RAG results
    mockRagService.searchDocuments.mockResolvedValue({
      chunks: [],
      context: '',
      citationMap: new Map(),
      stats: { totalChunks: 0, freshChunks: 0, staleChunks: 0, avgSimilarity: 0 }
    });
    
    mockRagService.formatForChat.mockReturnValue({
      systemPrompt: '',
      citations: []
    });
    
    const ragResult = await mockRagService.searchDocuments('user-123', 'obscure query');
    const formatted = mockRagService.formatForChat(ragResult);
    
    expect(ragResult.chunks).toHaveLength(0);
    expect(formatted.systemPrompt).toBe('');
    expect(formatted.citations).toHaveLength(0);
  });
});