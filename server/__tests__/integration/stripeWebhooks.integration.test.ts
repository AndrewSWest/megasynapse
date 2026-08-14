import { describe, it, expect, jest, beforeEach, afterAll } from '@jest/globals';
import type { Subscription as LocalSubscription } from '../../../shared/schema';

jest.mock('../../storage', () => ({
  storage: {
    getSubscription: jest.fn(),
    getSubscriptionByStripeSubscriptionId: jest.fn(),
    updateSubscription: jest.fn(),
    upsertSubscription: jest.fn(),
    isStripeEventProcessed: jest.fn(),
    markStripeEventProcessed: jest.fn(),
    getUsagePeriod: jest.fn(),
    createUsagePeriod: jest.fn(),
    getActiveUsagePeriod: jest.fn().mockResolvedValue(null as any),
    closeUsagePeriod: jest.fn().mockResolvedValue(undefined as any),
  },
}));

jest.mock('../../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../../services/stripe', () => ({
  isStripeConfigured: jest.fn(() => true),
  constructWebhookEvent: jest.fn(),
  extractDiscountCodeType: jest.fn(() => null),
  getSubscription: jest.fn(),
}));

jest.mock('../../services/tokenUsage', () => ({
  ensureUsagePeriod: jest.fn().mockResolvedValue({} as any),
  getSubscriptionWithComplimentary: jest.fn(),
}));

import { storage } from '../../storage';
import { constructWebhookEvent, getSubscription, extractDiscountCodeType } from '../../services/stripe';
import { Request, Response } from 'express';
import type Stripe from 'stripe';
import type { Result, AppError } from '../../utils/errors';

const mockStorage = storage as jest.Mocked<typeof storage>;
const mockConstructWebhookEvent = constructWebhookEvent as jest.MockedFunction<typeof constructWebhookEvent>;
const mockGetSubscription = getSubscription as jest.MockedFunction<typeof getSubscription>;
const mockExtractDiscountCodeType = extractDiscountCodeType as jest.MockedFunction<typeof extractDiscountCodeType>;

function mockSubscriptionResult(subscription: Stripe.Subscription): Result<Stripe.Subscription | null> {
  return { ok: true, value: subscription };
}

function mockSubscriptionNotFound(): Result<Stripe.Subscription | null> {
  return { ok: true, value: null };
}

function mockSubscriptionError(message: string): Result<Stripe.Subscription | null> {
  return {
    ok: false,
    error: {
      code: 'STRIPE_API_ERROR' as any,
      message,
      userMessage: message,
      statusCode: 500,
      isTransient: true,
    },
  };
}

function mockEventResult(event: Stripe.Event): Result<Stripe.Event> {
  return { ok: true, value: event };
}

function mockEventError(code: string, message: string): Result<Stripe.Event> {
  return {
    ok: false,
    error: {
      code: code as any,
      message,
      userMessage: message,
      statusCode: 400,
      isTransient: false,
    },
  };
}

import { createWebhookRouter } from '../../routes/subscriptionRoutes';

