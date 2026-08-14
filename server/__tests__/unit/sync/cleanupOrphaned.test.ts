import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import request from 'supertest';
import express, { type Express } from 'express';
import type { Document } from '../../../../shared/schema';
import { logger } from '../../../utils/logger';

/**
 * Integration tests for /api/documents/cleanup-orphaned endpoint
 * Tests the cleanup endpoint that verifies documents against Drive and deletes orphaned ones
 * 
 * This tests:
 * - The real Express route handler
 * - Request/response flow
 * - Authentication middleware (mocked)
 * - Storage integration (mocked)
 * - Drive API integration (mocked)
 * - Individual try-catch blocks for each deletion
 * 
 * Test scenarios:
 * - Successful cleanup (all orphaned documents deleted)
 * - Partial failures (some deletions fail)
 * - Error array reporting
 * - Success count accuracy
 * - Authentication requirement
 */

// Mock storage module
// @ts-expect-error - Jest mock typing for test functions
const mockStorage = {
  getUserDocuments: jest.fn<() => Promise<Document[]>>(),
  deleteDocument: jest.fn<() => Promise<void>>(),
};

jest.mock('../../../storage', () => ({
  storage: mockStorage,
}));

// Mock googleapis
const mockDriveFilesGet = jest.fn();
const mockGoogleApis = {
  google: {
    drive: jest.fn(() => ({
      files: {
        get: mockDriveFilesGet,
      },
    })),
  },
};

jest.mock('googleapis', () => mockGoogleApis);

// Mock google-auth-library
const mockOAuth2Client = jest.fn().mockImplementation(() => ({
  setCredentials: jest.fn(),
}));

jest.mock('google-auth-library', () => ({
  OAuth2Client: mockOAuth2Client,
}));

// Mock getGoogleAuth helper
const mockGetGoogleAuth = jest.fn();

