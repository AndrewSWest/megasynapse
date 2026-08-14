import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import type { Conversation } from '../../../shared/schema';

// Mock dependencies before importing
jest.mock('../../../storage', () => ({
  storage: {
    getConversation: jest.fn(),
    updateConversation: jest.fn(),
    deleteConversation: jest.fn(),
  },
}));

jest.mock('../../../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

// Import mocked dependencies
import { storage } from '../../../storage';

// Import functions under test
import { updateConversationTitle, deleteConversation } from '../../../controllers/chatController';

// Type the mocked functions
const mockGetConversation = storage.getConversation as jest.MockedFunction<(id: number) => Promise<Conversation | undefined>>;
const mockUpdateConversation = storage.updateConversation as jest.MockedFunction<typeof storage.updateConversation>;
const mockDeleteConversation = storage.deleteConversation as jest.MockedFunction<typeof storage.deleteConversation>;

describe('chatController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('updateConversationTitle', () => {
    it('should update conversation title successfully', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = 'New Conversation Title';

      const mockConversation = {
        id: 1,
        userId: 'user-123',
        title: 'Old Title',
        createdAt: new Date(),
      };

      mockGetConversation.mockResolvedValue(mockConversation);
      mockUpdateConversation.mockResolvedValue(undefined);

      // Act
      await updateConversationTitle(userId, conversationId, title);

      // Assert
      expect(storage.getConversation).toHaveBeenCalledWith(conversationId);
      expect(storage.updateConversation).toHaveBeenCalledWith(conversationId, {
        title: 'New Conversation Title',
      });
    });

    it('should trim whitespace from title', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = '  Trimmed Title  ';

      const mockConversation = {
        id: 1,
        userId: 'user-123',
        title: 'Old Title',
      };

      mockGetConversation.mockResolvedValue(mockConversation);
      mockUpdateConversation.mockResolvedValue(undefined);

      // Act
      await updateConversationTitle(userId, conversationId, title);

      // Assert
      expect(storage.updateConversation).toHaveBeenCalledWith(conversationId, {
        title: 'Trimmed Title',
      });
    });

    it('should sanitize title by removing extra whitespace', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = '   Multiple   Spaces   Between   Words   ';

      const mockConversation = {
        id: 1,
        userId: 'user-123',
        title: 'Old Title',
      };

      mockGetConversation.mockResolvedValue(mockConversation);
      mockUpdateConversation.mockResolvedValue(undefined);

      // Act
      await updateConversationTitle(userId, conversationId, title);

      // Assert
      expect(storage.updateConversation).toHaveBeenCalledWith(conversationId, {
        title: 'Multiple   Spaces   Between   Words',
      });
    });

    it('should use default title when empty string provided', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = '';

      const mockConversation = {
        id: 1,
        userId: 'user-123',
        title: 'Old Title',
      };

      mockGetConversation.mockResolvedValue(mockConversation);
      mockUpdateConversation.mockResolvedValue(undefined);

      // Act
      await updateConversationTitle(userId, conversationId, title);

      // Assert
      expect(storage.updateConversation).toHaveBeenCalledWith(conversationId, {
        title: 'New Conversation',
      });
    });

    it('should use default title when only whitespace provided', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = '   ';

      const mockConversation = {
        id: 1,
        userId: 'user-123',
        title: 'Old Title',
      };

      mockGetConversation.mockResolvedValue(mockConversation);
      mockUpdateConversation.mockResolvedValue(undefined);

      // Act
      await updateConversationTitle(userId, conversationId, title);

      // Assert
      expect(storage.updateConversation).toHaveBeenCalledWith(conversationId, {
        title: 'New Conversation',
      });
    });

    it('should use default title when null/undefined provided', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = null as any;

      const mockConversation = {
        id: 1,
        userId: 'user-123',
        title: 'Old Title',
      };

      mockGetConversation.mockResolvedValue(mockConversation);
      mockUpdateConversation.mockResolvedValue(undefined);

      // Act
      await updateConversationTitle(userId, conversationId, title);

      // Assert
      expect(storage.updateConversation).toHaveBeenCalledWith(conversationId, {
        title: 'New Conversation',
      });
    });

    it('should verify ownership before updating', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = 'New Title';

      const mockConversation = {
        id: 1,
        userId: 'different-user',
        title: 'Old Title',
      };

      mockGetConversation.mockResolvedValue(mockConversation);

      // Act & Assert
      await expect(
        updateConversationTitle(userId, conversationId, title)
      ).rejects.toThrow('Conversation not found');

      expect(storage.updateConversation).not.toHaveBeenCalled();
    });

    it('should throw error when conversation does not exist', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 999;
      const title = 'New Title';

      mockGetConversation.mockResolvedValue(null);

      // Act & Assert
      await expect(
        updateConversationTitle(userId, conversationId, title)
      ).rejects.toThrow('Conversation not found');

      expect(storage.updateConversation).not.toHaveBeenCalled();
    });

    it('should throw error when getConversation returns undefined', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = 'New Title';

      mockGetConversation.mockResolvedValue(undefined);

      // Act & Assert
      await expect(
        updateConversationTitle(userId, conversationId, title)
      ).rejects.toThrow('Conversation not found');

      expect(storage.updateConversation).not.toHaveBeenCalled();
    });

    it('should handle title with newlines', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = 'Title\nWith\nNewlines';

      const mockConversation = {
        id: 1,
        userId: 'user-123',
        title: 'Old Title',
      };

      mockGetConversation.mockResolvedValue(mockConversation);
      mockUpdateConversation.mockResolvedValue(undefined);

      // Act
      await updateConversationTitle(userId, conversationId, title);

      // Assert
      expect(storage.updateConversation).toHaveBeenCalledWith(conversationId, {
        title: 'Title\nWith\nNewlines',
      });
    });

    it('should handle title with special characters', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;
      const title = 'Title with @#$%^&* special chars!';

      const mockConversation = {
        id: 1,
        userId: 'user-123',
        title: 'Old Title',
      };

      mockGetConversation.mockResolvedValue(mockConversation);
      mockUpdateConversation.mockResolvedValue(undefined);

      // Act
      await updateConversationTitle(userId, conversationId, title);

      // Assert
      expect(storage.updateConversation).toHaveBeenCalledWith(conversationId, {
        title: 'Title with @#$%^&* special chars!',
      });
    });
  });

  describe('deleteConversation', () => {
    it('should delete conversation successfully', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;

      const mockConversation = {
        id: 1,
        userId: 'user-123',
        title: 'Test Conversation',
      };

      mockGetConversation.mockResolvedValue(mockConversation);
      mockDeleteConversation.mockResolvedValue(undefined);

      // Act
      await deleteConversation(userId, conversationId);

      // Assert
      expect(storage.getConversation).toHaveBeenCalledWith(conversationId);
      expect(storage.deleteConversation).toHaveBeenCalledWith(conversationId);
    });

    it('should verify ownership before deleting', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;

      const mockConversation = {
        id: 1,
        userId: 'different-user',
        title: 'Test Conversation',
      };

      mockGetConversation.mockResolvedValue(mockConversation);

      // Act & Assert
      await expect(
        deleteConversation(userId, conversationId)
      ).rejects.toThrow('Conversation not found');

      expect(storage.deleteConversation).not.toHaveBeenCalled();
    });

    it('should throw error when conversation does not exist', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 999;

      mockGetConversation.mockResolvedValue(null);

      // Act & Assert
      await expect(
        deleteConversation(userId, conversationId)
      ).rejects.toThrow('Conversation not found');

      expect(storage.deleteConversation).not.toHaveBeenCalled();
    });

    it('should throw error when getConversation returns undefined', async () => {
      // Arrange
      const userId = 'user-123';
      const conversationId = 1;

      mockGetConversation.mockResolvedValue(undefined);

      // Act & Assert
      await expect(
        deleteConversation(userId, conversationId)
      ).rejects.toThrow('Conversation not found');

      expect(storage.deleteConversation).not.toHaveBeenCalled();
    });
  });
});
