import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import type { User, AuthProvider, Document, EmbeddingJob } from '../../../shared/schema';

// Mock dependencies before importing
jest.mock('../../../storage', () => ({
  storage: {
    getAuthProvider: jest.fn(),
    getUser: jest.fn(),
    getDocument: jest.fn(),
    getDocumentByType: jest.fn(),
    createDocument: jest.fn(),
    updateDocument: jest.fn(),
    createEmbeddingJob: jest.fn(),
    deleteDocument: jest.fn(),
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

jest.mock('../../../services/googleDrive', () => ({
  validateGoogleDocLink: jest.fn(),
  getGoogleDocContentAndTitle: jest.fn(),
  createGoogleDoc: jest.fn(),
  deleteGoogleDoc: jest.fn(),
}));

jest.mock('../../../services/openai', () => ({
  estimateTokenCount: jest.fn(),
}));

// Import mocked dependencies
import { storage } from '../../../storage';
import { validateGoogleDocLink, getGoogleDocContentAndTitle, createGoogleDoc, deleteGoogleDoc } from '../../../services/googleDrive';
import { estimateTokenCount } from '../../../services/openai';

// Import functions under test
import { linkDocument, retryUploadDocument, deleteDocument, unlinkDocument } from '../../../controllers/documentController';

// Type the mocked functions
const mockGetAuthProvider = storage.getAuthProvider as jest.MockedFunction<(userId: string, provider: string) => Promise<AuthProvider | undefined>>;
const mockGetUser = storage.getUser as jest.MockedFunction<(id: string) => Promise<User | undefined>>;
const mockGetDocument = storage.getDocument as jest.MockedFunction<(id: number) => Promise<Document | undefined>>;
const mockGetDocumentByType = storage.getDocumentByType as jest.MockedFunction<(userId: string, type: string) => Promise<Document | undefined>>;
const mockCreateDocument = storage.createDocument as jest.MockedFunction<typeof storage.createDocument>;
const mockUpdateDocument = storage.updateDocument as jest.MockedFunction<typeof storage.updateDocument>;
const mockDeleteDocument = storage.deleteDocument as jest.MockedFunction<typeof storage.deleteDocument>;
const mockCreateEmbeddingJob = storage.createEmbeddingJob as jest.MockedFunction<typeof storage.createEmbeddingJob>;
const mockValidateGoogleDocLink = validateGoogleDocLink as jest.MockedFunction<typeof validateGoogleDocLink>;
const mockGetGoogleDocContentAndTitle = getGoogleDocContentAndTitle as jest.MockedFunction<typeof getGoogleDocContentAndTitle>;
const mockCreateGoogleDoc = createGoogleDoc as jest.MockedFunction<typeof createGoogleDoc>;
const mockDeleteGoogleDoc = deleteGoogleDoc as jest.MockedFunction<typeof deleteGoogleDoc>;
const mockEstimateTokenCount = estimateTokenCount as jest.MockedFunction<typeof estimateTokenCount>;

describe('documentController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('linkDocument', () => {
    let mockContentSyncService: any;

    beforeEach(() => {
      mockContentSyncService = {
        syncDocumentContent: jest.fn(),
      };
    });

    it('should successfully link a new Google Doc and create document', async () => {
      // Arrange
      const userId = 'user-123';
      const type = 'pitch_deck';
      const googleDocUrl = 'https://docs.google.com/document/d/doc123/edit';

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockUser = {
        id: 'user-123',
        email: 'test@example.com',
      };

      const mockValidation = {
        isValid: true,
        documentId: 'doc123',
      };

      const mockDocContent = {
        title: 'My Pitch Deck',
        content: 'This is my pitch deck content...',
        revisionId: 'rev-456',
      };

      const mockDocument = {
        id: 1,
        userId,
        type,
        title: mockDocContent.title,
        content: mockDocContent.content,
        googleDocId: 'doc123',
        googleDocUrl,
        driveRevisionId: 'rev-456',
        status: 'linked',
        tokenCount: 150,
        lastSyncedAt: expect.any(Date),
      };

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockGetUser.mockResolvedValue(mockUser);
      mockValidateGoogleDocLink.mockResolvedValue(mockValidation);
      mockGetGoogleDocContentAndTitle.mockResolvedValue(mockDocContent);
      mockEstimateTokenCount.mockReturnValue(150);
      mockGetDocumentByType.mockResolvedValue(null);
      mockCreateDocument.mockResolvedValue(mockDocument);
      mockCreateEmbeddingJob.mockResolvedValue({ id: 1 });

      // Act
      const result = await linkDocument(userId, type, googleDocUrl, mockContentSyncService);

      // Assert
      expect(result.success).toBe(true);
      expect(result.document).toEqual(mockDocument);

      // Verify validation was called correctly
      expect(validateGoogleDocLink).toHaveBeenCalledWith(
        googleDocUrl,
        userId,
        'access-token',
        'refresh-token',
        'test@example.com'
      );

      // Verify content was fetched
      expect(getGoogleDocContentAndTitle).toHaveBeenCalledWith(
        'doc123',
        userId,
        'access-token',
        'refresh-token'
      );

      // Verify document was created
      expect(storage.createDocument).toHaveBeenCalledWith({
        userId,
        type,
        title: 'My Pitch Deck',
        content: 'This is my pitch deck content...',
        googleDocId: 'doc123',
        googleDocUrl,
        driveRevisionId: 'rev-456',
        status: 'linked',
        tokenCount: 150,
        lastSyncedAt: expect.any(Date),
      });

      // Verify embedding job was created
      expect(storage.createEmbeddingJob).toHaveBeenCalledWith({
        documentId: 1,
        status: 'pending',
        trigger: 'new_document',
      });
    });

    it('should update existing document when linking', async () => {
      // Arrange
      const userId = 'user-123';
      const type = 'pitch_deck';
      const googleDocUrl = 'https://docs.google.com/document/d/doc123/edit';

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockUser = {
        id: 'user-123',
        email: 'test@example.com',
      };

      const mockValidation = {
        isValid: true,
        documentId: 'doc123',
      };

      const mockDocContent = {
        title: 'Updated Title',
        content: 'Updated content',
        revisionId: 'rev-789',
      };

      const existingDocument = {
        id: 5,
        userId,
        type,
        title: 'Old Title',
        content: 'Old content',
      };

      const updatedDocument = {
        ...existingDocument,
        title: mockDocContent.title,
        content: mockDocContent.content,
        googleDocId: 'doc123',
        googleDocUrl,
        driveRevisionId: 'rev-789',
        status: 'linked',
        tokenCount: 200,
      };

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockGetUser.mockResolvedValue(mockUser);
      mockValidateGoogleDocLink.mockResolvedValue(mockValidation);
      mockGetGoogleDocContentAndTitle.mockResolvedValue(mockDocContent);
      mockEstimateTokenCount.mockReturnValue(200);
      mockGetDocumentByType.mockResolvedValue(existingDocument);
      mockUpdateDocument.mockResolvedValue(updatedDocument);
      mockCreateEmbeddingJob.mockResolvedValue({ id: 2 });

      // Act
      const result = await linkDocument(userId, type, googleDocUrl, mockContentSyncService);

      // Assert
      expect(result.success).toBe(true);
      expect(result.document).toEqual(updatedDocument);

      // Verify update was called instead of create
      expect(storage.updateDocument).toHaveBeenCalledWith(5, {
        title: 'Updated Title',
        googleDocId: 'doc123',
        googleDocUrl,
        driveRevisionId: 'rev-789',
        content: 'Updated content',
        status: 'linked',
        tokenCount: 200,
        lastSyncedAt: expect.any(Date),
      });

      expect(storage.createDocument).not.toHaveBeenCalled();
    });

    it('should throw GOOGLE_AUTH_REQUIRED when no Google auth', async () => {
      // Arrange
      const userId = 'user-123';
      const type = 'pitch_deck';
      const googleDocUrl = 'https://docs.google.com/document/d/doc123/edit';

      mockGetAuthProvider.mockResolvedValue(null);

      // Act & Assert
      try {
        await linkDocument(userId, type, googleDocUrl, mockContentSyncService);
        throw new Error('Expected error to be thrown');
      } catch (error: any) {
        expect(error.code).toBe('GOOGLE_AUTH_REQUIRED');
      }

      expect(validateGoogleDocLink).not.toHaveBeenCalled();
    });

    it('should return error when Google Doc URL is invalid', async () => {
      // Arrange
      const userId = 'user-123';
      const type = 'pitch_deck';
      const googleDocUrl = 'https://docs.google.com/document/d/invalid/edit';

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockUser = {
        id: 'user-123',
        email: 'test@example.com',
      };

      const mockValidation = {
        isValid: false,
        documentId: undefined,
        errorMessage: 'Invalid Google Doc URL format',
      };

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockGetUser.mockResolvedValue(mockUser);
      mockValidateGoogleDocLink.mockResolvedValue(mockValidation);

      // Act
      const result = await linkDocument(userId, type, googleDocUrl, mockContentSyncService);

      // Assert
      expect(result.success).toBe(false);
      expect(result.needsAccess).toBe(true);
      expect(result.message).toBe('Invalid Google Doc URL format');

      expect(getGoogleDocContentAndTitle).not.toHaveBeenCalled();
      expect(storage.createDocument).not.toHaveBeenCalled();
    });

    it('should return error when document validation fails without error message', async () => {
      // Arrange
      const userId = 'user-123';
      const type = 'pitch_deck';
      const googleDocUrl = 'https://docs.google.com/document/d/doc123/edit';

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockUser = {
        id: 'user-123',
        email: 'test@example.com',
      };

      const mockValidation = {
        isValid: false,
        documentId: undefined,
      };

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockGetUser.mockResolvedValue(mockUser);
      mockValidateGoogleDocLink.mockResolvedValue(mockValidation);

      // Act
      const result = await linkDocument(userId, type, googleDocUrl, mockContentSyncService);

      // Assert
      expect(result.success).toBe(false);
      expect(result.needsAccess).toBe(true);
      expect(result.message).toBe('Invalid Google Doc URL');
    });

    it('should return error when document needs access permission', async () => {
      // Arrange
      const userId = 'user-123';
      const type = 'pitch_deck';
      const googleDocUrl = 'https://docs.google.com/document/d/doc123/edit';

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockUser = {
        id: 'user-123',
        email: 'test@example.com',
      };

      const mockValidation = {
        isValid: false,
        documentId: 'doc123',
        errorMessage: 'You do not have access to this document',
      };

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockGetUser.mockResolvedValue(mockUser);
      mockValidateGoogleDocLink.mockResolvedValue(mockValidation);

      // Act
      const result = await linkDocument(userId, type, googleDocUrl, mockContentSyncService);

      // Assert
      expect(result.success).toBe(false);
      expect(result.needsAccess).toBe(true);
      expect(result.message).toBe('You do not have access to this document');
    });

    it('should handle auth errors during validation', async () => {
      // Arrange
      const userId = 'user-123';
      const type = 'pitch_deck';
      const googleDocUrl = 'https://docs.google.com/document/d/doc123/edit';

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockUser = {
        id: 'user-123',
        email: 'test@example.com',
      };

      const authError = new Error('Token expired');
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockGetUser.mockResolvedValue(mockUser);
      mockValidateGoogleDocLink.mockRejectedValue(authError);

      // Act & Assert
      await expect(
        linkDocument(userId, type, googleDocUrl, mockContentSyncService)
      ).rejects.toThrow('Token expired');
    });

    it('should handle auth errors during content fetch', async () => {
      // Arrange
      const userId = 'user-123';
      const type = 'pitch_deck';
      const googleDocUrl = 'https://docs.google.com/document/d/doc123/edit';

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockUser = {
        id: 'user-123',
        email: 'test@example.com',
      };

      const mockValidation = {
        isValid: true,
        documentId: 'doc123',
      };

      const authError = new Error('Token expired');
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockGetUser.mockResolvedValue(mockUser);
      mockValidateGoogleDocLink.mockResolvedValue(mockValidation);
      mockGetGoogleDocContentAndTitle.mockRejectedValue(authError);

      // Act & Assert
      await expect(
        linkDocument(userId, type, googleDocUrl, mockContentSyncService)
      ).rejects.toThrow('Token expired');
    });

    it('should use undefined for refresh token if not present', async () => {
      // Arrange
      const userId = 'user-123';
      const type = 'pitch_deck';
      const googleDocUrl = 'https://docs.google.com/document/d/doc123/edit';

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: null,
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockUser = {
        id: 'user-123',
        email: 'test@example.com',
      };

      const mockValidation = {
        isValid: true,
        documentId: 'doc123',
      };

      const mockDocContent = {
        title: 'My Doc',
        content: 'Content',
        revisionId: 'rev-123',
      };

      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockGetUser.mockResolvedValue(mockUser);
      mockValidateGoogleDocLink.mockResolvedValue(mockValidation);
      mockGetGoogleDocContentAndTitle.mockResolvedValue(mockDocContent);
      mockEstimateTokenCount.mockReturnValue(50);
      mockGetDocumentByType.mockResolvedValue(null);
      mockCreateDocument.mockResolvedValue({ id: 1 });
      mockCreateEmbeddingJob.mockResolvedValue({ id: 1 });

      // Act
      await linkDocument(userId, type, googleDocUrl, mockContentSyncService);

      // Assert
      expect(validateGoogleDocLink).toHaveBeenCalledWith(
        googleDocUrl,
        userId,
        'access-token',
        undefined,
        'test@example.com'
      );

      expect(getGoogleDocContentAndTitle).toHaveBeenCalledWith(
        'doc123',
        userId,
        'access-token',
        undefined
      );
    });
  });

  describe('retryUploadDocument', () => {
    it('should successfully upload document with content to Google Drive', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const existingDocument = {
        id: documentId,
        userId,
        type: 'business-plan',
        title: 'My Business Plan',
        content: 'This is the business plan content that was generated but failed to upload...',
        status: 'upload_failed',
        googleDocId: null,
        googleDocUrl: null,
      };

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockDriveResult = {
        id: 'new-google-doc-id-123',
        url: 'https://docs.google.com/document/d/new-google-doc-id-123/edit',
      };

      const updatedDocument = {
        ...existingDocument,
        googleDocId: 'new-google-doc-id-123',
        googleDocUrl: 'https://docs.google.com/document/d/new-google-doc-id-123/edit',
        status: 'linked',
      };

      mockGetDocument.mockResolvedValue(existingDocument);
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockCreateGoogleDoc.mockResolvedValue(mockDriveResult);
      mockUpdateDocument.mockResolvedValue(updatedDocument);

      // Act
      const result = await retryUploadDocument(userId, documentId);

      // Assert
      expect(result.success).toBe(true);
      expect(result.document).toEqual(updatedDocument);

      // Verify document was fetched
      expect(storage.getDocument).toHaveBeenCalledWith(documentId);

      // Verify Google Doc was created
      expect(createGoogleDoc).toHaveBeenCalledWith(
        'My Business Plan',
        'This is the business plan content that was generated but failed to upload...',
        userId,
        'access-token',
        'refresh-token'
      );

      // Verify document was updated with Drive details
      expect(storage.updateDocument).toHaveBeenCalledWith(documentId, {
        googleDocId: 'new-google-doc-id-123',
        googleDocUrl: 'https://docs.google.com/document/d/new-google-doc-id-123/edit',
        status: 'linked',
      });
    });

    it('should throw error if document not found', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 999;

      mockGetDocument.mockResolvedValue(null);

      // Act & Assert
      await expect(
        retryUploadDocument(userId, documentId)
      ).rejects.toThrow('Document not found');

      expect(createGoogleDoc).not.toHaveBeenCalled();
    });

    it('should throw error if document belongs to different user', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const documentOwnedByDifferentUser = {
        id: documentId,
        userId: 'different-user-456',
        content: 'Content',
      };

      mockGetDocument.mockResolvedValue(documentOwnedByDifferentUser);

      // Act & Assert
      await expect(
        retryUploadDocument(userId, documentId)
      ).rejects.toThrow('Document not found');

      expect(createGoogleDoc).not.toHaveBeenCalled();
    });

    it('should throw error if document has no content', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const documentWithoutContent = {
        id: documentId,
        userId,
        title: 'Empty Doc',
        content: '',
        status: 'not_generated',
      };

      mockGetDocument.mockResolvedValue(documentWithoutContent);

      // Act & Assert
      await expect(
        retryUploadDocument(userId, documentId)
      ).rejects.toThrow('Document has no content to upload');

      expect(createGoogleDoc).not.toHaveBeenCalled();
    });

    it('should throw error if document content is whitespace-only', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 2;

      const documentWithWhitespaceContent = {
        id: documentId,
        userId,
        title: 'Whitespace Doc',
        content: '   \n\t  \n   ',
        status: 'generated',
      };

      mockGetDocument.mockResolvedValue(documentWithWhitespaceContent);

      // Act & Assert
      await expect(
        retryUploadDocument(userId, documentId)
      ).rejects.toThrow('Document has no content to upload');

      expect(createGoogleDoc).not.toHaveBeenCalled();
    });

    it('should throw error if document is already fully linked', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const alreadyLinkedDocument = {
        id: documentId,
        userId,
        title: 'Already Linked',
        content: 'Content',
        googleDocId: 'existing-doc-id',
        googleDocUrl: 'https://docs.google.com/document/d/existing-doc-id/edit',
        status: 'linked',
      };

      mockGetDocument.mockResolvedValue(alreadyLinkedDocument);

      // Act & Assert
      await expect(
        retryUploadDocument(userId, documentId)
      ).rejects.toThrow('Document is already linked to Google Drive');

      expect(createGoogleDoc).not.toHaveBeenCalled();
    });

    it('should allow retry for partially linked documents (missing URL)', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const partiallyLinkedDocument = {
        id: documentId,
        userId,
        title: 'Partial Link',
        content: 'Content',
        googleDocId: 'partial-doc-id',
        googleDocUrl: null, // Missing URL
        status: 'upload_failed',
      };

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockDriveResult = {
        id: 'new-doc-id',
        url: 'https://docs.google.com/document/d/new-doc-id/edit',
      };

      mockGetDocument.mockResolvedValue(partiallyLinkedDocument);
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockCreateGoogleDoc.mockResolvedValue(mockDriveResult);
      mockUpdateDocument.mockResolvedValue({ ...partiallyLinkedDocument, ...mockDriveResult, status: 'linked' });

      // Act
      const result = await retryUploadDocument(userId, documentId);

      // Assert
      expect(result.success).toBe(true);
      expect(createGoogleDoc).toHaveBeenCalled();
    });

    it('should allow retry for documents with "generated" status (content saved but upload pending)', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const generatedDocument = {
        id: documentId,
        userId,
        title: 'Generated But Not Uploaded',
        content: 'This content was generated but never uploaded to Drive',
        googleDocId: null,
        googleDocUrl: null,
        status: 'generated', // Content exists but not uploaded
      };

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      const mockDriveResult = {
        id: 'new-google-doc-id',
        url: 'https://docs.google.com/document/d/new-google-doc-id/edit',
      };

      mockGetDocument.mockResolvedValue(generatedDocument);
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockCreateGoogleDoc.mockResolvedValue(mockDriveResult);
      mockUpdateDocument.mockResolvedValue({ 
        ...generatedDocument, 
        googleDocId: 'new-google-doc-id',
        googleDocUrl: 'https://docs.google.com/document/d/new-google-doc-id/edit',
        status: 'linked' 
      });
      mockCreateEmbeddingJob.mockResolvedValue({ id: 1 });

      // Act
      const result = await retryUploadDocument(userId, documentId);

      // Assert
      expect(result.success).toBe(true);
      expect(result.document.status).toBe('linked');
      
      // Verify Drive upload was attempted
      expect(createGoogleDoc).toHaveBeenCalledWith(
        'Generated But Not Uploaded',
        'This content was generated but never uploaded to Drive',
        userId,
        'access-token',
        'refresh-token'
      );

      // Verify embedding job was created
      expect(storage.createEmbeddingJob).toHaveBeenCalledWith({
        documentId: 1,
        status: 'pending',
        trigger: 'new_document',
      });
    });

    it('should throw error if Google Drive auth is missing', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const document = {
        id: documentId,
        userId,
        content: 'Content',
        status: 'upload_failed',
      };

      mockGetDocument.mockResolvedValue(document);
      mockGetAuthProvider.mockResolvedValue(null);

      // Act & Assert
      await expect(
        retryUploadDocument(userId, documentId)
      ).rejects.toThrow();

      expect(createGoogleDoc).not.toHaveBeenCalled();
    });
  });

  describe('deleteDocument', () => {
    it('should delete document from both Google Drive and database when auth is valid', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const document = {
        id: documentId,
        userId,
        googleDocId: 'google-doc-123',
        title: 'Test Doc',
      };

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      mockGetDocument.mockResolvedValue(document);
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockDeleteGoogleDoc.mockResolvedValue(undefined);
      mockDeleteDocument.mockResolvedValue(undefined);

      // Act
      const result = await deleteDocument(userId, documentId);

      // Assert
      expect(result.success).toBe(true);
      expect(result.driveDeleteFailed).toBe(false);

      // Verify Drive deletion was attempted
      expect(deleteGoogleDoc).toHaveBeenCalledWith(
        'google-doc-123',
        userId,
        'access-token',
        'refresh-token'
      );

      // Verify local deletion
      expect(storage.deleteDocument).toHaveBeenCalledWith(documentId);
    });

    it('should still delete locally if Google Drive deletion fails', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const document = {
        id: documentId,
        userId,
        googleDocId: 'google-doc-123',
        title: 'Test Doc',
      };

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      mockGetDocument.mockResolvedValue(document);
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockDeleteGoogleDoc.mockRejectedValue(new Error('Drive API error'));
      mockDeleteDocument.mockResolvedValue(undefined);

      // Act
      const result = await deleteDocument(userId, documentId);

      // Assert
      expect(result.success).toBe(true);
      expect(result.driveDeleteFailed).toBe(true);
      expect(result.message).toContain('couldn\'t delete from Google Drive');

      // Verify local deletion still happened
      expect(storage.deleteDocument).toHaveBeenCalledWith(documentId);
    });

    it('should delete locally when Google Drive auth is missing', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const document = {
        id: documentId,
        userId,
        googleDocId: 'google-doc-123',
        title: 'Test Doc',
      };

      mockGetDocument.mockResolvedValue(document);
      mockGetAuthProvider.mockResolvedValue(null);
      mockDeleteDocument.mockResolvedValue(undefined);

      // Act
      const result = await deleteDocument(userId, documentId);

      // Assert
      expect(result.success).toBe(true);
      expect(result.driveDeleteFailed).toBe(true);
      expect(result.message).toContain('Google Drive not connected');

      // Verify Drive deletion was skipped
      expect(deleteGoogleDoc).not.toHaveBeenCalled();

      // Verify local deletion still happened
      expect(storage.deleteDocument).toHaveBeenCalledWith(documentId);
    });

    it('should delete locally for documents without googleDocId', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const document = {
        id: documentId,
        userId,
        googleDocId: null,
        title: 'Local Only Doc',
      };

      mockGetDocument.mockResolvedValue(document);
      mockDeleteDocument.mockResolvedValue(undefined);

      // Act
      const result = await deleteDocument(userId, documentId);

      // Assert
      expect(result.success).toBe(true);
      expect(result.driveDeleteFailed).toBe(false);

      // Verify Drive deletion was not attempted
      expect(deleteGoogleDoc).not.toHaveBeenCalled();
      expect(mockGetAuthProvider).not.toHaveBeenCalled();

      // Verify local deletion happened
      expect(storage.deleteDocument).toHaveBeenCalledWith(documentId);
    });

    it('should throw error if document not found', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 999;

      mockGetDocument.mockResolvedValue(null);

      // Act & Assert
      await expect(
        deleteDocument(userId, documentId)
      ).rejects.toThrow('Document not found');

      expect(storage.deleteDocument).not.toHaveBeenCalled();
    });

    it('should throw error if document belongs to different user', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const documentOwnedByDifferentUser = {
        id: documentId,
        userId: 'different-user-456',
      };

      mockGetDocument.mockResolvedValue(documentOwnedByDifferentUser);

      // Act & Assert
      await expect(
        deleteDocument(userId, documentId)
      ).rejects.toThrow('Document not found');

      expect(storage.deleteDocument).not.toHaveBeenCalled();
    });

    it('should propagate database errors during deletion', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const document = {
        id: documentId,
        userId,
        googleDocId: null,
        title: 'Test Doc',
      };

      mockGetDocument.mockResolvedValue(document);
      mockDeleteDocument.mockRejectedValue(new Error('Database connection lost'));

      // Act & Assert
      await expect(
        deleteDocument(userId, documentId)
      ).rejects.toThrow('Database connection lost');
    });

    it('should propagate database errors even after successful Drive deletion', async () => {
      // This ensures we don't silently swallow database errors
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const document = {
        id: documentId,
        userId,
        googleDocId: 'google-doc-123',
        title: 'Test Doc',
      };

      const mockGoogleAuth = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      mockGetDocument.mockResolvedValue(document);
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);
      mockDeleteGoogleDoc.mockResolvedValue(undefined);
      mockDeleteDocument.mockRejectedValue(new Error('Database connection lost'));

      // Act & Assert
      await expect(
        deleteDocument(userId, documentId)
      ).rejects.toThrow('Database connection lost');

      // Verify Drive deletion was attempted
      expect(deleteGoogleDoc).toHaveBeenCalled();
    });
  });

  describe('unlinkDocument', () => {
    it('should unlink document and set status to not_generated when no content', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const document = {
        id: documentId,
        userId,
        googleDocId: 'google-doc-123',
        googleDocUrl: 'https://docs.google.com/document/d/google-doc-123/edit',
        driveRevisionId: 'rev-123',
        lastSyncedAt: new Date('2025-01-01'),
        status: 'linked',
        content: null, // No content
      };

      mockGetDocument.mockResolvedValue(document);
      mockUpdateDocument.mockResolvedValue({ 
        ...document, 
        googleDocId: null, 
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'not_generated' 
      });

      // Act
      await unlinkDocument(userId, documentId);

      // Assert
      expect(storage.updateDocument).toHaveBeenCalledWith(documentId, {
        googleDocId: null,
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'not_generated',
      });
    });

    it('should unlink document and preserve "generated" status when content exists', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 2;

      const documentWithContent = {
        id: documentId,
        userId,
        googleDocId: 'google-doc-456',
        googleDocUrl: 'https://docs.google.com/document/d/google-doc-456/edit',
        driveRevisionId: 'rev-456',
        lastSyncedAt: new Date('2025-01-01'),
        status: 'linked',
        content: '# Business Plan\n\nThis is a generated document with content.',
      };

      mockGetDocument.mockResolvedValue(documentWithContent);
      mockUpdateDocument.mockResolvedValue({ 
        ...documentWithContent, 
        googleDocId: null, 
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'generated' 
      });

      // Act
      await unlinkDocument(userId, documentId);

      // Assert
      expect(storage.updateDocument).toHaveBeenCalledWith(documentId, {
        googleDocId: null,
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'generated', // Should preserve generated status for retry upload
      });
    });

    it('should set status to not_generated when content is empty string', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 3;

      const documentWithEmptyContent = {
        id: documentId,
        userId,
        googleDocId: 'google-doc-789',
        googleDocUrl: 'https://docs.google.com/document/d/google-doc-789/edit',
        driveRevisionId: 'rev-789',
        lastSyncedAt: new Date('2025-01-01'),
        status: 'linked',
        content: '', // Empty string
      };

      mockGetDocument.mockResolvedValue(documentWithEmptyContent);
      mockUpdateDocument.mockResolvedValue({ 
        ...documentWithEmptyContent, 
        googleDocId: null, 
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'not_generated' 
      });

      // Act
      await unlinkDocument(userId, documentId);

      // Assert
      expect(storage.updateDocument).toHaveBeenCalledWith(documentId, {
        googleDocId: null,
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'not_generated', // Empty string = no content
      });
    });

    it('should set status to not_generated when content is whitespace-only', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 4;

      const documentWithWhitespace = {
        id: documentId,
        userId,
        googleDocId: 'google-doc-abc',
        googleDocUrl: 'https://docs.google.com/document/d/google-doc-abc/edit',
        driveRevisionId: 'rev-abc',
        lastSyncedAt: new Date('2025-01-01'),
        status: 'linked',
        content: '   \n\t  \n   ', // Only whitespace
      };

      mockGetDocument.mockResolvedValue(documentWithWhitespace);
      mockUpdateDocument.mockResolvedValue({ 
        ...documentWithWhitespace, 
        googleDocId: null, 
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'not_generated' 
      });

      // Act
      await unlinkDocument(userId, documentId);

      // Assert
      expect(storage.updateDocument).toHaveBeenCalledWith(documentId, {
        googleDocId: null,
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'not_generated', // Whitespace-only = no meaningful content
      });
    });

    it('should throw error if document not found', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 999;

      mockGetDocument.mockResolvedValue(null);

      // Act & Assert
      await expect(
        unlinkDocument(userId, documentId)
      ).rejects.toThrow('Document not found');

      expect(storage.updateDocument).not.toHaveBeenCalled();
    });

    it('should throw error if document belongs to different user', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const documentOwnedByDifferentUser = {
        id: documentId,
        userId: 'different-user-456',
      };

      mockGetDocument.mockResolvedValue(documentOwnedByDifferentUser);

      // Act & Assert
      await expect(
        unlinkDocument(userId, documentId)
      ).rejects.toThrow('Document not found');

      expect(storage.updateDocument).not.toHaveBeenCalled();
    });

    it('should be idempotent - no-op when document already unlinked', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const alreadyUnlinkedDocument = {
        id: documentId,
        userId,
        googleDocId: null,
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'not_generated',
        content: 'Some content that was generated earlier',
      };

      mockGetDocument.mockResolvedValue(alreadyUnlinkedDocument);

      // Act
      await unlinkDocument(userId, documentId);

      // Assert
      // Should not call updateDocument since already unlinked
      expect(storage.updateDocument).not.toHaveBeenCalled();
    });

    it('should unlink when only googleDocId is present (partial state recovery)', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const partiallyLinkedDocument = {
        id: documentId,
        userId,
        googleDocId: 'orphaned-google-doc-id',
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        content: 'Content exists',
      };

      mockGetDocument.mockResolvedValue(partiallyLinkedDocument);
      mockUpdateDocument.mockResolvedValue({ 
        ...partiallyLinkedDocument, 
        googleDocId: null,
        status: 'generated', // Content exists, so preserve "generated" status
      });

      // Act
      await unlinkDocument(userId, documentId);

      // Assert
      expect(storage.updateDocument).toHaveBeenCalledWith(documentId, {
        googleDocId: null,
        googleDocUrl: null,
        driveRevisionId: null,
        lastSyncedAt: null,
        status: 'generated', // Content exists, so should be "generated"
      });
    });

    it('should handle database update errors gracefully', async () => {
      // Arrange
      const userId = 'user-123';
      const documentId = 1;

      const document = {
        id: documentId,
        userId,
        googleDocId: 'google-doc-123',
        googleDocUrl: 'https://docs.google.com/document/d/google-doc-123/edit',
      };

      mockGetDocument.mockResolvedValue(document);
      mockUpdateDocument.mockRejectedValue(new Error('Database connection lost'));

      // Act & Assert
      await expect(
        unlinkDocument(userId, documentId)
      ).rejects.toThrow('Failed to unlink document: Database connection lost');
    });
  });
});