// Test data factories
function createLocalSubscription(overrides: Partial<LocalSubscription> = {}): LocalSubscription {
  return {
    id: 1,
    userId: 'user-123',
    stripeCustomerId: 'cus_test_customer123',
    stripeSubscriptionId: 'sub_test_subscription123',
    planTier: 'basic',
    billingPeriod: 'monthly',
    status: 'active',
    currentPeriodEnd: new Date(),
    cancelAtPeriodEnd: false,
    hasUsedTrial: false,
    complimentary: false,
    discountCodeType: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function createStripeSubscription(overrides: Partial<Record<string, any>> = {}): Stripe.Subscription {
  return {
    id: 'sub_test_subscription123',
    status: 'active',
    current_period_end: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
    cancel_at_period_end: false,
    discount: null,
    items: { data: [{ price: { lookup_key: 'basic_monthly' } }] },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

function createStripeEvent(type: string, object: any, eventId?: string): Stripe.Event {
  return {
    id: eventId || `evt_test_${type.replace(/\./g, '_')}`,
    type,
    data: { object },
  } as unknown as Stripe.Event;
}

describe('Stripe Webhook Integration Tests', () => {
  let webhookRouter: any;
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let statusCode: number;
  let responseData: any;

  // Helper to invoke the webhook handler
  async function invokeHandler() {
    const handler = webhookRouter.stack[0].route.stack[0].handle;
    await handler(mockReq as Request, mockRes as Response);
    return { statusCode, responseData };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    webhookRouter = createWebhookRouter();

    statusCode = 200;
    responseData = null;

    // Default: event not yet processed (idempotency check passes)
    mockStorage.isStripeEventProcessed.mockResolvedValue(false);
    mockStorage.markStripeEventProcessed.mockResolvedValue(undefined);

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

    mockReq = {
      headers: {
        'stripe-signature': 'test_signature_abc123',
      },
      body: Buffer.from('{}'),
    };
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  describe('checkout.session.completed', () => {
    const checkoutSession = {
      id: 'cs_test_checkout123',
      object: 'checkout.session',
      customer: 'cus_test_customer123',
      subscription: 'sub_test_subscription123',
      metadata: {
        userId: 'user-123',
        planTier: 'basic',
        billingPeriod: 'monthly',
      },
    } as unknown as Stripe.Checkout.Session;

    const stripeSubscription = {
      id: 'sub_test_subscription123',
      status: 'active',
      current_period_end: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
      cancel_at_period_end: false,
      discount: null,
      items: { data: [{ price: { lookup_key: 'basic_monthly' } }] },
    } as unknown as Stripe.Subscription;

    it('should create a new subscription when checkout completes for new user', async () => {
      const event = {
        id: 'evt_test_checkout_completed',
        type: 'checkout.session.completed',
        data: { object: checkoutSession },
      } as unknown as Stripe.Event;

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockGetSubscription.mockResolvedValue(mockSubscriptionResult(stripeSubscription));
      mockStorage.upsertSubscription.mockResolvedValue({
        id: 1,
        userId: 'user-123',
        stripeCustomerId: 'cus_test_customer123',
        stripeSubscriptionId: 'sub_test_subscription123',
        planTier: 'basic',
        billingPeriod: 'monthly',
        status: 'active',
        currentPeriodEnd: new Date((stripeSubscription as any).current_period_end * 1000),
        cancelAtPeriodEnd: false,
        hasUsedTrial: false,
        complimentary: false,
        discountCodeType: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const handler = webhookRouter.stack[0].route.stack[0].handle;
      await handler(mockReq as Request, mockRes as Response);

      expect(mockConstructWebhookEvent).toHaveBeenCalledWith(
        mockReq.body,
        'test_signature_abc123'
      );
      expect(mockGetSubscription).toHaveBeenCalledWith('sub_test_subscription123');
      expect(mockStorage.upsertSubscription).toHaveBeenCalledWith({
        userId: 'user-123',
        stripeCustomerId: 'cus_test_customer123',
        stripeSubscriptionId: 'sub_test_subscription123',
        planTier: 'basic',
        billingPeriod: 'monthly',
        status: 'active',
        currentPeriodEnd: expect.any(Date),
        cancelAtPeriodEnd: false,
        hasUsedTrial: undefined,
        discountCodeType: null,
      });
      expect(statusCode).toBe(200);
      expect(responseData).toEqual({ received: true });
      expect(mockStorage.markStripeEventProcessed).toHaveBeenCalledWith(
        'evt_test_checkout_completed',
        'checkout.session.completed'
      );
    });

    it('should upsert subscription when checkout completes for returning user', async () => {
      const event = {
        id: 'evt_test_checkout_completed_existing',
        type: 'checkout.session.completed',
        data: { object: checkoutSession },
      } as unknown as Stripe.Event;

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockGetSubscription.mockResolvedValue(mockSubscriptionResult(stripeSubscription));
      mockStorage.upsertSubscription.mockResolvedValue({
        id: 1,
        userId: 'user-123',
        stripeCustomerId: 'cus_test_customer123',
        stripeSubscriptionId: 'sub_test_subscription123',
        planTier: 'basic',
        billingPeriod: 'monthly',
        status: 'active',
        currentPeriodEnd: new Date(),
        cancelAtPeriodEnd: false,
        hasUsedTrial: false,
        complimentary: false,
        discountCodeType: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const handler = webhookRouter.stack[0].route.stack[0].handle;
      await handler(mockReq as Request, mockRes as Response);

      expect(mockStorage.upsertSubscription).toHaveBeenCalledWith({
        userId: 'user-123',
        stripeCustomerId: 'cus_test_customer123',
        stripeSubscriptionId: 'sub_test_subscription123',
        planTier: 'basic',
        billingPeriod: 'monthly',
        status: 'active',
        currentPeriodEnd: expect.any(Date),
        cancelAtPeriodEnd: false,
        hasUsedTrial: undefined,
        discountCodeType: null,
      });
      expect(statusCode).toBe(200);
    });

    it('should extract discount code from subscription with coupon', async () => {
      const discountedSubscription = {
        ...stripeSubscription,
        discount: {
          coupon: {
            metadata: { code_type: 'early_bird' },
          },
        },
      } as unknown as Stripe.Subscription;

      const event = {
        id: 'evt_test_checkout_with_discount',
        type: 'checkout.session.completed',
        data: { object: checkoutSession },
      } as unknown as Stripe.Event;

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockGetSubscription.mockResolvedValue(mockSubscriptionResult(discountedSubscription));
      mockExtractDiscountCodeType.mockReturnValue('early_bird');
      mockStorage.upsertSubscription.mockResolvedValue({
        id: 1,
        userId: 'user-123',
        stripeCustomerId: 'cus_test_customer123',
        stripeSubscriptionId: 'sub_test_subscription123',
        planTier: 'basic',
        billingPeriod: 'monthly',
        status: 'active',
        currentPeriodEnd: new Date(),
        cancelAtPeriodEnd: false,
        hasUsedTrial: false,
        complimentary: false,
        discountCodeType: 'early_bird',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const handler = webhookRouter.stack[0].route.stack[0].handle;
      await handler(mockReq as Request, mockRes as Response);

      expect(mockExtractDiscountCodeType).toHaveBeenCalled();
      expect(mockStorage.upsertSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          discountCodeType: 'early_bird',
        })
      );
    });

    it('should handle missing metadata gracefully', async () => {
      const sessionWithoutMetadata = {
        id: 'cs_test_no_metadata',
        object: 'checkout.session',
        customer: 'cus_test',
        subscription: 'sub_test',
        metadata: {},
      } as unknown as Stripe.Checkout.Session;

      const event = {
        id: 'evt_test_no_metadata',
        type: 'checkout.session.completed',
        data: { object: sessionWithoutMetadata },
      } as unknown as Stripe.Event;

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));

      const handler = webhookRouter.stack[0].route.stack[0].handle;
      await handler(mockReq as Request, mockRes as Response);

      expect(mockStorage.upsertSubscription).not.toHaveBeenCalled();
      expect(statusCode).toBe(200);
    });

    it('should return 500 when Stripe subscription retrieval fails', async () => {
      const event = {
        id: 'evt_test_stripe_error',
        type: 'checkout.session.completed',
        data: { object: checkoutSession },
      } as unknown as Stripe.Event;

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockGetSubscription.mockResolvedValue(mockSubscriptionError('Stripe API rate limited'));

      const handler = webhookRouter.stack[0].route.stack[0].handle;
      await handler(mockReq as Request, mockRes as Response);

      expect(mockStorage.upsertSubscription).not.toHaveBeenCalled();
      expect(statusCode).toBe(500);
    });

    it('should gracefully handle when subscription not found in Stripe', async () => {
      const event = {
        id: 'evt_test_sub_not_found',
        type: 'checkout.session.completed',
        data: { object: checkoutSession },
      } as unknown as Stripe.Event;

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockGetSubscription.mockResolvedValue(mockSubscriptionNotFound());

      const handler = webhookRouter.stack[0].route.stack[0].handle;
      await handler(mockReq as Request, mockRes as Response);

      expect(mockStorage.upsertSubscription).not.toHaveBeenCalled();
      expect(statusCode).toBe(200);
    });

    it('should use client_reference_id when present', async () => {
      const sessionWithClientRef = {
        id: 'cs_test_client_ref',
        object: 'checkout.session',
        customer: 'cus_test_customer123',
        subscription: 'sub_test_subscription123',
        client_reference_id: 'user-from-client-ref',
        metadata: {
          userId: 'user-from-metadata',
          planTier: 'basic',
          billingPeriod: 'monthly',
        },
      } as unknown as Stripe.Checkout.Session;

      const stripeSubscriptionLocal = {
        id: 'sub_test_subscription123',
        status: 'active',
        current_period_end: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
        cancel_at_period_end: false,
        discount: null,
        items: { data: [{ price: { lookup_key: 'basic_monthly' } }] },
      } as unknown as Stripe.Subscription;

      const event = {
        id: 'evt_test_client_ref',
        type: 'checkout.session.completed',
        data: { object: sessionWithClientRef },
      } as unknown as Stripe.Event;

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockGetSubscription.mockResolvedValue(mockSubscriptionResult(stripeSubscriptionLocal));
      mockStorage.upsertSubscription.mockResolvedValue({
        id: 1,
        userId: 'user-from-client-ref',
        stripeCustomerId: 'cus_test_customer123',
        stripeSubscriptionId: 'sub_test_subscription123',
        planTier: 'basic',
        billingPeriod: 'monthly',
        status: 'active',
        currentPeriodEnd: new Date(),
        cancelAtPeriodEnd: false,
        hasUsedTrial: false,
        complimentary: false,
        discountCodeType: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const handler = webhookRouter.stack[0].route.stack[0].handle;
      await handler(mockReq as Request, mockRes as Response);

      expect(mockStorage.upsertSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-from-client-ref',
        })
      );
      expect(statusCode).toBe(200);
    });

    it('should fall back to metadata.userId when client_reference_id is not present', async () => {
      const sessionWithoutClientRef = {
        id: 'cs_test_no_client_ref',
        object: 'checkout.session',
        customer: 'cus_test_customer456',
        subscription: 'sub_test_subscription456',
        client_reference_id: null,
        metadata: {
          userId: 'user-from-metadata',
          planTier: 'basic',
          billingPeriod: 'monthly',
        },
      } as unknown as Stripe.Checkout.Session;

      const stripeSubscriptionLocal = {
        id: 'sub_test_subscription456',
        status: 'active',
        current_period_end: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
        cancel_at_period_end: false,
        discount: null,
        items: { data: [{ price: { lookup_key: 'basic_monthly' } }] },
      } as unknown as Stripe.Subscription;

      const event = {
        id: 'evt_test_metadata_fallback',
        type: 'checkout.session.completed',
        data: { object: sessionWithoutClientRef },
      } as unknown as Stripe.Event;

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockGetSubscription.mockResolvedValue(mockSubscriptionResult(stripeSubscriptionLocal));
      mockStorage.upsertSubscription.mockResolvedValue({
        id: 1,
        userId: 'user-from-metadata',
        stripeCustomerId: 'cus_test_customer456',
        stripeSubscriptionId: 'sub_test_subscription456',
        planTier: 'basic',
        billingPeriod: 'monthly',
        status: 'active',
        currentPeriodEnd: new Date(),
        cancelAtPeriodEnd: false,
        hasUsedTrial: false,
        complimentary: false,
        discountCodeType: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const handler = webhookRouter.stack[0].route.stack[0].handle;
      await handler(mockReq as Request, mockRes as Response);

      expect(mockStorage.upsertSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-from-metadata',
        })
      );
      expect(statusCode).toBe(200);
    });
  });

  describe('customer.subscription.updated', () => {
    const stripeSubscription = createStripeSubscription();
    const existingSubscription = createLocalSubscription({ status: 'trialing' });

    it('should update subscription status when subscription is renewed', async () => {
      mockExtractDiscountCodeType.mockReturnValue(null);
      const event = createStripeEvent('customer.subscription.updated', stripeSubscription);

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.getSubscriptionByStripeSubscriptionId.mockResolvedValue(existingSubscription);
      mockStorage.updateSubscription.mockResolvedValue({ ...existingSubscription, status: 'active' });

      await invokeHandler();

      expect(mockStorage.getSubscriptionByStripeSubscriptionId).toHaveBeenCalledWith('sub_test_subscription123');
      expect(mockStorage.updateSubscription).toHaveBeenCalledWith('user-123', {
        status: 'active',
        planTier: 'basic',
        currentPeriodEnd: expect.any(Date),
        cancelAtPeriodEnd: false,
      });
      expect(statusCode).toBe(200);
    });

    it('should handle trial ending and becoming active', async () => {
      mockExtractDiscountCodeType.mockReturnValue(null);
      const trialEndedSubscription = createStripeSubscription({ status: 'active' });
      const trialingSubscription = createLocalSubscription({ status: 'trialing' });
      const event = createStripeEvent('customer.subscription.updated', trialEndedSubscription, 'evt_test_trial_ended');

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.getSubscriptionByStripeSubscriptionId.mockResolvedValue(trialingSubscription);
      mockStorage.updateSubscription.mockResolvedValue({ ...trialingSubscription, status: 'active' });

      await invokeHandler();

      expect(mockStorage.updateSubscription).toHaveBeenCalledWith('user-123', 
        expect.objectContaining({ status: 'active' })
      );
    });

    it('should warn when subscription not found locally', async () => {
      const event = createStripeEvent('customer.subscription.updated', stripeSubscription, 'evt_test_not_found');

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.getSubscriptionByStripeSubscriptionId.mockResolvedValue(undefined);

      await invokeHandler();

      expect(mockStorage.updateSubscription).not.toHaveBeenCalled();
      expect(statusCode).toBe(200);
    });
  });

  describe('customer.subscription.deleted', () => {
    const deletedSubscription = createStripeSubscription({ status: 'canceled', current_period_end: Math.floor(Date.now() / 1000) });
    const existingSubscription = createLocalSubscription();

    it('should mark subscription as canceled when deleted', async () => {
      const event = createStripeEvent('customer.subscription.deleted', deletedSubscription);

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.getSubscriptionByStripeSubscriptionId.mockResolvedValue(existingSubscription);
      mockStorage.updateSubscription.mockResolvedValue({ ...existingSubscription, status: 'canceled' });

      await invokeHandler();

      expect(mockStorage.updateSubscription).toHaveBeenCalledWith('user-123', { status: 'canceled' });
      expect(statusCode).toBe(200);
    });

    it('should handle cancellation of non-existent local subscription', async () => {
      const event = createStripeEvent('customer.subscription.deleted', deletedSubscription, 'evt_test_not_found');

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.getSubscriptionByStripeSubscriptionId.mockResolvedValue(undefined);

      await invokeHandler();

      expect(mockStorage.updateSubscription).not.toHaveBeenCalled();
      expect(statusCode).toBe(200);
    });
  });

  describe('invoice.payment_failed', () => {
    const failedInvoice = {
      id: 'in_test_invoice123',
      parent: { subscription_details: { subscription: 'sub_test_subscription123' } },
      status: 'open',
    } as unknown as Stripe.Invoice;

    const existingSubscription = createLocalSubscription();

    it('should mark subscription as past_due when payment fails', async () => {
      const event = createStripeEvent('invoice.payment_failed', failedInvoice);

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.getSubscriptionByStripeSubscriptionId.mockResolvedValue(existingSubscription);
      mockStorage.updateSubscription.mockResolvedValue({ ...existingSubscription, status: 'past_due' });

      await invokeHandler();

      expect(mockStorage.updateSubscription).toHaveBeenCalledWith('user-123', { status: 'past_due' });
      expect(statusCode).toBe(200);
    });

    it('should ignore invoice without subscription', async () => {
      const invoiceWithoutSubscription = { id: 'in_test_one_time', parent: null, status: 'open' } as unknown as Stripe.Invoice;
      const event = createStripeEvent('invoice.payment_failed', invoiceWithoutSubscription, 'evt_test_no_sub');

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));

      await invokeHandler();

      expect(mockStorage.getSubscriptionByStripeSubscriptionId).not.toHaveBeenCalled();
      expect(mockStorage.updateSubscription).not.toHaveBeenCalled();
      expect(statusCode).toBe(200);
    });

    it('should handle payment failure for non-existent local subscription', async () => {
      const event = createStripeEvent('invoice.payment_failed', failedInvoice, 'evt_test_not_found');

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.getSubscriptionByStripeSubscriptionId.mockResolvedValue(undefined);

      await invokeHandler();

      expect(mockStorage.updateSubscription).not.toHaveBeenCalled();
      expect(statusCode).toBe(200);
    });
  });

  describe('Webhook signature validation', () => {
    it('should return 400 when signature is missing', async () => {
      mockReq.headers = {};
      await invokeHandler();

      expect(statusCode).toBe(400);
      expect(responseData.error.code).toBe('INVALID_SIGNATURE');
    });

    it('should return 400 when signature verification fails', async () => {
      mockConstructWebhookEvent.mockReturnValue(mockEventError('INVALID_SIGNATURE', 'Webhook signature verification failed'));
      await invokeHandler();

      expect(statusCode).toBe(400);
      expect(responseData.error.code).toBe('INVALID_SIGNATURE');
    });
  });

  describe('Unhandled event types', () => {
    it('should acknowledge unhandled event types without error', async () => {
      const event = createStripeEvent('payment_intent.succeeded', {});
      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));

      await invokeHandler();

      expect(statusCode).toBe(200);
      expect(responseData).toEqual({ received: true });
    });
  });

  describe('Handler error resilience', () => {
    it('should return 500 when storage operation fails', async () => {
      const stripeSubscription = createStripeSubscription({ id: 'sub_test' });
      const event = createStripeEvent('customer.subscription.updated', stripeSubscription, 'evt_test_storage_error');

      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.getSubscriptionByStripeSubscriptionId.mockRejectedValue(new Error('Database connection failed'));

      await invokeHandler();

      expect(statusCode).toBe(500);
      expect(responseData.error.code).toBe('INTERNAL_ERROR');
    });
  });

  describe('Idempotency', () => {
    it('should skip processing for already processed events', async () => {
      const event = createStripeEvent('checkout.session.completed', {}, 'evt_already_processed');
      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.isStripeEventProcessed.mockResolvedValue(true);

      await invokeHandler();

      expect(statusCode).toBe(200);
      expect(responseData).toEqual({ received: true, message: 'Event already processed' });
      expect(mockStorage.upsertSubscription).not.toHaveBeenCalled();
      expect(mockStorage.markStripeEventProcessed).not.toHaveBeenCalled();
    });

    it('should return 500 when idempotency check fails', async () => {
      const event = createStripeEvent('checkout.session.completed', {}, 'evt_db_error');
      mockConstructWebhookEvent.mockReturnValue(mockEventResult(event));
      mockStorage.isStripeEventProcessed.mockRejectedValue(new Error('Database connection failed'));

      await invokeHandler();

      expect(statusCode).toBe(500);
      expect(responseData.error.code).toBe('INTERNAL_ERROR');
      expect(mockStorage.upsertSubscription).not.toHaveBeenCalled();
    });
  });
});
