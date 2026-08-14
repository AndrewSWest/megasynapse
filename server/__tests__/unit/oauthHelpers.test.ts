import { extractLoginHint, buildOAuthOptions } from '../../utils/oauthHelpers';

describe('OAuth Helper Functions', () => {
  describe('extractLoginHint', () => {
    test('should extract valid login_hint string', () => {
      const queryParams = { login_hint: 'user@example.com' };
      const result = extractLoginHint(queryParams);
      expect(result).toBe('user@example.com');
    });

    test('should return undefined for array input (security)', () => {
      const queryParams = { login_hint: ['user1@example.com', 'user2@example.com'] };
      const result = extractLoginHint(queryParams);
      expect(result).toBeUndefined();
    });

    test('should return undefined when login_hint is missing', () => {
      const queryParams = {};
      const result = extractLoginHint(queryParams);
      expect(result).toBeUndefined();
    });

    test('should return undefined for null login_hint', () => {
      const queryParams = { login_hint: null as any };
      const result = extractLoginHint(queryParams);
      expect(result).toBeUndefined();
    });

    test('should return undefined for numeric login_hint', () => {
      const queryParams = { login_hint: 123 as any };
      const result = extractLoginHint(queryParams);
      expect(result).toBeUndefined();
    });

    test('should return undefined for object login_hint', () => {
      const queryParams = { login_hint: { email: 'user@example.com' } as any };
      const result = extractLoginHint(queryParams);
      expect(result).toBeUndefined();
    });

    test('should handle empty string login_hint', () => {
      const queryParams = { login_hint: '' };
      const result = extractLoginHint(queryParams);
      expect(result).toBeUndefined();
    });

    test('should preserve email format', () => {
      const email = 'test.user+tag@example.com';
      const queryParams = { login_hint: email };
      const result = extractLoginHint(queryParams);
      expect(result).toBe(email);
    });
  });

  describe('buildOAuthOptions', () => {
    test('should preserve base options without login_hint', () => {
      const baseOptions = {
        accessType: 'offline',
        prompt: 'select_account',
        include_granted_scopes: true,
      };
      const queryParams = {};
      const result = buildOAuthOptions(baseOptions, queryParams);
      
      expect(result).toEqual(baseOptions);
      expect(result.login_hint).toBeUndefined();
    });

    test('should add login_hint to base options', () => {
      const baseOptions = {
        accessType: 'offline',
        prompt: 'select_account',
        include_granted_scopes: true,
      };
      const queryParams = { login_hint: 'user@example.com' };
      const result = buildOAuthOptions(baseOptions, queryParams);
      
      expect(result).toEqual({
        ...baseOptions,
        login_hint: 'user@example.com',
      });
    });

    test('should not add login_hint for array input', () => {
      const baseOptions = {
        accessType: 'offline',
        prompt: 'select_account',
      };
      const queryParams = { login_hint: ['user1@example.com', 'user2@example.com'] };
      const result = buildOAuthOptions(baseOptions, queryParams);
      
      expect(result).toEqual(baseOptions);
      expect(result.login_hint).toBeUndefined();
    });

    test('should not mutate base options', () => {
      const baseOptions = {
        accessType: 'offline',
        prompt: 'select_account',
      };
      const originalOptions = { ...baseOptions };
      const queryParams = { login_hint: 'user@example.com' };
      
      buildOAuthOptions(baseOptions, queryParams);
      
      expect(baseOptions).toEqual(originalOptions);
    });

    test('should handle complex base options', () => {
      const baseOptions = {
        accessType: 'offline',
        prompt: 'consent select_account',
        include_granted_scopes: true,
        state: 'random-state-token',
        scope: 'profile email',
      };
      const queryParams = { login_hint: 'admin@example.com' };
      const result = buildOAuthOptions(baseOptions, queryParams);
      
      expect(result).toEqual({
        ...baseOptions,
        login_hint: 'admin@example.com',
      });
    });

    test('should preserve other query parameters', () => {
      const baseOptions = {
        accessType: 'offline',
      };
      const queryParams = {
        login_hint: 'user@example.com',
        redirect_uri: 'https://example.com/callback',
        other_param: 'value',
      };
      const result = buildOAuthOptions(baseOptions, queryParams);
      
      expect(result.login_hint).toBe('user@example.com');
      expect(result.accessType).toBe('offline');
      // Other query params should not be added to OAuth options
      expect(result.redirect_uri).toBeUndefined();
      expect(result.other_param).toBeUndefined();
    });
  });
});
