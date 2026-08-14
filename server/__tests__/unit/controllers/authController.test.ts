import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import type { User, AuthProvider } from '../../../shared/schema';

// Mock dependencies before importing
jest.mock('../../../storage', () => ({
  storage: {
    getUser: jest.fn(),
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

// Import mocked dependencies
import { storage } from '../../../storage';
import { logger } from '../../../utils/logger';

// Import function under test
import { getCurrentUser } from '../../../controllers/authController';

// Type the mocked functions
const mockGetUser = storage.getUser as jest.MockedFunction<(id: string) => Promise<User | undefined>>;
const mockGetAuthProvider = storage.getAuthProvider as jest.MockedFunction<(userId: string, provider: string) => Promise<AuthProvider | undefined>>;

describe('authController', () => {
  let mockReq: any;
  let mockRes: any;

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock request object
    mockReq = {
      user: {
        claims: {
          sub: 'test-user-id',
        },
      },
      isAuthenticated: jest.fn().mockReturnValue(true),
    };

    // Mock response object
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
  });

  describe('getCurrentUser', () => {
    it('should return user with Google Drive connected', async () => {
      // Arrange
      const mockUser = {
        id: 'test-user-id',
        email: 'test@example.com',
        name: 'Test User',
      };

      const mockGoogleAuth = {
        accessToken: 'google-access-token',
        refreshToken: 'google-refresh-token',
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      mockGetUser.mockResolvedValue(mockUser);
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);

      // Act
      await getCurrentUser(mockReq, mockRes);

      // Assert
      expect(storage.getUser).toHaveBeenCalledWith('test-user-id');
      expect(storage.getAuthProvider).toHaveBeenCalledWith('test-user-id', 'google');
      expect(mockRes.json).toHaveBeenCalledWith({
        ...mockUser,
        googleAccessToken: 'connected',
      });
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it('should return user without Google Drive connection', async () => {
      // Arrange
      const mockUser = {
        id: 'test-user-id',
        email: 'test@example.com',
        name: 'Test User',
      };

      // No Google auth
      mockGetUser.mockResolvedValue(mockUser);
      mockGetAuthProvider.mockResolvedValue(null);

      // Act
      await getCurrentUser(mockReq, mockRes);

      // Assert
      expect(mockRes.json).toHaveBeenCalledWith({
        ...mockUser,
        googleAccessToken: null,
      });
    });

    it('should return user when Google auth exists but no access token', async () => {
      // Arrange
      const mockUser = {
        id: 'test-user-id',
        email: 'test@example.com',
        name: 'Test User',
      };

      const mockGoogleAuth = {
        accessToken: null,
        scope: 'https://www.googleapis.com/auth/drive.file',
      };

      mockGetUser.mockResolvedValue(mockUser);
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);

      // Act
      await getCurrentUser(mockReq, mockRes);

      // Assert
      expect(mockRes.json).toHaveBeenCalledWith({
        ...mockUser,
        googleAccessToken: null,
      });
    });

    it('should return user when Google auth exists but scope does not include drive.file', async () => {
      // Arrange
      const mockUser = {
        id: 'test-user-id',
        email: 'test@example.com',
        name: 'Test User',
      };

      const mockGoogleAuth = {
        accessToken: 'google-access-token',
        scope: 'https://www.googleapis.com/auth/userinfo.email',
      };

      mockGetUser.mockResolvedValue(mockUser);
      mockGetAuthProvider.mockResolvedValue(mockGoogleAuth);

      // Act
      await getCurrentUser(mockReq, mockRes);

      // Assert
      expect(mockRes.json).toHaveBeenCalledWith({
        ...mockUser,
        googleAccessToken: null,
      });
    });

    it('should return 401 when user is not authenticated', async () => {
      // Arrange
      mockReq.user = null;

      // Act
      await getCurrentUser(mockReq, mockRes);

      // Assert
      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Unauthorized: No user ID in session',
      });
      expect(storage.getUser).not.toHaveBeenCalled();
    });

    it('should return 401 when userId is missing from session', async () => {
      // Arrange
      mockReq.user = { claims: {} };

      // Act
      await getCurrentUser(mockReq, mockRes);

      // Assert
      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Unauthorized: No user ID in session',
      });
      expect(storage.getUser).not.toHaveBeenCalled();
    });

    it('should return 404 when user not found in database', async () => {
      // Arrange
      mockGetUser.mockResolvedValue(null);

      // Act
      await getCurrentUser(mockReq, mockRes);

      // Assert
      expect(storage.getUser).toHaveBeenCalledWith('test-user-id');
      expect(mockRes.status).toHaveBeenCalledWith(404);
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'User not found',
      });
      expect(storage.getAuthProvider).not.toHaveBeenCalled();
    });

    it('should return 500 on storage error', async () => {
      // Arrange
      const error = new Error('Database connection failed');
      mockGetUser.mockRejectedValue(error);

      // Act
      await getCurrentUser(mockReq, mockRes);

      // Assert
      expect(logger.error).toHaveBeenCalledWith('[Auth] Error fetching user:', error);
      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        message: 'Failed to fetch user',
      });
    });

    it('should log detailed error information on failure', async () => {
      // Arrange
      const error = new Error('Database error');
      error.name = 'DatabaseError';
      mockGetUser.mockRejectedValue(error);

      // Act
      await getCurrentUser(mockReq, mockRes);

      // Assert
      expect(logger.error).toHaveBeenCalledWith('[Auth] Error fetching user:', error);
      expect(logger.error).toHaveBeenCalledWith('[Auth] Error details:', {
        message: 'Database error',
        stack: expect.any(String),
        name: 'DatabaseError',
      });
    });
  });
});
