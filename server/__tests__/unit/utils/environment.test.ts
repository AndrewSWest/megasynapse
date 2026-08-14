const originalEnv = process.env;

describe('environment utilities', () => {
  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('isProduction', () => {
    it('returns true when REPLIT_DEPLOYMENT is set', async () => {
      process.env.REPLIT_DEPLOYMENT = '1';
      const { isProduction } = await import('../../../utils/environment');
      expect(isProduction()).toBe(true);
    });

    it('returns true when REPLIT_DEPLOYMENT is any truthy string', async () => {
      process.env.REPLIT_DEPLOYMENT = 'true';
      const { isProduction } = await import('../../../utils/environment');
      expect(isProduction()).toBe(true);
    });

    it('returns false when REPLIT_DEPLOYMENT is not set', async () => {
      delete process.env.REPLIT_DEPLOYMENT;
      const { isProduction } = await import('../../../utils/environment');
      expect(isProduction()).toBe(false);
    });

    it('returns false when REPLIT_DEPLOYMENT is empty string', async () => {
      process.env.REPLIT_DEPLOYMENT = '';
      const { isProduction } = await import('../../../utils/environment');
      expect(isProduction()).toBe(false);
    });
  });

  describe('isDevEnvironment', () => {
    it('returns true when REPLIT_DEPLOYMENT is not set', async () => {
      delete process.env.REPLIT_DEPLOYMENT;
      const { isDevEnvironment } = await import('../../../utils/environment');
      expect(isDevEnvironment()).toBe(true);
    });

    it('returns true when REPLIT_DEPLOYMENT is empty string', async () => {
      process.env.REPLIT_DEPLOYMENT = '';
      const { isDevEnvironment } = await import('../../../utils/environment');
      expect(isDevEnvironment()).toBe(true);
    });

    it('returns false when REPLIT_DEPLOYMENT is set', async () => {
      process.env.REPLIT_DEPLOYMENT = '1';
      const { isDevEnvironment } = await import('../../../utils/environment');
      expect(isDevEnvironment()).toBe(false);
    });

    it('is always the inverse of isProduction', async () => {
      process.env.REPLIT_DEPLOYMENT = '1';
      const { isProduction, isDevEnvironment } = await import('../../../utils/environment');
      expect(isDevEnvironment()).toBe(!isProduction());
    });
  });

  describe('getEnvForEnvironment', () => {
    it('returns production env var when in production', async () => {
      process.env.REPLIT_DEPLOYMENT = '1';
      process.env.PROD_KEY = 'prod-value';
      process.env.DEV_KEY = 'dev-value';
      const { getEnvForEnvironment } = await import('../../../utils/environment');
      expect(getEnvForEnvironment('PROD_KEY', 'DEV_KEY')).toBe('prod-value');
    });

    it('returns development env var when in development', async () => {
      delete process.env.REPLIT_DEPLOYMENT;
      process.env.PROD_KEY = 'prod-value';
      process.env.DEV_KEY = 'dev-value';
      const { getEnvForEnvironment } = await import('../../../utils/environment');
      expect(getEnvForEnvironment('PROD_KEY', 'DEV_KEY')).toBe('dev-value');
    });

    it('returns undefined when production key is not set in production', async () => {
      process.env.REPLIT_DEPLOYMENT = '1';
      delete process.env.PROD_KEY;
      process.env.DEV_KEY = 'dev-value';
      const { getEnvForEnvironment } = await import('../../../utils/environment');
      expect(getEnvForEnvironment('PROD_KEY', 'DEV_KEY')).toBeUndefined();
    });

    it('returns undefined when development key is not set in development', async () => {
      delete process.env.REPLIT_DEPLOYMENT;
      process.env.PROD_KEY = 'prod-value';
      delete process.env.DEV_KEY;
      const { getEnvForEnvironment } = await import('../../../utils/environment');
      expect(getEnvForEnvironment('PROD_KEY', 'DEV_KEY')).toBeUndefined();
    });
  });

  describe('getBaseUrlFromRequest', () => {
    it('constructs URL with https when request is secure', async () => {
      const { getBaseUrlFromRequest } = await import('../../../utils/environment');
      const mockReq = {
        get: (header: string) => header === 'host' ? 'example.com' : undefined,
        secure: true,
      };
      expect(getBaseUrlFromRequest(mockReq)).toBe('https://example.com');
    });

    it('constructs URL with http when request is not secure', async () => {
      const { getBaseUrlFromRequest } = await import('../../../utils/environment');
      const mockReq = {
        get: (header: string) => header === 'host' ? 'example.com' : undefined,
        secure: false,
      };
      expect(getBaseUrlFromRequest(mockReq)).toBe('http://example.com');
    });

    it('falls back to localhost:5000 when host header is missing', async () => {
      const { getBaseUrlFromRequest } = await import('../../../utils/environment');
      const mockReq = {
        get: () => undefined,
        secure: false,
      };
      expect(getBaseUrlFromRequest(mockReq)).toBe('http://localhost:5000');
    });

    it('includes port when present in host header', async () => {
      const { getBaseUrlFromRequest } = await import('../../../utils/environment');
      const mockReq = {
        get: (header: string) => header === 'host' ? 'example.com:8080' : undefined,
        secure: true,
      };
      expect(getBaseUrlFromRequest(mockReq)).toBe('https://example.com:8080');
    });

    it('falls back to localhost:5000 when host header is empty string', async () => {
      const { getBaseUrlFromRequest } = await import('../../../utils/environment');
      const mockReq = {
        get: () => '',
        secure: false,
      };
      expect(getBaseUrlFromRequest(mockReq)).toBe('http://localhost:5000');
    });

    it('uses X-Forwarded-Proto when behind reverse proxy', async () => {
      const { getBaseUrlFromRequest } = await import('../../../utils/environment');
      const mockReq = {
        get: (header: string) => {
          if (header === 'host') return 'example.com';
          if (header === 'x-forwarded-proto') return 'https';
          return undefined;
        },
        secure: false, // Not directly secure, but behind HTTPS proxy
      };
      expect(getBaseUrlFromRequest(mockReq)).toBe('https://example.com');
    });

    it('prefers X-Forwarded-Proto over req.secure', async () => {
      const { getBaseUrlFromRequest } = await import('../../../utils/environment');
      const mockReq = {
        get: (header: string) => {
          if (header === 'host') return 'example.com';
          if (header === 'x-forwarded-proto') return 'http';
          return undefined;
        },
        secure: true, // Direct connection is secure but proxy says http
      };
      expect(getBaseUrlFromRequest(mockReq)).toBe('http://example.com');
    });

    it('handles multiple protocols in X-Forwarded-Proto (takes first)', async () => {
      const { getBaseUrlFromRequest } = await import('../../../utils/environment');
      const mockReq = {
        get: (header: string) => {
          if (header === 'host') return 'example.com';
          if (header === 'x-forwarded-proto') return 'https, http';
          return undefined;
        },
        secure: false,
      };
      expect(getBaseUrlFromRequest(mockReq)).toBe('https://example.com');
    });
  });
});