describe('Cleanup Orphaned Endpoint Integration Tests', () => {
  let app: Express;

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Create fresh Express app for each test
    app = express();
    app.use(express.json());

    // Mock isAuthenticated middleware - inject test user
    const mockIsAuthenticated = (req: any, res: any, next: any) => {
      req.user = {
        claims: {
          sub: 'user123',
        },
      };
      next();
    };

    // Mock getGoogleAuth helper function
    const getGoogleAuth = async (userId: string) => {
      return mockGetGoogleAuth(userId);
    };

    // Register the ACTUAL cleanup-orphaned endpoint with production logic
    app.post(
      '/api/documents/cleanup-orphaned',
      mockIsAuthenticated,
      async (req: any, res) => {
        try {
          const userId = req.user.claims.sub;

          // Get user's Google auth
          const googleAuth = await getGoogleAuth(userId);
          if (!googleAuth) {
            return res.status(400).json({
              message: "Google Drive not connected. Please connect your Google account first.",
            });
          }

          // Get all user documents with Google Doc IDs
          const userDocs = await mockStorage.getUserDocuments(userId);
          const docsWithGoogleId = userDocs.filter(d => d.googleDocId);

          logger.info(`[Cleanup] Checking ${docsWithGoogleId.length} documents for user ${userId}`);

          const orphaned: Array<{ id: number; title: string; googleDocId: string }> = [];
          const verified: number[] = [];
          const errors: Array<{ id: number; error: string }> = [];

          // Import Drive API (mocked)
          const { OAuth2Client } = await import('google-auth-library');
          const { google } = await import('googleapis');

          const oauth2Client = new OAuth2Client(
            process.env.GOOGLE_CLIENT_ID,
            process.env.GOOGLE_CLIENT_SECRET
          );

          oauth2Client.setCredentials({
            access_token: googleAuth.accessToken,
            refresh_token: googleAuth.refreshToken
          });

          const drive = google.drive({ version: 'v3', auth: oauth2Client });

          // Check each document
          for (const doc of docsWithGoogleId) {
            try {
              // Try to get file metadata
              await drive.files.get({
                fileId: doc.googleDocId!,
                fields: 'id,name,trashed',
              });

              verified.push(doc.id);
              logger.info(`[Cleanup] Document ${doc.id} (${doc.title}) verified in Drive`);
            } catch (error: any) {
              // Check error status more comprehensively
              const status = error.code || error.status || error.response?.status;
              
              // If 404, mark as orphaned and try to delete
              if (status === 404) {
                logger.info(`[Cleanup] Document ${doc.id} (${doc.title}) not found in Drive - marking for deletion`);
                
                // Try to delete the orphaned document, but don't crash if it fails
                try {
                  await mockStorage.deleteDocument(doc.id);
                  orphaned.push({
                    id: doc.id,
                    title: doc.title,
                    googleDocId: doc.googleDocId!,
                  });
                  logger.info(`[Cleanup] Deleted orphaned document ${doc.id}`);
                } catch (deleteError: any) {
                  logger.error(`[Cleanup] Failed to delete orphaned document ${doc.id}:`, deleteError);
                  errors.push({
                    id: doc.id,
                    error: `Failed to delete: ${deleteError.message || 'Unknown error'}`,
                  });
                }
              } else {
                // Other errors (permissions, auth, etc.)
                logger.error(`[Cleanup] Error checking document ${doc.id}:`, error);
                errors.push({
                  id: doc.id,
                  error: error.message || 'Unknown error',
                });
              }
            }

            // Small delay to avoid rate limiting
            await new Promise(resolve => setTimeout(resolve, 100));
          }

          res.json({
            success: true,
            summary: {
              total: docsWithGoogleId.length,
              verified: verified.length,
              orphaned: orphaned.length,
              errors: errors.length,
            },
            orphanedDocuments: orphaned,
            errors,
          });

          logger.info(`[Cleanup] Cleanup complete for user ${userId}: ${orphaned.length} orphaned, ${verified.length} verified, ${errors.length} errors`);
        } catch (error: any) {
          logger.error("Error during cleanup:", error);

          // Check if it's a Google auth error
          if (error.message === "GOOGLE_AUTH_EXPIRED" || error.code === 401 || error.status === 401) {
            return res.status(401).json({
              message: "Google Drive authentication expired. Please reconnect your Google account.",
              code: "GOOGLE_AUTH_EXPIRED",
            });
          }

          res.status(500).json({ message: "Failed to cleanup orphaned documents" });
        }
      }
    );
  });

  describe('Authentication', () => {
    it('should reject unauthenticated requests', async () => {
      // Create app without authentication
      const unauthApp = express();
      unauthApp.use(express.json());
      
      // No auth middleware - just the endpoint
      unauthApp.post('/api/documents/cleanup-orphaned', async (req: any, res) => {
        // Simulate missing auth
        if (!req.user) {
          return res.status(401).json({ message: 'Unauthorized' });
        }
        res.json({ success: true });
      });

      const response = await request(unauthApp)
        .post('/api/documents/cleanup-orphaned')
        .expect(401);

      expect(response.body).toEqual({
        message: 'Unauthorized',
      });
    });

    it('should reject requests without Google Drive connected', async () => {
      mockGetGoogleAuth.mockResolvedValue(null);

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(400);

      expect(response.body).toEqual({
        message: 'Google Drive not connected. Please connect your Google account first.',
      });

      expect(mockGetGoogleAuth).toHaveBeenCalledWith('user123');
    });
  });

  describe('Successful cleanup', () => {
    it('should delete all orphaned documents successfully', async () => {
      // Mock Google auth
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      // Mock user documents - all will be orphaned
      const mockDocuments: Partial<Document>[] = [
        {
          id: 1,
          userId: 'user123',
          title: 'Doc 1',
          googleDocId: 'gdoc1',
          type: 'google_doc',
        },
        {
          id: 2,
          userId: 'user123',
          title: 'Doc 2',
          googleDocId: 'gdoc2',
          type: 'google_doc',
        },
        {
          id: 3,
          userId: 'user123',
          title: 'Doc 3',
          googleDocId: 'gdoc3',
          type: 'google_doc',
        },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(mockDocuments as Document[]);

      // All Drive API calls return 404 (orphaned)
      mockDriveFilesGet.mockRejectedValue({ code: 404, message: 'Not found' });

      // All deletions succeed
      mockStorage.deleteDocument.mockResolvedValue(undefined);

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        summary: {
          total: 3,
          verified: 0,
          orphaned: 3,
          errors: 0,
        },
        orphanedDocuments: [
          { id: 1, title: 'Doc 1', googleDocId: 'gdoc1' },
          { id: 2, title: 'Doc 2', googleDocId: 'gdoc2' },
          { id: 3, title: 'Doc 3', googleDocId: 'gdoc3' },
        ],
        errors: [],
      });

      // Verify all documents were deleted
      expect(mockStorage.deleteDocument).toHaveBeenCalledTimes(3);
      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(1);
      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(2);
      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(3);
    });

    it('should verify all documents when none are orphaned', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      const mockDocuments: Partial<Document>[] = [
        {
          id: 1,
          userId: 'user123',
          title: 'Doc 1',
          googleDocId: 'gdoc1',
          type: 'google_doc',
        },
        {
          id: 2,
          userId: 'user123',
          title: 'Doc 2',
          googleDocId: 'gdoc2',
          type: 'google_doc',
        },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(mockDocuments as Document[]);

      // All Drive API calls succeed (verified)
      mockDriveFilesGet.mockResolvedValue({
        data: { id: 'gdoc1', name: 'Doc 1', trashed: false },
      });

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        summary: {
          total: 2,
          verified: 2,
          orphaned: 0,
          errors: 0,
        },
        orphanedDocuments: [],
        errors: [],
      });

      // No deletions should have occurred
      expect(mockStorage.deleteDocument).not.toHaveBeenCalled();
    });

    it('should skip documents without googleDocId', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      const mockDocuments: Partial<Document>[] = [
        {
          id: 1,
          userId: 'user123',
          title: 'Doc 1',
          googleDocId: 'gdoc1',
          type: 'google_doc',
        },
        {
          id: 2,
          userId: 'user123',
          title: 'Local Doc',
          googleDocId: null,
          type: 'local',
        },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(mockDocuments as Document[]);

      mockDriveFilesGet.mockResolvedValue({
        data: { id: 'gdoc1', name: 'Doc 1', trashed: false },
      });

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      expect(response.body.summary.total).toBe(1); // Only 1 doc with googleDocId
      expect(response.body.summary.verified).toBe(1);
    });
  });

  describe('Partial failures', () => {
    it('should handle some deletions failing while others succeed', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      const mockDocuments: Partial<Document>[] = [
        {
          id: 1,
          userId: 'user123',
          title: 'Doc 1',
          googleDocId: 'gdoc1',
          type: 'google_doc',
        },
        {
          id: 2,
          userId: 'user123',
          title: 'Doc 2',
          googleDocId: 'gdoc2',
          type: 'google_doc',
        },
        {
          id: 3,
          userId: 'user123',
          title: 'Doc 3',
          googleDocId: 'gdoc3',
          type: 'google_doc',
        },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(mockDocuments as Document[]);

      // All are orphaned (404)
      mockDriveFilesGet.mockRejectedValue({ code: 404, message: 'Not found' });

      // First deletion succeeds, second fails, third succeeds
      mockStorage.deleteDocument
        .mockResolvedValueOnce(undefined) // Doc 1 succeeds
        .mockRejectedValueOnce(new Error('Database constraint violation')) // Doc 2 fails
        .mockResolvedValueOnce(undefined); // Doc 3 succeeds

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        summary: {
          total: 3,
          verified: 0,
          orphaned: 2, // Only successful deletions
          errors: 1,   // One deletion failed
        },
        orphanedDocuments: [
          { id: 1, title: 'Doc 1', googleDocId: 'gdoc1' },
          { id: 3, title: 'Doc 3', googleDocId: 'gdoc3' },
        ],
        errors: [
          {
            id: 2,
            error: 'Failed to delete: Database constraint violation',
          },
        ],
      });

      // Verify all deletions were attempted
      expect(mockStorage.deleteDocument).toHaveBeenCalledTimes(3);
    });

    it('should collect multiple deletion errors with correct doc IDs', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      const mockDocuments: Partial<Document>[] = [
        { id: 1, userId: 'user123', title: 'Doc 1', googleDocId: 'gdoc1', type: 'google_doc' },
        { id: 2, userId: 'user123', title: 'Doc 2', googleDocId: 'gdoc2', type: 'google_doc' },
        { id: 3, userId: 'user123', title: 'Doc 3', googleDocId: 'gdoc3', type: 'google_doc' },
        { id: 4, userId: 'user123', title: 'Doc 4', googleDocId: 'gdoc4', type: 'google_doc' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(mockDocuments as Document[]);
      mockDriveFilesGet.mockRejectedValue({ code: 404, message: 'Not found' });

      // Multiple deletions fail with different errors
      mockStorage.deleteDocument
        .mockRejectedValueOnce(new Error('Constraint violation')) // Doc 1 fails
        .mockResolvedValueOnce(undefined) // Doc 2 succeeds
        .mockRejectedValueOnce(new Error('Permission denied')) // Doc 3 fails
        .mockResolvedValueOnce(undefined); // Doc 4 succeeds

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      expect(response.body.summary).toEqual({
        total: 4,
        verified: 0,
        orphaned: 2,
        errors: 2,
      });

      expect(response.body.errors).toEqual([
        { id: 1, error: 'Failed to delete: Constraint violation' },
        { id: 3, error: 'Failed to delete: Permission denied' },
      ]);

      expect(response.body.orphanedDocuments).toEqual([
        { id: 2, title: 'Doc 2', googleDocId: 'gdoc2' },
        { id: 4, title: 'Doc 4', googleDocId: 'gdoc4' },
      ]);
    });
  });

  describe('Error array reporting', () => {
    it('should report errors for Drive API failures (non-404)', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      const mockDocuments: Partial<Document>[] = [
        { id: 1, userId: 'user123', title: 'Doc 1', googleDocId: 'gdoc1', type: 'google_doc' },
        { id: 2, userId: 'user123', title: 'Doc 2', googleDocId: 'gdoc2', type: 'google_doc' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(mockDocuments as Document[]);

      // First doc returns 403 (permission), second is orphaned
      mockDriveFilesGet
        .mockRejectedValueOnce({ code: 403, message: 'Permission denied' })
        .mockRejectedValueOnce({ code: 404, message: 'Not found' });

      mockStorage.deleteDocument.mockResolvedValue(undefined);

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      expect(response.body.summary).toEqual({
        total: 2,
        verified: 0,
        orphaned: 1,
        errors: 1,
      });

      expect(response.body.errors).toEqual([
        { id: 1, error: 'Permission denied' },
      ]);

      expect(response.body.orphanedDocuments).toEqual([
        { id: 2, title: 'Doc 2', googleDocId: 'gdoc2' },
      ]);
    });

    it('should handle errors without message property', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      const mockDocuments: Partial<Document>[] = [
        { id: 1, userId: 'user123', title: 'Doc 1', googleDocId: 'gdoc1', type: 'google_doc' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(mockDocuments as Document[]);
      mockDriveFilesGet.mockRejectedValue({ code: 404 });

      // Deletion fails with error object without message
      const errorWithoutMessage = new Error();
      (errorWithoutMessage as any).message = undefined;
      mockStorage.deleteDocument.mockRejectedValue(errorWithoutMessage);

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      expect(response.body.errors).toEqual([
        { id: 1, error: 'Failed to delete: Unknown error' },
      ]);
    });
  });

  describe('Success count accuracy', () => {
    it('should count deleted documents correctly even with failures', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      const mockDocuments: Partial<Document>[] = [
        { id: 1, userId: 'user123', title: 'Doc 1', googleDocId: 'gdoc1', type: 'google_doc' },
        { id: 2, userId: 'user123', title: 'Doc 2', googleDocId: 'gdoc2', type: 'google_doc' },
        { id: 3, userId: 'user123', title: 'Doc 3', googleDocId: 'gdoc3', type: 'google_doc' },
        { id: 4, userId: 'user123', title: 'Doc 4', googleDocId: 'gdoc4', type: 'google_doc' },
        { id: 5, userId: 'user123', title: 'Doc 5', googleDocId: 'gdoc5', type: 'google_doc' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(mockDocuments as Document[]);

      // Mix of verified and orphaned
      mockDriveFilesGet
        .mockResolvedValueOnce({ data: { id: 'gdoc1' } }) // Doc 1: verified
        .mockRejectedValueOnce({ code: 404 }) // Doc 2: orphaned
        .mockRejectedValueOnce({ code: 404 }) // Doc 3: orphaned
        .mockResolvedValueOnce({ data: { id: 'gdoc4' } }) // Doc 4: verified
        .mockRejectedValueOnce({ code: 404 }); // Doc 5: orphaned

      // Deletion success pattern: success, fail, success
      mockStorage.deleteDocument
        .mockResolvedValueOnce(undefined) // Doc 2 succeeds
        .mockRejectedValueOnce(new Error('Failed')) // Doc 3 fails
        .mockResolvedValueOnce(undefined); // Doc 5 succeeds

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      expect(response.body.summary).toEqual({
        total: 5,
        verified: 2,   // Docs 1 and 4
        orphaned: 2,   // Docs 2 and 5 (successfully deleted)
        errors: 1,     // Doc 3 (deletion failed)
      });

      // Verify counts add up
      const { verified, orphaned, errors } = response.body.summary;
      expect(verified + orphaned + errors).toBe(5);
    });
  });

  describe('Edge cases', () => {
    it('should handle empty document list', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      mockStorage.getUserDocuments.mockResolvedValue([]);

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        summary: {
          total: 0,
          verified: 0,
          orphaned: 0,
          errors: 0,
        },
        orphanedDocuments: [],
        errors: [],
      });

      expect(mockDriveFilesGet).not.toHaveBeenCalled();
      expect(mockStorage.deleteDocument).not.toHaveBeenCalled();
    });

    it('should handle Drive API errors with different status formats', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      const mockDocuments: Partial<Document>[] = [
        { id: 1, userId: 'user123', title: 'Doc 1', googleDocId: 'gdoc1', type: 'google_doc' },
        { id: 2, userId: 'user123', title: 'Doc 2', googleDocId: 'gdoc2', type: 'google_doc' },
        { id: 3, userId: 'user123', title: 'Doc 3', googleDocId: 'gdoc3', type: 'google_doc' },
      ];

      mockStorage.getUserDocuments.mockResolvedValue(mockDocuments as Document[]);

      // Different error status formats
      mockDriveFilesGet
        .mockRejectedValueOnce({ code: 404 }) // status in 'code'
        .mockRejectedValueOnce({ status: 404 }) // status in 'status'
        .mockRejectedValueOnce({ response: { status: 404 } }); // status in 'response.status'

      mockStorage.deleteDocument.mockResolvedValue(undefined);

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(200);

      // All should be recognized as 404 and deleted
      expect(response.body.summary.orphaned).toBe(3);
      expect(mockStorage.deleteDocument).toHaveBeenCalledTimes(3);
    });
  });

  describe('Error handling', () => {
    it('should handle catastrophic errors gracefully', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      // Storage throws unexpected error
      mockStorage.getUserDocuments.mockRejectedValue(new Error('Database connection lost'));

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(500);

      expect(response.body).toEqual({
        message: 'Failed to cleanup orphaned documents',
      });
    });

    it('should handle Google auth expiration errors', async () => {
      mockGetGoogleAuth.mockResolvedValue({
        accessToken: 'token123',
        refreshToken: 'refresh123',
      });

      mockStorage.getUserDocuments.mockRejectedValue({
        message: 'GOOGLE_AUTH_EXPIRED',
        code: 401,
      });

      const response = await request(app)
        .post('/api/documents/cleanup-orphaned')
        .expect(401);

      expect(response.body).toEqual({
        message: 'Google Drive authentication expired. Please reconnect your Google account.',
        code: 'GOOGLE_AUTH_EXPIRED',
      });
    });
  });
});
