import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { processChanges } from '../../../services/driveChanges';
import type { ContentSyncService } from '../../../services/contentSyncService';

jest.mock('../../../storage');
jest.mock('../../../utils/logger');

import { storage } from '../../../storage';
import { logger } from '../../../utils/logger';

describe('processChanges', () => {
  let mockContentSyncService: jest.Mocked<ContentSyncService>;
  let mockStorage: jest.Mocked<typeof storage>;
  let mockLogger: jest.Mocked<typeof logger>;

  beforeEach(() => {
    jest.clearAllMocks();

    mockContentSyncService = {
      syncDocumentContent: jest.fn(),
      syncMultipleDocuments: jest.fn(),
      syncStaleDocuments: jest.fn(),
    } as any;

    mockStorage = storage as jest.Mocked<typeof storage>;
    mockLogger = logger as jest.Mocked<typeof logger>;

    // @ts-expect-error - Jest mock typing
    mockStorage.getUserDocuments = jest.fn().mockResolvedValue([]);
    // @ts-expect-error - Jest mock typing
    mockStorage.deleteDocument = jest.fn().mockResolvedValue(undefined);
    // @ts-expect-error - Jest mock typing
    mockStorage.updateDocument = jest.fn().mockResolvedValue({});
  });

  describe('successful processing', () => {
    it('should process all changes successfully when all operations succeed', async () => {
      const userId = 'user123';
      
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1', driveRevisionId: 'rev1' },
        { id: 2, googleDocId: 'doc2', title: 'Document 2', driveRevisionId: 'rev2' },
        { id: 3, googleDocId: 'doc3', title: 'Document 3', driveRevisionId: 'rev3' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);
      mockContentSyncService.syncDocumentContent.mockResolvedValue({ success: true });

      const changes = [
        {
          fileId: 'doc1',
          removed: true,
        },
        {
          fileId: 'doc2',
          removed: false,
          file: {
            id: 'doc2',
            name: 'Document 2 Updated',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev2-new',
          },
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockStorage.getUserDocuments).toHaveBeenCalledWith(userId);
      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(1);
      expect(mockContentSyncService.syncDocumentContent).toHaveBeenCalledWith(
        2,
        'doc2',
        userId
      );
      expect(mockStorage.updateDocument).toHaveBeenCalledWith(2, {
        driveRevisionId: 'rev2-new',
      });
    });

    it('should handle file deletions when removed flag is true', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      const changes = [
        {
          fileId: 'doc1',
          removed: true,
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(1);
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('was removed or trashed - deleting local copy')
      );
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('Successfully deleted document 1')
      );
    });

    it('should handle trashed files', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 2, googleDocId: 'doc2', title: 'Document 2' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      const changes = [
        {
          fileId: 'doc2',
          removed: false,
          file: {
            id: 'doc2',
            name: 'Document 2',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: true,
          },
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(2);
    });

    it('should skip changes for documents not tracked by the user', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      const changes = [
        {
          fileId: 'doc-unknown',
          removed: false,
          file: {
            id: 'doc-unknown',
            name: 'Unknown Document',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev-new',
          },
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockStorage.deleteDocument).not.toHaveBeenCalled();
      expect(mockContentSyncService.syncDocumentContent).not.toHaveBeenCalled();
      expect(mockStorage.updateDocument).not.toHaveBeenCalled();
    });

    it('should skip sync when revision has not changed', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1', driveRevisionId: 'rev1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      const changes = [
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
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockContentSyncService.syncDocumentContent).not.toHaveBeenCalled();
      expect(mockStorage.updateDocument).not.toHaveBeenCalled();
    });
  });

  describe('content sync', () => {
    it('should trigger content sync when revision changes', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1', driveRevisionId: 'rev1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);
      mockContentSyncService.syncDocumentContent.mockResolvedValue({ success: true });

      const changes = [
        {
          fileId: 'doc1',
          removed: false,
          file: {
            id: 'doc1',
            name: 'Document 1',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev1-new',
          },
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('has new revision: rev1-new (current: rev1)')
      );
      expect(mockContentSyncService.syncDocumentContent).toHaveBeenCalledWith(
        1,
        'doc1',
        userId
      );
    });

    it('should update revision ID only after successful content sync', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1', driveRevisionId: 'rev1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);
      mockContentSyncService.syncDocumentContent.mockResolvedValue({ success: true });

      const changes = [
        {
          fileId: 'doc1',
          removed: false,
          file: {
            id: 'doc1',
            name: 'Document 1',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev1-new',
          },
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockStorage.updateDocument).toHaveBeenCalledWith(1, {
        driveRevisionId: 'rev1-new',
      });
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('Successfully synced document 1, updated revision to rev1-new')
      );
    });

    it('should not update revision ID when content sync fails', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1', driveRevisionId: 'rev1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);
      mockContentSyncService.syncDocumentContent.mockResolvedValue({
        success: false,
        error: 'RATE_LIMITED',
      });

      const changes = [
        {
          fileId: 'doc1',
          removed: false,
          file: {
            id: 'doc1',
            name: 'Document 1',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev1-new',
          },
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockStorage.updateDocument).not.toHaveBeenCalled();
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to sync content for document 1: RATE_LIMITED')
      );
    });

    it('should process multiple revision changes in a single batch', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1', driveRevisionId: 'rev1' },
        { id: 2, googleDocId: 'doc2', title: 'Document 2', driveRevisionId: 'rev2' },
        { id: 3, googleDocId: 'doc3', title: 'Document 3', driveRevisionId: 'rev3' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);
      mockContentSyncService.syncDocumentContent.mockResolvedValue({ success: true });

      const changes = [
        {
          fileId: 'doc1',
          removed: false,
          file: {
            id: 'doc1',
            name: 'Document 1',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev1-new',
          },
        },
        {
          fileId: 'doc2',
          removed: false,
          file: {
            id: 'doc2',
            name: 'Document 2',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev2-new',
          },
        },
        {
          fileId: 'doc3',
          removed: false,
          file: {
            id: 'doc3',
            name: 'Document 3',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev3-new',
          },
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockContentSyncService.syncDocumentContent).toHaveBeenCalledTimes(3);
      expect(mockStorage.updateDocument).toHaveBeenCalledTimes(3);
      expect(mockStorage.updateDocument).toHaveBeenCalledWith(1, { driveRevisionId: 'rev1-new' });
      expect(mockStorage.updateDocument).toHaveBeenCalledWith(2, { driveRevisionId: 'rev2-new' });
      expect(mockStorage.updateDocument).toHaveBeenCalledWith(3, { driveRevisionId: 'rev3-new' });
    });
  });

  describe('partial deletion failures', () => {
    it('should continue processing other changes when a deletion fails', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1' },
        { id: 2, googleDocId: 'doc2', title: 'Document 2', driveRevisionId: 'rev2' },
        { id: 3, googleDocId: 'doc3', title: 'Document 3' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      mockStorage.deleteDocument.mockImplementation((docId: number) => {
        if (docId === 1) {
          return Promise.reject(new Error('Database constraint violation'));
        }
        return Promise.resolve();
      });

      mockContentSyncService.syncDocumentContent.mockResolvedValue({ success: true });

      const changes = [
        {
          fileId: 'doc1',
          removed: true,
        },
        {
          fileId: 'doc2',
          removed: false,
          file: {
            id: 'doc2',
            name: 'Document 2',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev2-new',
          },
        },
        {
          fileId: 'doc3',
          removed: true,
        },
      ];

      await expect(processChanges(userId, changes, mockContentSyncService)).rejects.toThrow();

      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(1);
      expect(mockContentSyncService.syncDocumentContent).toHaveBeenCalledWith(2, 'doc2', userId);
      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(3);
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('Successfully deleted document 3')
      );
    });

    it('should process all changes even when multiple deletions fail', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1' },
        { id: 2, googleDocId: 'doc2', title: 'Document 2' },
        { id: 3, googleDocId: 'doc3', title: 'Document 3' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      mockStorage.deleteDocument.mockImplementation((docId: number) => {
        if (docId === 1 || docId === 3) {
          return Promise.reject(new Error('Deletion failed'));
        }
        return Promise.resolve();
      });

      const changes = [
        { fileId: 'doc1', removed: true },
        { fileId: 'doc2', removed: true },
        { fileId: 'doc3', removed: true },
      ];

      await expect(processChanges(userId, changes, mockContentSyncService)).rejects.toThrow();

      expect(mockStorage.deleteDocument).toHaveBeenCalledTimes(3);
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('Successfully deleted document 2')
      );
    });
  });

  describe('failed deletions aggregation', () => {
    it('should collect all failed document IDs and throw error at the end', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1' },
        { id: 2, googleDocId: 'doc2', title: 'Document 2' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      mockStorage.deleteDocument.mockImplementation((docId: number) => {
        if (docId === 1) {
          return Promise.reject(new Error('Foreign key constraint'));
        }
        if (docId === 2) {
          return Promise.reject(new Error('Lock timeout'));
        }
        return Promise.resolve();
      });

      const changes = [
        { fileId: 'doc1', removed: true },
        { fileId: 'doc2', removed: true },
      ];

      await expect(processChanges(userId, changes, mockContentSyncService)).rejects.toThrow(
        /Failed to delete 2 document\(s\)/
      );
    });

    it('should include error details in aggregated error message', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 5, googleDocId: 'doc5', title: 'Document 5' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      mockStorage.deleteDocument.mockRejectedValue(
        new Error('Cannot delete: referenced by embeddings')
      );

      const changes = [
        { fileId: 'doc5', removed: true },
      ];

      await expect(processChanges(userId, changes, mockContentSyncService)).rejects.toThrow(
        /doc 5 \(Cannot delete: referenced by embeddings\)/
      );
    });

    it('should not throw error when all deletions succeed', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1' },
        { id: 2, googleDocId: 'doc2', title: 'Document 2' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);
      mockStorage.deleteDocument.mockResolvedValue(undefined);

      const changes = [
        { fileId: 'doc1', removed: true },
        { fileId: 'doc2', removed: true },
      ];

      await expect(processChanges(userId, changes, mockContentSyncService)).resolves.not.toThrow();

      expect(mockStorage.deleteDocument).toHaveBeenCalledTimes(2);
    });
  });

  describe('error logging', () => {
    it('should log individual deletion failures without crashing the batch', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1' },
        { id: 2, googleDocId: 'doc2', title: 'Document 2' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      const deletionError = new Error('Database error');
      mockStorage.deleteDocument.mockImplementation((docId: number) => {
        if (docId === 1) {
          return Promise.reject(deletionError);
        }
        return Promise.resolve();
      });

      const changes = [
        { fileId: 'doc1', removed: true },
        { fileId: 'doc2', removed: true },
      ];

      await expect(processChanges(userId, changes, mockContentSyncService)).rejects.toThrow();

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to delete document 1'),
        deletionError
      );

      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(1);
      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(2);
    });

    it('should log errors for general change processing failures', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1', driveRevisionId: 'rev1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      const syncError = new Error('Network timeout');
      mockContentSyncService.syncDocumentContent.mockRejectedValue(syncError);

      const changes = [
        {
          fileId: 'doc1',
          removed: false,
          file: {
            id: 'doc1',
            name: 'Document 1',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
            headRevisionId: 'rev1-new',
          },
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to process change for file doc1'),
        syncError
      );
    });

    it('should log aggregated error when deletions fail', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);
      mockStorage.deleteDocument.mockRejectedValue(new Error('Test error'));

      const changes = [
        { fileId: 'doc1', removed: true },
      ];

      await expect(processChanges(userId, changes, mockContentSyncService)).rejects.toThrow();

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to delete 1 document(s)')
      );
    });
  });

  describe('edge cases', () => {
    it('should handle empty changes array', async () => {
      const userId = 'user123';
      mockStorage.getUserDocuments.mockResolvedValue([]);

      await processChanges(userId, [], mockContentSyncService);

      expect(mockStorage.getUserDocuments).toHaveBeenCalledWith(userId);
      expect(mockStorage.deleteDocument).not.toHaveBeenCalled();
      expect(mockContentSyncService.syncDocumentContent).not.toHaveBeenCalled();
    });

    it('should handle user with no documents', async () => {
      const userId = 'user123';
      mockStorage.getUserDocuments.mockResolvedValue([]);

      const changes = [
        { fileId: 'doc1', removed: true },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockStorage.deleteDocument).not.toHaveBeenCalled();
    });

    it('should handle documents without googleDocId', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: null, title: 'Local Document' },
        { id: 2, googleDocId: 'doc2', title: 'Drive Document' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      const changes = [
        { fileId: 'doc2', removed: true },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(2);
      expect(mockStorage.deleteDocument).toHaveBeenCalledTimes(1);
    });

    it('should handle changes without file object', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      const changes = [
        {
          fileId: 'doc1',
          removed: false,
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockContentSyncService.syncDocumentContent).not.toHaveBeenCalled();
      expect(mockStorage.updateDocument).not.toHaveBeenCalled();
    });

    it('should handle changes with file but no headRevisionId', async () => {
      const userId = 'user123';
      const userDocs = [
        { id: 1, googleDocId: 'doc1', title: 'Document 1', driveRevisionId: 'rev1' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(userDocs as any);

      const changes = [
        {
          fileId: 'doc1',
          removed: false,
          file: {
            id: 'doc1',
            name: 'Document 1',
            mimeType: 'application/vnd.google-apps.document',
            modifiedTime: '2023-11-17T10:00:00Z',
            trashed: false,
          },
        },
      ];

      await processChanges(userId, changes, mockContentSyncService);

      expect(mockContentSyncService.syncDocumentContent).not.toHaveBeenCalled();
    });
  });
});
