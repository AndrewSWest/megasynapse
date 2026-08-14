import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { ContentSyncService } from '../../../services/contentSyncService';

describe('ContentSyncService', () => {
  let contentSyncService: ContentSyncService;
  let mockDriveClient: any;
  let mockEmbeddingJobService: any;
  let mockStorage: any;

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock Drive client
    mockDriveClient = {
      getDocumentContent: jest.fn(),
    };

    // Mock embedding job service
    mockEmbeddingJobService = {
      // @ts-expect-error - Jest mock typing
      enqueueJob: jest.fn().mockResolvedValue(undefined),
    };

    // Mock storage
    mockStorage = {
      getAuthProvider: jest.fn(),
      // @ts-expect-error - Jest mock typing
      updateDocument: jest.fn().mockResolvedValue({}),
      getDocumentEmbeddingStatus: jest.fn(),
      getStaleDocuments: jest.fn(),
      getDocument: jest.fn(),
    };

    contentSyncService = new ContentSyncService(
      mockDriveClient,
      mockEmbeddingJobService,
      mockStorage
    );
  });

  describe('syncDocumentContent', () => {
    it('should sync content successfully and queue embedding job', async () => {
      const documentId = 1;
      const googleDocId = 'doc123';
      const userId = 'user1';
      const mockContent = 'Test document content';

      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      mockDriveClient.getDocumentContent.mockResolvedValue(mockContent);
      mockStorage.getDocumentEmbeddingStatus.mockResolvedValue(null);

      const result = await contentSyncService.syncDocumentContent(
        documentId,
        googleDocId,
        userId
      );

      expect(result).toEqual({ success: true });

      // Verify storage.getAuthProvider was called with correct arguments
      expect(mockStorage.getAuthProvider).toHaveBeenCalledWith(userId, 'google');

      // Verify Drive client was called with correct arguments
      expect(mockDriveClient.getDocumentContent).toHaveBeenCalledWith(
        googleDocId,
        {
          id: userId,
          accessToken: 'token123',
          refreshToken: 'refresh123',
        }
      );

      // Verify database was updated with content
      expect(mockStorage.updateDocument).toHaveBeenCalledWith(documentId, {
        content: mockContent,
      });

      // Verify embedding job was queued
      expect(mockEmbeddingJobService.enqueueJob).toHaveBeenCalledWith(
        documentId,
        userId,
        'document_updated'
      );

      // Verify lastSyncedAt was updated
      expect(mockStorage.updateDocument).toHaveBeenCalledWith(documentId, {
        lastSyncedAt: expect.any(Date),
      });
    });

    it('should return error if auth provider not found', async () => {
      mockStorage.getAuthProvider.mockResolvedValue(null);

      const result = await contentSyncService.syncDocumentContent(
        1,
        'doc123',
        'user1'
      );

      expect(result).toEqual({
        success: false,
        error: 'GOOGLE_AUTH_EXPIRED',
      });

      expect(mockDriveClient.getDocumentContent).not.toHaveBeenCalled();
    });

    it('should return error if access token is missing', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: null,
      });

      const result = await contentSyncService.syncDocumentContent(
        1,
        'doc123',
        'user1'
      );

      expect(result).toEqual({
        success: false,
        error: 'GOOGLE_AUTH_EXPIRED',
      });
    });

    it('should handle Drive API errors gracefully', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
      });

      const driveError = new Error('Drive API error');
      (driveError as any).status = 500;
      mockDriveClient.getDocumentContent.mockRejectedValue(driveError);

      const result = await contentSyncService.syncDocumentContent(
        1,
        'doc123',
        'user1'
      );

      expect(result.success).toBe(false);
      expect(result.error).toBe('SERVER_ERROR');
      expect(mockStorage.updateDocument).not.toHaveBeenCalled();
    });

    it('should skip embedding job if already in progress', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
      });

      mockDriveClient.getDocumentContent.mockResolvedValue('content');
      mockStorage.getDocumentEmbeddingStatus.mockResolvedValue({
        status: 'embedding',
      });

      const result = await contentSyncService.syncDocumentContent(
        1,
        'doc123',
        'user1'
      );

      expect(result).toEqual({ success: true });
      expect(mockEmbeddingJobService.enqueueJob).not.toHaveBeenCalled();
    });

    it('should classify 401 error as AUTH_EXPIRED', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
      });

      const authError = new Error('Unauthorized');
      (authError as any).status = 401;
      mockDriveClient.getDocumentContent.mockRejectedValue(authError);

      const result = await contentSyncService.syncDocumentContent(
        1,
        'doc123',
        'user1'
      );

      expect(result.error).toBe('GOOGLE_AUTH_EXPIRED');
    });

    it('should classify 403 error as PERMISSION_DENIED', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
      });

      const permError = new Error('Forbidden');
      (permError as any).status = 403;
      mockDriveClient.getDocumentContent.mockRejectedValue(permError);

      const result = await contentSyncService.syncDocumentContent(
        1,
        'doc123',
        'user1'
      );

      expect(result.error).toBe('PERMISSION_DENIED');
    });

    it('should classify 404 error as DOCUMENT_NOT_FOUND', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
      });

      const notFoundError = new Error('Not Found');
      (notFoundError as any).status = 404;
      mockDriveClient.getDocumentContent.mockRejectedValue(notFoundError);

      const result = await contentSyncService.syncDocumentContent(
        1,
        'doc123',
        'user1'
      );

      expect(result.error).toBe('DOCUMENT_NOT_FOUND');
    });

    it('should classify 429 error as RATE_LIMITED', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
      });

      const rateLimitError = new Error('Too Many Requests');
      (rateLimitError as any).status = 429;
      mockDriveClient.getDocumentContent.mockRejectedValue(rateLimitError);

      const result = await contentSyncService.syncDocumentContent(
        1,
        'doc123',
        'user1'
      );

      expect(result.error).toBe('RATE_LIMITED');
    });
  });

  describe('syncMultipleDocuments', () => {
    it('should sync multiple documents and track results', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
      });
      mockDriveClient.getDocumentContent.mockResolvedValue('content');
      mockStorage.getDocumentEmbeddingStatus.mockResolvedValue(null);

      const documents = [
        { id: 1, googleDocId: 'doc1', userId: 'user1' },
        { id: 2, googleDocId: 'doc2', userId: 'user1' },
      ];

      const result = await contentSyncService.syncMultipleDocuments(documents);

      expect(result.successful).toBe(2);
      expect(result.failed).toBe(0);
      expect(result.errors).toHaveLength(0);
    });

    it('should track failed documents', async () => {
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
      });

      // First doc succeeds, second fails
      mockDriveClient.getDocumentContent
        .mockResolvedValueOnce('content')
        .mockRejectedValueOnce(new Error('Sync failed'));

      mockStorage.getDocumentEmbeddingStatus.mockResolvedValue(null);

      const documents = [
        { id: 1, googleDocId: 'doc1', userId: 'user1' },
        { id: 2, googleDocId: 'doc2', userId: 'user1' },
      ];

      const result = await contentSyncService.syncMultipleDocuments(documents);

      expect(result.successful).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toEqual({
        documentId: 2,
        error: 'UNKNOWN_ERROR',
      });
    });
  });

  describe('syncStaleDocuments', () => {
    it('should sync stale documents up to the limit', async () => {
      const staleDocuments = [
        { id: 1, googleDocId: 'doc1', userId: 'user1' },
        { id: 2, googleDocId: 'doc2', userId: 'user1' },
      ];

      mockStorage.getStaleDocuments.mockResolvedValue(staleDocuments);
      mockStorage.getAuthProvider.mockResolvedValue({
        accessToken: 'token123',
      });
      mockDriveClient.getDocumentContent.mockResolvedValue('content');
      mockStorage.getDocumentEmbeddingStatus.mockResolvedValue(null);

      const result = await contentSyncService.syncStaleDocuments(50);

      expect(mockStorage.getStaleDocuments).toHaveBeenCalledWith(50);
      expect(result.successful).toBe(2);
      expect(result.failed).toBe(0);
    });

    it('should return empty result if no stale documents', async () => {
      mockStorage.getStaleDocuments.mockResolvedValue([]);

      const result = await contentSyncService.syncStaleDocuments(50);

      expect(result.successful).toBe(0);
      expect(result.failed).toBe(0);
      expect(result.errors).toHaveLength(0);
    });

    it('should handle errors in getStaleDocuments', async () => {
      mockStorage.getStaleDocuments.mockRejectedValue(
        new Error('Database error')
      );

      const result = await contentSyncService.syncStaleDocuments(50);

      expect(result.successful).toBe(0);
      expect(result.failed).toBe(0);
      expect(result.errors).toHaveLength(0);
    });
  });
});
