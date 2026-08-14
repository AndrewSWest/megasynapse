import { describe, it, expect, jest, beforeEach } from '@jest/globals';

jest.mock('../../../storage', () => ({
  storage: {
    getUser: jest.fn(),
    getSubscription: jest.fn(),
    countActivePremiumSubscriptions: jest.fn(),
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

jest.mock('../../../services/stripe', () => ({
  isStripeConfigured: jest.fn(() => true),
  getStripePublishableKey: jest.fn(() => 'pk_test_123'),
  createCheckoutSession: jest.fn(),
}));

jest.mock('../../../utils/environment', () => ({
  getBaseUrlFromRequest: jest.fn(() => 'https://example.com'),
}));

import { storage } from '../../../storage';
import { isStripeConfigured, createCheckoutSession } from '../../../services/stripe';
import { Request, Response } from 'express';

const mockStorage = storage as jest.Mocked<typeof storage>;
const mockIsStripeConfigured = isStripeConfigured as jest.MockedFunction<typeof isStripeConfigured>;
const mockCreateCheckoutSession = createCheckoutSession as jest.MockedFunction<typeof createCheckoutSession>;

import createSubscriptionRoutes from '../../../routes/subscriptionRoutes';

describe('Subscription Routes - Checkout Endpoint', () => {
  let router: any;
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let statusCode: number;
  let responseData: any;

  const isAuthenticated = (req: any, _res: any, next: any) => next();

  beforeEach(() => {
    jest.clearAllMocks();
    router = createSubscriptionRoutes(isAuthenticated);
    statusCode = 200;
    responseData = null;

    mockRes = {
      status: jest.fn((code: number) => {
        statusCode = code;
        return mockRes as Response;
      }),
      json: jest.fn((data: any) => {
        responseData = data;
        return mockRes as Response;
      }),
    };
  });

  async function invokeCheckoutHandler() {
    const route = router.stack.find((layer: any) => 
      layer.route?.path === '/subscription/checkout' && 
      layer.route?.methods?.post
    );
    if (!route) throw new Error('Checkout route not found');
    
    const handlers = route.route.stack;
    for (const handler of handlers) {
      await handler.handle(mockReq as Request, mockRes as Response, () => {});
    }
    return { statusCode, responseData };
  }

  describe('complimentary access check', () => {
    it('should return 400 with COMPLIMENTARY_ACCESS code for @megasynapse.com users', async () => {
      mockReq = {
        user: { claims: { sub: 'user-123' } },
        body: { planTier: 'basic', billingPeriod: 'monthly' },
        get: jest.fn(() => undefined) as any,
        headers: {},
        correlationId: 'test-correlation-id',
      };

      mockStorage.getUser.mockResolvedValue({
        id: 'user-123',
        email: 'test@megasynapse.com',
        createdAt: new Date(),
        updatedAt: new Date(),
        firstName: null,
        lastName: null,
        profileImageUrl: null,
      });

      await invokeCheckoutHandler();

      expect(statusCode).toBe(400);
      expect(responseData.error.code).toBe('COMPLIMENTARY_ACCESS');
    });

    it('should proceed with checkout for non-complimentary users', async () => {
      mockReq = {
        user: { claims: { sub: 'user-123' } },
        body: { planTier: 'basic', billingPeriod: 'monthly' },
        get: jest.fn(() => undefined) as any,
        headers: {},
        correlationId: 'test-correlation-id',
      };

      mockStorage.getUser.mockResolvedValue({
        id: 'user-123',
        email: 'regular@example.com',
        createdAt: new Date(),
        updatedAt: new Date(),
        firstName: null,
        lastName: null,
        profileImageUrl: null,
      });

      mockStorage.getSubscription.mockResolvedValue(null);
      mockCreateCheckoutSession.mockResolvedValue({ ok: true, value: { url: 'https://checkout.stripe.com/session' } } as any);

      await invokeCheckoutHandler();

      expect(mockCreateCheckoutSession).toHaveBeenCalled();
    });

    it('should not allow checkout when Stripe is not configured', async () => {
      mockReq = {
        user: { claims: { sub: 'user-123' } },
        body: { planTier: 'basic', billingPeriod: 'monthly' },
        get: jest.fn(() => undefined) as any,
        headers: {},
        correlationId: 'test-correlation-id',
      };

      mockIsStripeConfigured.mockReturnValue(false);

      await invokeCheckoutHandler();

      expect(statusCode).toBe(503);
      expect(responseData.error.code).toBe('STRIPE_NOT_CONFIGURED');
    });
  });
});
