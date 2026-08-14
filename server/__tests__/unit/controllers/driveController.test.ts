import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import type { User, AuthProvider } from '../../../shared/schema';

// Mock dependencies before importing
jest.mock('../../../storage', () => ({
  storage: {
    getUserByDriveWatchChannelId: jest.fn(),
    getAuthProvider: jest.fn(),
    updateAuthProvider: jest.fn(),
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

jest.mock('../../../utils/errorClassification', () => ({
  isAuthError: jest.fn(),
}));

jest.mock('../../../services/driveChanges', () => ({
  syncDriveChanges: jest.fn(),
  processChanges: jest.fn(),
}));

jest.mock('../../../services/googleDrive', () => ({
  listGoogleDocs: jest.fn(),
}));

// Import mocked dependencies
import { storage } from '../../../storage';
import { logger } from '../../../utils/logger';
import { isAuthError } from '../../../utils/errorClassification';
import { syncDriveChanges, processChanges } from '../../../services/driveChanges';
import { listGoogleDocs } from '../../../services/googleDrive';

// Import functions under test
import { handleDriveWebhook, listGoogleDriveDocuments } from '../../../controllers/driveController';

// Type the mocked functions
const mockGetUserByDriveWatchChannelId = storage.getUserByDriveWatchChannelId as jest.MockedFunction<(channelId: string) => Promise<{ user: User; authProvider: AuthProvider } | undefined>>;
const mockGetAuthProvider = storage.getAuthProvider as jest.MockedFunction<(userId: string, provider: string) => Promise<AuthProvider | undefined>>;
const mockUpdateAuthProvider = storage.updateAuthProvider as jest.MockedFunction<(userId: string, provider: string, updates: Partial<AuthProvider>) => Promise<AuthProvider>>;
const mockIsAuthError = isAuthError as jest.MockedFunction<(error: any) => boolean>;
const mockSyncDriveChanges = syncDriveChanges as jest.MockedFunction<typeof syncDriveChanges>;
const mockProcessChanges = processChanges as jest.MockedFunction<typeof processChanges>;
const mockListGoogleDocs = listGoogleDocs as jest.MockedFunction<typeof listGoogleDocs>;

describe('driveController', () => {
  let mockDeps: any;

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock dependencies
    mockDeps = {
      getContentSyncService: jest.fn().mockReturnValue({
        syncDocumentContent: jest.fn(),
      }),
    };
  });

  describe('handleDriveWebhook', () => {
    it('should handle sync notification and return early', async () => {
      // Act
      await handleDriveWebhook('channel-123', 'sync', mockDeps);

      // Assert
      expect(logger.info).toHaveBeenCalledWith(
        '[DriveWebhook] Sync notification received, channel verified'
      );
      expect(storage.getUserByDriveWatchChannelId).not.toHaveBeenCalled();
    });

    it('should skip processing when no channel ID provided', async () => {
      // Act
      await handleDriveWebhook(undefined, 'update', mockDeps);

      // Assert
      expect(logger.info).toHaveBeenCalledWith(
        '[DriveWebhook] No channel ID in webhook, skipping'
      );
      expect(storage.getUserByDriveWatchChannelId).not.toHaveBeenCalled();
    });

    it('should skip processing when user not found for channel ID', async () => {
      // Arrange
      mockGetUserByDriveWatchChannelId.mockResolvedValue(undefined);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert
      expect(storage.getUserByDriveWatchChannelId).toHaveBeenCalledWith('channel-123');
      expect(logger.info).toHaveBeenCalledWith(
        '[DriveWebhook] No user found for channel ID: channel-123'
      );
      expect(syncDriveChanges).not.toHaveBeenCalled();
    });

    it('should skip processing when user has no access token', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: null,
          refreshToken: 'refresh-token',
        },
      };

      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert
      expect(logger.info).toHaveBeenCalledWith(
        '[DriveWebhook] User user-123 has no access token, skipping sync'
      );
      expect(syncDriveChanges).not.toHaveBeenCalled();
    });

    it('should successfully sync changes and update token', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: 'access-token',
          refreshToken: 'refresh-token',
        },
      };

      const mockSyncResult = {
        changes: [
          { fileId: 'file1', removed: false, file: { id: 'file1', name: 'Document 1', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2024-01-01T00:00:00Z', trashed: false } },
          { fileId: 'file2', removed: false, file: { id: 'file2', name: 'Document 2', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2024-01-02T00:00:00Z', trashed: false } },
        ],
        newStartPageToken: 'new-token-456',
      };

      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);
      mockSyncDriveChanges.mockResolvedValue(mockSyncResult);
      mockProcessChanges.mockResolvedValue(undefined);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert
      expect(syncDriveChanges).toHaveBeenCalledWith(
        'user-123',
        'access-token',
        'refresh-token'
      );
      expect(processChanges).toHaveBeenCalledWith(
        'user-123',
        mockSyncResult.changes,
        mockDeps.getContentSyncService()
      );
      expect(storage.updateAuthProvider).toHaveBeenCalledWith('user-123', 'google', {
        driveStartPageToken: 'new-token-456',
        lastDriveSyncAt: expect.any(Date),
        lastSyncError: null,
        lastSyncErrorAt: null,
        consecutiveSyncFailures: 0,
      });
    });

    it('should skip processChanges when no changes found', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: 'access-token',
          refreshToken: 'refresh-token',
        },
      };

      const mockSyncResult = {
        changes: [],
        newStartPageToken: 'new-token-456',
      };

      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);
      mockSyncDriveChanges.mockResolvedValue(mockSyncResult);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert
      expect(logger.info).toHaveBeenCalledWith(
        '[DriveWebhook] No changes found for user user-123'
      );
      expect(processChanges).not.toHaveBeenCalled();
      expect(storage.updateAuthProvider).toHaveBeenCalledWith('user-123', 'google', {
        driveStartPageToken: 'new-token-456',
        lastDriveSyncAt: expect.any(Date),
        lastSyncError: null,
        lastSyncErrorAt: null,
        consecutiveSyncFailures: 0,
      });
    });

    it('should handle auth errors by clearing tokens and NOT rethrowing', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: 'access-token',
          refreshToken: 'refresh-token',
          consecutiveSyncFailures: 2,
        },
      };

      const authError = new Error('Token expired');
      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);
      mockSyncDriveChanges.mockRejectedValue(authError);
      mockIsAuthError.mockReturnValue(true);
      mockGetAuthProvider.mockResolvedValue(mockUserAuth.authProvider);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert - should NOT throw
      expect(isAuthError).toHaveBeenCalledWith(authError);
      expect(storage.updateAuthProvider).toHaveBeenCalledWith('user-123', 'google', {
        accessToken: null,
        refreshToken: null,
        driveWatchChannelId: null,
        driveWatchExpiration: null,
        lastSyncError: 'Token expired',
        lastSyncErrorAt: expect.any(Date),
        consecutiveSyncFailures: 3,
      });
      expect(logger.error).toHaveBeenCalledWith(
        '[DriveWebhook] Sync error for user user-123:',
        authError
      );
    });

    it('should handle auth errors with default message when error message is missing', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: 'access-token',
          refreshToken: 'refresh-token',
          consecutiveSyncFailures: 0,
        },
      };

      const authError = new Error();
      authError.message = '';
      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);
      mockSyncDriveChanges.mockRejectedValue(authError);
      mockIsAuthError.mockReturnValue(true);
      mockGetAuthProvider.mockResolvedValue(mockUserAuth.authProvider);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert
      expect(storage.updateAuthProvider).toHaveBeenCalledWith('user-123', 'google', {
        accessToken: null,
        refreshToken: null,
        driveWatchChannelId: null,
        driveWatchExpiration: null,
        lastSyncError: 'Google authentication expired',
        lastSyncErrorAt: expect.any(Date),
        consecutiveSyncFailures: 1,
      });
    });

    it('should handle non-auth errors by updating failure count and NOT rethrowing', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: 'access-token',
          refreshToken: 'refresh-token',
          consecutiveSyncFailures: 1,
        },
      };

      const syncError = new Error('Network timeout');
      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);
      mockSyncDriveChanges.mockRejectedValue(syncError);
      mockIsAuthError.mockReturnValue(false);
      mockGetAuthProvider.mockResolvedValue(mockUserAuth.authProvider);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert - should NOT throw
      expect(isAuthError).toHaveBeenCalledWith(syncError);
      expect(storage.updateAuthProvider).toHaveBeenCalledWith('user-123', 'google', {
        lastSyncError: 'Network timeout',
        lastSyncErrorAt: expect.any(Date),
        consecutiveSyncFailures: 2,
      });
      expect(logger.error).toHaveBeenCalledWith(
        '[DriveWebhook] Sync error for user user-123:',
        syncError
      );
    });

    it('should handle non-auth errors with default message', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: 'access-token',
          consecutiveSyncFailures: 0,
        },
      };

      const syncError = new Error();
      syncError.message = '';
      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);
      mockSyncDriveChanges.mockRejectedValue(syncError);
      mockIsAuthError.mockReturnValue(false);
      mockGetAuthProvider.mockResolvedValue(mockUserAuth.authProvider);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert
      expect(storage.updateAuthProvider).toHaveBeenCalledWith('user-123', 'google', {
        lastSyncError: 'Sync failed',
        lastSyncErrorAt: expect.any(Date),
        consecutiveSyncFailures: 1,
      });
    });

    it('should log error when updateAuthProvider fails during auth error handling', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: 'access-token',
          consecutiveSyncFailures: 0,
        },
      };

      const authError = new Error('Token expired');
      const storageError = new Error('Database error');
      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);
      mockSyncDriveChanges.mockRejectedValue(authError);
      mockIsAuthError.mockReturnValue(true);
      mockGetAuthProvider.mockResolvedValue(mockUserAuth.authProvider);
      mockUpdateAuthProvider.mockRejectedValue(storageError);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert
      expect(logger.error).toHaveBeenCalledWith(
        '[DriveWebhook] Failed to update auth provider:',
        storageError
      );
    });

    it('should log error when updateAuthProvider fails during non-auth error handling', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: 'access-token',
          consecutiveSyncFailures: 0,
        },
      };

      const syncError = new Error('Network error');
      const storageError = new Error('Database error');
      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);
      mockSyncDriveChanges.mockRejectedValue(syncError);
      mockIsAuthError.mockReturnValue(false);
      mockGetAuthProvider.mockResolvedValue(mockUserAuth.authProvider);
      mockUpdateAuthProvider.mockRejectedValue(storageError);

      // Act
      await handleDriveWebhook('channel-123', 'update', mockDeps);

      // Assert
      expect(logger.error).toHaveBeenCalledWith(
        '[DriveWebhook] Failed to update error state:',
        storageError
      );
    });

    it('should throw error if ContentSyncService not initialized', async () => {
      // Arrange
      const mockUserAuth = {
        user: { id: 'user-123', email: 'test@example.com' },
        authProvider: {
          accessToken: 'access-token',
          refreshToken: 'refresh-token',
          consecutiveSyncFailures: 0,
        },
      };

      const mockSyncResult = {
        changes: [{ fileId: 'file1', removed: false, file: { id: 'file1', name: 'Document 1', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2024-01-01T00:00:00Z', trashed: false } }],
        newStartPageToken: 'new-token-456',
      };

      const depsWithoutService = {
        getContentSyncService: jest.fn().mockReturnValue(null),
      };

      mockGetUserByDriveWatchChannelId.mockResolvedValue(mockUserAuth);
      mockSyncDriveChanges.mockResolvedValue(mockSyncResult);
      mockIsAuthError.mockReturnValue(false);
      mockGetAuthProvider.mockResolvedValue(mockUserAuth.authProvider);

      // Act
      await handleDriveWebhook('channel-123', 'update', depsWithoutService);

      // Assert - error should be logged and handled
      expect(logger.error).toHaveBeenCalledWith(
        '[DriveWebhook] Sync error for user user-123:',
        expect.objectContaining({
          message: 'ContentSyncService not initialized',
        })
      );
    });
  });

  describe('listGoogleDriveDocuments', () => {
    it('should list Google Drive documents successfully', async () => {
      // Arrange
      const userId = 'user-123';
      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockDocuments = [
        { id: 'doc1', name: 'Document 1', url: 'https://docs.google.com/document/d/doc1', isFolder: false },
        { id: 'doc2', name: 'Document 2', url: 'https://docs.google.com/document/d/doc2', isFolder: false },
      ];

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockListGoogleDocs.mockResolvedValue(mockDocuments);

      // Act
      const result = await listGoogleDriveDocuments(userId);

      // Assert
      expect(storage.getAuthProvider).toHaveBeenCalledWith(userId, 'google');
      expect(listGoogleDocs).toHaveBeenCalledWith(
        userId,
        'access-token',
        'refresh-token',
        undefined
      );
      expect(result).toEqual(mockDocuments);
    });

    it('should list Google Drive documents in specific folder', async () => {
      // Arrange
      const userId = 'user-123';
      const folderId = 'folder-456';
      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockDocuments = [
        { id: 'doc1', name: 'Document 1', url: 'https://docs.google.com/document/d/doc1', isFolder: false },
      ];

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockListGoogleDocs.mockResolvedValue(mockDocuments);

      // Act
      const result = await listGoogleDriveDocuments(userId, folderId);

      // Assert
      expect(listGoogleDocs).toHaveBeenCalledWith(
        userId,
        'access-token',
        'refresh-token',
        'folder-456'
      );
      expect(result).toEqual(mockDocuments);
    });

    it('should throw GOOGLE_AUTH_REQUIRED when no auth provider', async () => {
      // Arrange
      const userId = 'user-123';
      mockGetAuthProvider.mockResolvedValue(null);

      // Act & Assert
      try {
        await listGoogleDriveDocuments(userId);
        throw new Error('Expected error to be thrown');
      } catch (error: any) {
        expect(error.code).toBe('GOOGLE_AUTH_REQUIRED');
      }
      expect(listGoogleDocs).not.toHaveBeenCalled();
    });

    it('should throw GOOGLE_AUTH_REQUIRED when no access token', async () => {
      // Arrange
      const userId = 'user-123';
      const mockGoogleAuth = {
        accessToken: null,
        refreshToken: 'refresh-token',
      };

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);

      // Act & Assert
      try {
        await listGoogleDriveDocuments(userId);
        throw new Error('Expected error to be thrown');
      } catch (error: any) {
        expect(error.code).toBe('GOOGLE_AUTH_REQUIRED');
      }
      expect(listGoogleDocs).not.toHaveBeenCalled();
    });

    it('should pass undefined refresh token if not present', async () => {
      // Arrange
      const userId = 'user-123';
      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: null,
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockDocuments = [{ id: 'doc1', name: 'Document 1', url: 'https://docs.google.com/document/d/doc1', isFolder: false }];

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockListGoogleDocs.mockResolvedValue(mockDocuments);

      // Act
      await listGoogleDriveDocuments(userId);

      // Assert
      expect(listGoogleDocs).toHaveBeenCalledWith(
        userId,
        'access-token',
        undefined,
        undefined
      );
    });
  });
});
