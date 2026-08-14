import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import type { ContentSyncService } from '../../../services/contentSyncService';
import { DriveSyncScheduler } from '../../../services/driveSyncScheduler';

jest.mock('../../../storage');
jest.mock('../../../utils/logger');
jest.mock('../../../services/driveChanges');

import { storage } from '../../../storage';
import { logger } from '../../../utils/logger';
import { syncDriveChanges, processChanges } from '../../../services/driveChanges';

describe('Sync Token Persistence', () => {
  let mockContentSyncService: jest.Mocked<ContentSyncService>;
  let mockStorage: jest.Mocked<typeof storage>;
  let mockSyncDriveChanges: jest.MockedFunction<typeof syncDriveChanges>;
  let mockProcessChanges: jest.MockedFunction<typeof processChanges>;

  beforeEach(() => {
    jest.clearAllMocks();

    mockContentSyncService = {
      syncDocumentContent: jest.fn(),
      syncMultipleDocuments: jest.fn(),
      syncStaleDocuments: jest.fn(),
    } as any;

    mockStorage = storage as jest.Mocked<typeof storage>;
    mockSyncDriveChanges = syncDriveChanges as jest.MockedFunction<typeof syncDriveChanges>;
    mockProcessChanges = processChanges as jest.MockedFunction<typeof processChanges>;

    // @ts-expect-error - Jest mock typing
    mockStorage.updateAuthProvider = jest.fn().mockResolvedValue(undefined);
    // @ts-expect-error - Jest mock typing
    mockStorage.getAuthProvider = jest.fn();
  });

  describe('DriveSyncScheduler.syncUser', () => {

    it('should save token with new startPageToken after processChanges succeeds', async () => {
      const userId = 'user123';
      const accessToken = 'access_token';
      const refreshToken = 'refresh_token';
      const newStartPageToken = 'new_token_456';

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [
          {
            fileId: 'doc1',
            removed: false,
            file: {
              id: 'doc1',
              name: 'Document 1',
              mimeType: 'application/vnd.google-apps.document',
              modifiedTime: '2023-11-17T10:00:00Z',
              trashed: false,
              headRevisionId: 'rev1',
            },
          },
        ],
      });

      mockProcessChanges.mockResolvedValue(undefined);

      const scheduler = new DriveSyncScheduler({
        contentSyncService: mockContentSyncService,
      });

      await (scheduler as any).syncUser(userId, accessToken, refreshToken);

      expect(mockSyncDriveChanges).toHaveBeenCalledWith(userId, accessToken, refreshToken);
      expect(mockProcessChanges).toHaveBeenCalledWith(
        userId,
        expect.any(Array),
        mockContentSyncService
      );

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          driveStartPageToken: newStartPageToken,
          lastDriveSyncAt: expect.any(Date),
          lastSyncError: null,
          lastSyncErrorAt: null,
          consecutiveSyncFailures: 0,
        })
      );
    });

    it('should NOT save token when processChanges throws error', async () => {
      const userId = 'user123';
      const accessToken = 'access_token';
      const newStartPageToken = 'new_token_456';

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [
          {
            fileId: 'doc1',
            removed: false,
            file: {
              id: 'doc1',
              name: 'Document 1',
              mimeType: 'application/vnd.google-apps.document',
              modifiedTime: '2023-11-17T10:00:00Z',
              trashed: false,
              headRevisionId: 'rev1',
            },
          },
        ],
      });

      const processError = new Error('Failed to process changes');
      mockProcessChanges.mockRejectedValue(processError);

      mockStorage.getAuthProvider.mockResolvedValue({
        userId,
        provider: 'google',
        providerUserId: 'google123',
        accessToken,
        consecutiveSyncFailures: 2,
      } as any);

      const scheduler = new DriveSyncScheduler({
        contentSyncService: mockContentSyncService,
      });

      await (scheduler as any).syncUser(userId, accessToken, undefined);

      expect(mockProcessChanges).toHaveBeenCalled();

      const updateCalls = (mockStorage.updateAuthProvider as jest.Mock).mock.calls;
      const tokenUpdateCall = updateCalls.find((call) =>
        call[2]?.driveStartPageToken !== undefined
      );
      expect(tokenUpdateCall).toBeUndefined();

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          lastSyncError: 'Failed to process changes',
          lastSyncErrorAt: expect.any(Date),
          consecutiveSyncFailures: 3,
        })
      );
    });

    it('should increment consecutiveSyncFailures on failure', async () => {
      const userId = 'user123';
      const accessToken = 'access_token';

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken: 'new_token',
        changes: [{ fileId: 'doc1', removed: false, file: { id: 'doc1' } } as any],
      });

      mockProcessChanges.mockRejectedValue(new Error('Sync failed'));

      mockStorage.getAuthProvider.mockResolvedValue({
        userId,
        provider: 'google',
        consecutiveSyncFailures: 0,
      } as any);

      const scheduler = new DriveSyncScheduler({
        contentSyncService: mockContentSyncService,
      });

      await (scheduler as any).syncUser(userId, accessToken, undefined);

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          consecutiveSyncFailures: 1,
        })
      );
    });

    it('should save token when no changes to process', async () => {
      const userId = 'user123';
      const accessToken = 'access_token';
      const newStartPageToken = 'new_token_789';

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [],
      });

      const scheduler = new DriveSyncScheduler({
        contentSyncService: mockContentSyncService,
      });

      await (scheduler as any).syncUser(userId, accessToken, undefined);

      expect(mockProcessChanges).not.toHaveBeenCalled();

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          driveStartPageToken: newStartPageToken,
          lastDriveSyncAt: expect.any(Date),
          lastSyncError: null,
          lastSyncErrorAt: null,
          consecutiveSyncFailures: 0,
        })
      );
    });
  });

  describe('OAuth callback background sync', () => {
    it('should save token after processChanges succeeds with changes', async () => {
      const userId = 'user123';
      const accessToken = 'access_token';
      const refreshToken = 'refresh_token';
      const newStartPageToken = 'oauth_new_token';

      mockStorage.getAuthProvider.mockResolvedValue({
        userId,
        provider: 'google',
        driveStartPageToken: 'old_token',
        accessToken,
        refreshToken,
      } as any);

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [
          {
            fileId: 'doc1',
            removed: false,
            file: {
              id: 'doc1',
              name: 'Document 1',
              mimeType: 'application/vnd.google-apps.document',
              modifiedTime: '2023-11-17T10:00:00Z',
              trashed: false,
              headRevisionId: 'rev1',
            },
          },
        ],
      });

      mockProcessChanges.mockResolvedValue(undefined);

      const { default: oauthSync } = await import('../../helpers/sync/oauthSyncHelper.helper');
      await oauthSync(userId, accessToken, refreshToken, mockContentSyncService);

      expect(mockProcessChanges).toHaveBeenCalledWith(
        userId,
        expect.any(Array),
        mockContentSyncService
      );

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          driveStartPageToken: newStartPageToken,
          lastDriveSyncAt: expect.any(Date),
          lastSyncError: null,
          lastSyncErrorAt: null,
          consecutiveSyncFailures: 0,
        })
      );
    });

    it('should save token when no changes to process', async () => {
      const userId = 'user123';
      const accessToken = 'access_token';
      const refreshToken = 'refresh_token';
      const newStartPageToken = 'oauth_new_token_no_changes';

      mockStorage.getAuthProvider.mockResolvedValue({
        userId,
        provider: 'google',
        driveStartPageToken: 'old_token',
        accessToken,
        refreshToken,
      } as any);

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [],
      });

      const { default: oauthSync } = await import('../../helpers/sync/oauthSyncHelper.helper');
      await oauthSync(userId, accessToken, refreshToken, mockContentSyncService);

      expect(mockProcessChanges).not.toHaveBeenCalled();

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          driveStartPageToken: newStartPageToken,
          lastDriveSyncAt: expect.any(Date),
          lastSyncError: null,
          lastSyncErrorAt: null,
          consecutiveSyncFailures: 0,
        })
      );
    });

    it('should NOT save token when processChanges fails', async () => {
      const userId = 'user123';
      const accessToken = 'access_token';
      const refreshToken = 'refresh_token';
      const newStartPageToken = 'should_not_be_saved';

      mockStorage.getAuthProvider.mockResolvedValue({
        userId,
        provider: 'google',
        driveStartPageToken: 'old_token',
        accessToken,
        refreshToken,
        consecutiveSyncFailures: 1,
      } as any);

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [
          {
            fileId: 'doc1',
            removed: false,
            file: { id: 'doc1', name: 'Doc', mimeType: 'application/vnd.google-apps.document' } as any,
          },
        ],
      });

      mockProcessChanges.mockRejectedValue(new Error('Processing failed'));

      const { default: oauthSync } = await import('../../helpers/sync/oauthSyncHelper.helper');
      
      try {
        await oauthSync(userId, accessToken, refreshToken, mockContentSyncService);
      } catch (error) {
      }

      const updateCalls = (mockStorage.updateAuthProvider as jest.Mock).mock.calls;
      const tokenUpdateCall = updateCalls.find((call) =>
        call[2]?.driveStartPageToken === newStartPageToken
      );
      expect(tokenUpdateCall).toBeUndefined();

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          lastSyncError: expect.any(String),
          lastSyncErrorAt: expect.any(Date),
          consecutiveSyncFailures: 2,
        })
      );
    });

    it('should clear error counters on successful sync', async () => {
      const userId = 'user123';
      const accessToken = 'access_token';
      const newStartPageToken = 'recovery_token';

      mockStorage.getAuthProvider.mockResolvedValue({
        userId,
        provider: 'google',
        driveStartPageToken: 'old_token',
        accessToken,
        lastSyncError: 'Previous error',
        consecutiveSyncFailures: 5,
      } as any);

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [
          {
            fileId: 'doc1',
            removed: false,
            file: { id: 'doc1', name: 'Doc', mimeType: 'application/vnd.google-apps.document' } as any,
          },
        ],
      });

      mockProcessChanges.mockResolvedValue(undefined);

      const { default: oauthSync } = await import('../../helpers/sync/oauthSyncHelper.helper');
      await oauthSync(userId, accessToken, undefined, mockContentSyncService);

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          driveStartPageToken: newStartPageToken,
          lastSyncError: null,
          lastSyncErrorAt: null,
          consecutiveSyncFailures: 0,
        })
      );
    });
  });

  describe('Webhook handler', () => {
    it('should save token after processChanges succeeds with changes', async () => {
      const userId = 'user123';
      const accessToken = 'webhook_access_token';
      const refreshToken = 'webhook_refresh_token';
      const newStartPageToken = 'webhook_new_token';

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [
          {
            fileId: 'doc1',
            removed: false,
            file: {
              id: 'doc1',
              name: 'Document 1',
              mimeType: 'application/vnd.google-apps.document',
              modifiedTime: '2023-11-17T10:00:00Z',
              trashed: false,
              headRevisionId: 'rev1',
            },
          },
        ],
      });

      mockProcessChanges.mockResolvedValue(undefined);

      const { default: webhookHandler } = await import('../../helpers/sync/webhookHelper.helper');
      await webhookHandler(userId, accessToken, refreshToken, mockContentSyncService);

      expect(mockSyncDriveChanges).toHaveBeenCalledWith(userId, accessToken, refreshToken);
      expect(mockProcessChanges).toHaveBeenCalledWith(
        userId,
        expect.any(Array),
        mockContentSyncService
      );

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          driveStartPageToken: newStartPageToken,
          lastDriveSyncAt: expect.any(Date),
        })
      );
    });

    it('should save token when no changes to process', async () => {
      const userId = 'user123';
      const accessToken = 'webhook_access_token';
      const newStartPageToken = 'webhook_token_no_changes';

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [],
      });

      const { default: webhookHandler } = await import('../../helpers/sync/webhookHelper.helper');
      await webhookHandler(userId, accessToken, undefined, mockContentSyncService);

      expect(mockProcessChanges).not.toHaveBeenCalled();

      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          driveStartPageToken: newStartPageToken,
          lastDriveSyncAt: expect.any(Date),
        })
      );
    });

    it('should NOT save token when processChanges fails', async () => {
      const userId = 'user123';
      const accessToken = 'webhook_access_token';
      const newStartPageToken = 'should_not_save_on_error';

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [
          {
            fileId: 'doc1',
            removed: false,
            file: { id: 'doc1', name: 'Doc', mimeType: 'application/vnd.google-apps.document' } as any,
          },
        ],
      });

      mockProcessChanges.mockRejectedValue(new Error('Webhook processing failed'));

      const { default: webhookHandler } = await import('../../helpers/sync/webhookHelper.helper');

      try {
        await webhookHandler(userId, accessToken, undefined, mockContentSyncService);
      } catch (error) {
      }

      const updateCalls = (mockStorage.updateAuthProvider as jest.Mock).mock.calls;
      const tokenUpdateCall = updateCalls.find((call) =>
        call[2]?.driveStartPageToken === newStartPageToken
      );
      expect(tokenUpdateCall).toBeUndefined();
    });

    it('should handle errors gracefully without saving token', async () => {
      const userId = 'user123';
      const accessToken = 'webhook_access_token';

      mockSyncDriveChanges.mockRejectedValue(new Error('Drive API error'));

      const { default: webhookHandler } = await import('../../helpers/sync/webhookHelper.helper');

      try {
        await webhookHandler(userId, accessToken, undefined, mockContentSyncService);
      } catch (error) {
      }

      const updateCalls = (mockStorage.updateAuthProvider as jest.Mock).mock.calls;
      const tokenUpdateCall = updateCalls.find((call) =>
        call[2]?.driveStartPageToken !== undefined
      );
      expect(tokenUpdateCall).toBeUndefined();
    });
  });

  describe('Token persistence verification', () => {
    it('should verify token is only saved after processChanges completes', async () => {
      const userId = 'user123';
      const accessToken = 'test_token';
      const newStartPageToken = 'verification_token';

      let processChangesCompleted = false;

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [
          { fileId: 'doc1', removed: false, file: { id: 'doc1' } as any },
        ],
      });

      mockProcessChanges.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        processChangesCompleted = true;
      });

      mockStorage.updateAuthProvider.mockImplementation(async (uid, provider, updates) => {
        if (updates.driveStartPageToken) {
          expect(processChangesCompleted).toBe(true);
        }
      });

      const scheduler = new DriveSyncScheduler({
        contentSyncService: mockContentSyncService,
      });

      await (scheduler as any).syncUser(userId, accessToken, undefined);

      expect(processChangesCompleted).toBe(true);
      expect(mockStorage.updateAuthProvider).toHaveBeenCalledWith(
        userId,
        'google',
        expect.objectContaining({
          driveStartPageToken: newStartPageToken,
        })
      );
    });

    it('should verify token is never saved when processChanges is interrupted', async () => {
      const userId = 'user123';
      const accessToken = 'test_token';
      const newStartPageToken = 'should_never_save';

      mockSyncDriveChanges.mockResolvedValue({
        newStartPageToken,
        changes: [
          { fileId: 'doc1', removed: false, file: { id: 'doc1' } as any },
        ],
      });

      mockProcessChanges.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        throw new Error('Interrupted during processing');
      });

      mockStorage.getAuthProvider.mockResolvedValue({
        userId,
        provider: 'google',
        consecutiveSyncFailures: 0,
      } as any);

      const scheduler = new DriveSyncScheduler({
        contentSyncService: mockContentSyncService,
      });

      await (scheduler as any).syncUser(userId, accessToken, undefined);

      const updateCalls = (mockStorage.updateAuthProvider as jest.Mock).mock.calls;
      const tokenSaveCall = updateCalls.find((call) =>
        call[2]?.driveStartPageToken === newStartPageToken
      );

      expect(tokenSaveCall).toBeUndefined();
    });
  });
});
