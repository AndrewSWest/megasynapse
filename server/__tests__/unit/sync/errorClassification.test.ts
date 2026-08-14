import { describe, it, expect } from '@jest/globals';
import {
  getErrorStatusCode,
  classifyDriveError,
  shouldRetryError,
  requiresFullResync,
  isAuthError,
  type ClassifiedError,
} from '../../../utils/errorClassification';

describe('Error Classification', () => {
  describe('getErrorStatusCode', () => {
    describe('error.response.status detection', () => {
      it('should extract status from error.response.status (Axios-style)', () => {
        const error = {
          response: { status: 401 },
        };
        expect(getErrorStatusCode(error)).toBe(401);
      });

      it('should handle error.response.status for 403', () => {
        const error = {
          response: { status: 403 },
        };
        expect(getErrorStatusCode(error)).toBe(403);
      });

      it('should handle error.response.status for 404', () => {
        const error = {
          response: { status: 404 },
        };
        expect(getErrorStatusCode(error)).toBe(404);
      });

      it('should handle error.response.status for 410', () => {
        const error = {
          response: { status: 410 },
        };
        expect(getErrorStatusCode(error)).toBe(410);
      });

      it('should handle error.response.status for 429', () => {
        const error = {
          response: { status: 429 },
        };
        expect(getErrorStatusCode(error)).toBe(429);
      });

      it('should handle error.response.status for 500', () => {
        const error = {
          response: { status: 500 },
        };
        expect(getErrorStatusCode(error)).toBe(500);
      });

      it('should handle error.response.status for 503', () => {
        const error = {
          response: { status: 503 },
        };
        expect(getErrorStatusCode(error)).toBe(503);
      });
    });

    describe('error.code detection', () => {
      it('should extract status from error.code (Google API style)', () => {
        const error = {
          code: 401,
        };
        expect(getErrorStatusCode(error)).toBe(401);
      });

      it('should handle error.code for 403', () => {
        const error = {
          code: 403,
        };
        expect(getErrorStatusCode(error)).toBe(403);
      });

      it('should handle error.code for 404', () => {
        const error = {
          code: 404,
        };
        expect(getErrorStatusCode(error)).toBe(404);
      });

      it('should handle error.code for 410', () => {
        const error = {
          code: 410,
        };
        expect(getErrorStatusCode(error)).toBe(410);
      });

      it('should handle error.code for 429', () => {
        const error = {
          code: 429,
        };
        expect(getErrorStatusCode(error)).toBe(429);
      });

      it('should handle error.code for 500', () => {
        const error = {
          code: 500,
        };
        expect(getErrorStatusCode(error)).toBe(500);
      });

      it('should handle error.code for 502', () => {
        const error = {
          code: 502,
        };
        expect(getErrorStatusCode(error)).toBe(502);
      });
    });

    describe('error.status detection', () => {
      it('should extract status from error.status', () => {
        const error = {
          status: 401,
        };
        expect(getErrorStatusCode(error)).toBe(401);
      });

      it('should handle error.status for 403', () => {
        const error = {
          status: 403,
        };
        expect(getErrorStatusCode(error)).toBe(403);
      });

      it('should handle error.status for 404', () => {
        const error = {
          status: 404,
        };
        expect(getErrorStatusCode(error)).toBe(404);
      });

      it('should handle error.status for 410', () => {
        const error = {
          status: 410,
        };
        expect(getErrorStatusCode(error)).toBe(410);
      });

      it('should handle error.status for 429', () => {
        const error = {
          status: 429,
        };
        expect(getErrorStatusCode(error)).toBe(429);
      });

      it('should handle error.status for 500', () => {
        const error = {
          status: 500,
        };
        expect(getErrorStatusCode(error)).toBe(500);
      });
    });

    describe('precedence: error.response.status > error.code > error.status', () => {
      it('should prefer error.response.status over error.code', () => {
        const error = {
          response: { status: 401 },
          code: 500,
        };
        expect(getErrorStatusCode(error)).toBe(401);
      });

      it('should prefer error.response.status over error.status', () => {
        const error = {
          response: { status: 403 },
          status: 500,
        };
        expect(getErrorStatusCode(error)).toBe(403);
      });

      it('should prefer error.response.status over both error.code and error.status', () => {
        const error = {
          response: { status: 404 },
          code: 500,
          status: 503,
        };
        expect(getErrorStatusCode(error)).toBe(404);
      });

      it('should prefer error.code over error.status when no response.status', () => {
        const error = {
          code: 429,
          status: 500,
        };
        expect(getErrorStatusCode(error)).toBe(429);
      });

      it('should use error.status as last fallback', () => {
        const error = {
          status: 410,
        };
        expect(getErrorStatusCode(error)).toBe(410);
      });
    });

    describe('edge cases', () => {
      it('should return null when no status code is present', () => {
        const error = {
          message: 'Network error',
        };
        expect(getErrorStatusCode(error)).toBeNull();
      });

      it('should return null for empty error object', () => {
        const error = {};
        expect(getErrorStatusCode(error)).toBeNull();
      });

      it('should ignore non-numeric error.code', () => {
        const error = {
          code: 'ECONNREFUSED',
          status: 500,
        };
        expect(getErrorStatusCode(error)).toBe(500);
      });

      it('should ignore non-numeric error.status', () => {
        const error = {
          status: 'error',
        };
        expect(getErrorStatusCode(error)).toBeNull();
      });

      it('should handle error.response without status', () => {
        const error = {
          response: { data: 'Error' },
          code: 401,
        };
        expect(getErrorStatusCode(error)).toBe(401);
      });
    });
  });

  describe('classifyDriveError', () => {
    describe('401 - Authentication Expired', () => {
      it('should classify 401 from error.response.status as GOOGLE_AUTH_EXPIRED', () => {
        const error = { response: { status: 401 } };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('GOOGLE_AUTH_EXPIRED');
        expect(result.statusCode).toBe(401);
        expect(result.shouldRetry).toBe(false);
        expect(result.requiresFullResync).toBe(false);
      });

      it('should classify 401 from error.code as GOOGLE_AUTH_EXPIRED', () => {
        const error = { code: 401 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('GOOGLE_AUTH_EXPIRED');
        expect(result.statusCode).toBe(401);
      });

      it('should classify 401 from error.status as GOOGLE_AUTH_EXPIRED', () => {
        const error = { status: 401 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('GOOGLE_AUTH_EXPIRED');
        expect(result.statusCode).toBe(401);
      });
    });

    describe('403 - Permission Denied', () => {
      it('should classify 403 from error.response.status as PERMISSION_DENIED', () => {
        const error = { response: { status: 403 } };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('PERMISSION_DENIED');
        expect(result.statusCode).toBe(403);
        expect(result.shouldRetry).toBe(false);
        expect(result.requiresFullResync).toBe(false);
      });

      it('should classify 403 from error.code as PERMISSION_DENIED', () => {
        const error = { code: 403 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('PERMISSION_DENIED');
        expect(result.statusCode).toBe(403);
      });

      it('should classify 403 from error.status as PERMISSION_DENIED', () => {
        const error = { status: 403 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('PERMISSION_DENIED');
        expect(result.statusCode).toBe(403);
      });
    });

    describe('404 - Document Not Found', () => {
      it('should classify 404 from error.response.status as DOCUMENT_NOT_FOUND', () => {
        const error = { response: { status: 404 } };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('DOCUMENT_NOT_FOUND');
        expect(result.statusCode).toBe(404);
        expect(result.shouldRetry).toBe(false);
        expect(result.requiresFullResync).toBe(false);
      });

      it('should classify 404 from error.code as DOCUMENT_NOT_FOUND', () => {
        const error = { code: 404 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('DOCUMENT_NOT_FOUND');
        expect(result.statusCode).toBe(404);
      });

      it('should classify 404 from error.status as DOCUMENT_NOT_FOUND', () => {
        const error = { status: 404 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('DOCUMENT_NOT_FOUND');
        expect(result.statusCode).toBe(404);
      });
    });

    describe('410 - Token Expired (requires full resync)', () => {
      it('should classify 410 from error.response.status as TOKEN_EXPIRED', () => {
        const error = { response: { status: 410 } };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('TOKEN_EXPIRED');
        expect(result.statusCode).toBe(410);
        expect(result.shouldRetry).toBe(false);
        expect(result.requiresFullResync).toBe(true);
      });

      it('should classify 410 from error.code as TOKEN_EXPIRED', () => {
        const error = { code: 410 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('TOKEN_EXPIRED');
        expect(result.statusCode).toBe(410);
        expect(result.requiresFullResync).toBe(true);
      });

      it('should classify 410 from error.status as TOKEN_EXPIRED', () => {
        const error = { status: 410 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('TOKEN_EXPIRED');
        expect(result.statusCode).toBe(410);
        expect(result.requiresFullResync).toBe(true);
      });
    });

    describe('429 - Rate Limited (should retry with backoff)', () => {
      it('should classify 429 from error.response.status as RATE_LIMITED', () => {
        const error = { response: { status: 429 } };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('RATE_LIMITED');
        expect(result.statusCode).toBe(429);
        expect(result.shouldRetry).toBe(true);
        expect(result.requiresFullResync).toBe(false);
      });

      it('should classify 429 from error.code as RATE_LIMITED', () => {
        const error = { code: 429 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('RATE_LIMITED');
        expect(result.statusCode).toBe(429);
        expect(result.shouldRetry).toBe(true);
      });

      it('should classify 429 from error.status as RATE_LIMITED', () => {
        const error = { status: 429 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('RATE_LIMITED');
        expect(result.statusCode).toBe(429);
        expect(result.shouldRetry).toBe(true);
      });
    });

    describe('5xx - Server Errors (should retry with backoff)', () => {
      it('should classify 500 from error.response.status as SERVER_ERROR', () => {
        const error = { response: { status: 500 } };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('SERVER_ERROR');
        expect(result.statusCode).toBe(500);
        expect(result.shouldRetry).toBe(true);
        expect(result.requiresFullResync).toBe(false);
      });

      it('should classify 502 from error.code as SERVER_ERROR', () => {
        const error = { code: 502 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('SERVER_ERROR');
        expect(result.statusCode).toBe(502);
        expect(result.shouldRetry).toBe(true);
      });

      it('should classify 503 from error.status as SERVER_ERROR', () => {
        const error = { status: 503 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('SERVER_ERROR');
        expect(result.statusCode).toBe(503);
        expect(result.shouldRetry).toBe(true);
      });

      it('should classify 504 as SERVER_ERROR', () => {
        const error = { response: { status: 504 } };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('SERVER_ERROR');
        expect(result.statusCode).toBe(504);
        expect(result.shouldRetry).toBe(true);
      });

      it('should classify 599 as SERVER_ERROR', () => {
        const error = { code: 599 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('SERVER_ERROR');
        expect(result.statusCode).toBe(599);
        expect(result.shouldRetry).toBe(true);
      });

      it('should not classify 600 as SERVER_ERROR (out of range)', () => {
        const error = { code: 600 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('UNKNOWN_ERROR');
        expect(result.statusCode).toBe(600);
        expect(result.shouldRetry).toBe(false);
      });
    });

    describe('Unknown Errors', () => {
      it('should classify errors without status code as UNKNOWN_ERROR', () => {
        const error = { message: 'Network error' };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('UNKNOWN_ERROR');
        expect(result.statusCode).toBeNull();
        expect(result.shouldRetry).toBe(false);
        expect(result.requiresFullResync).toBe(false);
      });

      it('should classify unrecognized status codes as UNKNOWN_ERROR', () => {
        const error = { code: 418 };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('UNKNOWN_ERROR');
        expect(result.statusCode).toBe(418);
        expect(result.shouldRetry).toBe(false);
      });

      it('should classify 400 as UNKNOWN_ERROR', () => {
        const error = { response: { status: 400 } };
        const result = classifyDriveError(error);
        
        expect(result.type).toBe('UNKNOWN_ERROR');
        expect(result.statusCode).toBe(400);
      });
    });
  });

  describe('Helper Functions', () => {
    describe('shouldRetryError', () => {
      it('should return true for 429 rate limit errors', () => {
        expect(shouldRetryError({ response: { status: 429 } })).toBe(true);
        expect(shouldRetryError({ code: 429 })).toBe(true);
        expect(shouldRetryError({ status: 429 })).toBe(true);
      });

      it('should return true for 5xx server errors', () => {
        expect(shouldRetryError({ response: { status: 500 } })).toBe(true);
        expect(shouldRetryError({ code: 502 })).toBe(true);
        expect(shouldRetryError({ status: 503 })).toBe(true);
        expect(shouldRetryError({ code: 504 })).toBe(true);
      });

      it('should return false for 401 auth errors', () => {
        expect(shouldRetryError({ response: { status: 401 } })).toBe(false);
        expect(shouldRetryError({ code: 401 })).toBe(false);
        expect(shouldRetryError({ status: 401 })).toBe(false);
      });

      it('should return false for 403 permission errors', () => {
        expect(shouldRetryError({ response: { status: 403 } })).toBe(false);
        expect(shouldRetryError({ code: 403 })).toBe(false);
      });

      it('should return false for 404 not found errors', () => {
        expect(shouldRetryError({ code: 404 })).toBe(false);
      });

      it('should return false for 410 token expired errors', () => {
        expect(shouldRetryError({ response: { status: 410 } })).toBe(false);
        expect(shouldRetryError({ code: 410 })).toBe(false);
      });

      it('should return false for unknown errors', () => {
        expect(shouldRetryError({ message: 'Network error' })).toBe(false);
        expect(shouldRetryError({ code: 400 })).toBe(false);
      });
    });

    describe('requiresFullResync', () => {
      it('should return true for 410 token expired errors', () => {
        expect(requiresFullResync({ response: { status: 410 } })).toBe(true);
        expect(requiresFullResync({ code: 410 })).toBe(true);
        expect(requiresFullResync({ status: 410 })).toBe(true);
      });

      it('should return false for all other error codes', () => {
        expect(requiresFullResync({ response: { status: 401 } })).toBe(false);
        expect(requiresFullResync({ code: 403 })).toBe(false);
        expect(requiresFullResync({ status: 404 })).toBe(false);
        expect(requiresFullResync({ code: 429 })).toBe(false);
        expect(requiresFullResync({ status: 500 })).toBe(false);
        expect(requiresFullResync({ message: 'Error' })).toBe(false);
      });
    });

    describe('isAuthError', () => {
      it('should return true for 401 errors', () => {
        expect(isAuthError({ response: { status: 401 } })).toBe(true);
        expect(isAuthError({ code: 401 })).toBe(true);
        expect(isAuthError({ status: 401 })).toBe(true);
      });

      it('should return false for all other error codes', () => {
        expect(isAuthError({ response: { status: 403 } })).toBe(false);
        expect(isAuthError({ code: 404 })).toBe(false);
        expect(isAuthError({ status: 410 })).toBe(false);
        expect(isAuthError({ code: 429 })).toBe(false);
        expect(isAuthError({ status: 500 })).toBe(false);
        expect(isAuthError({ message: 'Error' })).toBe(false);
      });
    });
  });

  describe('Real-world Error Scenarios', () => {
    it('should handle Google API error with error.code', () => {
      const googleError = {
        code: 429,
        errors: [{ domain: 'usageLimits', reason: 'rateLimitExceeded' }],
      };
      
      const result = classifyDriveError(googleError);
      expect(result.type).toBe('RATE_LIMITED');
      expect(result.shouldRetry).toBe(true);
    });

    it('should handle Axios error with error.response.status', () => {
      const axiosError = {
        response: {
          status: 503,
          data: { error: 'Service Unavailable' },
        },
        config: {},
      };
      
      const result = classifyDriveError(axiosError);
      expect(result.type).toBe('SERVER_ERROR');
      expect(result.shouldRetry).toBe(true);
    });

    it('should handle fetch-style error with error.status', () => {
      const fetchError = {
        status: 404,
        statusText: 'Not Found',
      };
      
      const result = classifyDriveError(fetchError);
      expect(result.type).toBe('DOCUMENT_NOT_FOUND');
      expect(result.shouldRetry).toBe(false);
    });

    it('should prioritize error.response.status in complex error objects', () => {
      const complexError = {
        response: { status: 401 }, // Should use this
        code: 500,                  // Should ignore
        status: 503,                // Should ignore
      };
      
      const result = classifyDriveError(complexError);
      expect(result.type).toBe('GOOGLE_AUTH_EXPIRED');
      expect(result.statusCode).toBe(401);
    });

    it('should handle network errors without status codes', () => {
      const networkError = {
        message: 'Network request failed',
        code: 'ECONNREFUSED',
      };
      
      const result = classifyDriveError(networkError);
      expect(result.type).toBe('UNKNOWN_ERROR');
      expect(result.statusCode).toBeNull();
      expect(result.shouldRetry).toBe(false);
    });
  });

  describe('Integration with driveChanges.ts patterns', () => {
    it('should correctly identify auth errors for token clearing', () => {
      const authErrors = [
        { response: { status: 401 } },
        { code: 401 },
        { status: 401 },
      ];
      
      authErrors.forEach(error => {
        expect(isAuthError(error)).toBe(true);
        const classified = classifyDriveError(error);
        expect(classified.type).toBe('GOOGLE_AUTH_EXPIRED');
        expect(classified.shouldRetry).toBe(false);
      });
    });

    it('should correctly identify token expiry for full resync', () => {
      const tokenExpiredErrors = [
        { response: { status: 410 } },
        { code: 410 },
        { status: 410 },
      ];
      
      tokenExpiredErrors.forEach(error => {
        expect(requiresFullResync(error)).toBe(true);
        const classified = classifyDriveError(error);
        expect(classified.type).toBe('TOKEN_EXPIRED');
        expect(classified.requiresFullResync).toBe(true);
      });
    });

    it('should correctly identify retryable errors for exponential backoff', () => {
      const retryableErrors = [
        { response: { status: 429 } },
        { code: 500 },
        { status: 502 },
        { code: 503 },
        { response: { status: 504 } },
      ];
      
      retryableErrors.forEach(error => {
        expect(shouldRetryError(error)).toBe(true);
        const classified = classifyDriveError(error);
        expect(classified.shouldRetry).toBe(true);
      });
    });

    it('should not retry non-retryable errors', () => {
      const nonRetryableErrors = [
        { response: { status: 401 } },
        { code: 403 },
        { status: 404 },
        { code: 410 },
        { status: 400 },
      ];
      
      nonRetryableErrors.forEach(error => {
        expect(shouldRetryError(error)).toBe(false);
        const classified = classifyDriveError(error);
        expect(classified.shouldRetry).toBe(false);
      });
    });
  });
});
