import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { getSubscriptionPeriodEnd, getInvoiceSubscriptionId } from '../../../routes/subscriptionRoutes';
import { extractDiscountCodeType } from '../../../services/stripe';
import type Stripe from 'stripe';

describe('getStripePublishableKey', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('should return production publishable key in production', async () => {
    process.env.REPLIT_DEPLOYMENT = '1';
    process.env.STRIPE_PROD_PUBLISHABLE_KEY = 'pk_live_test123';
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_dev456';
    
    const { getStripePublishableKey } = await import('../../../services/stripe');
    expect(getStripePublishableKey()).toBe('pk_live_test123');
  });

  it('should return development publishable key in development', async () => {
    delete process.env.REPLIT_DEPLOYMENT;
    process.env.STRIPE_PROD_PUBLISHABLE_KEY = 'pk_live_test123';
    process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_dev456';
    
    const { getStripePublishableKey } = await import('../../../services/stripe');
    expect(getStripePublishableKey()).toBe('pk_test_dev456');
  });

  it('should return null when publishable key is not set', async () => {
    delete process.env.REPLIT_DEPLOYMENT;
    delete process.env.STRIPE_PUBLISHABLE_KEY;
    delete process.env.STRIPE_PROD_PUBLISHABLE_KEY;
    
    const { getStripePublishableKey } = await import('../../../services/stripe');
    expect(getStripePublishableKey()).toBeNull();
  });
});

describe('getSubscriptionPeriodEnd', () => {
  it('should extract period end from subscription current_period_end', () => {
    const timestamp = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
    const subscription = { current_period_end: timestamp } as unknown as Stripe.Subscription;

    const result = getSubscriptionPeriodEnd(subscription);
    expect(result).toEqual(new Date(timestamp * 1000));
  });

  it('should return fallback date when current_period_end is undefined', () => {
    const subscription = {} as unknown as Stripe.Subscription;

    const before = Date.now();
    const result = getSubscriptionPeriodEnd(subscription);
    const after = Date.now();

    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    expect(result.getTime()).toBeGreaterThanOrEqual(before + thirtyDaysMs);
    expect(result.getTime()).toBeLessThanOrEqual(after + thirtyDaysMs);
  });

  it('should return fallback date when current_period_end is zero', () => {
    const subscription = { current_period_end: 0 } as unknown as Stripe.Subscription;

    const before = Date.now();
    const result = getSubscriptionPeriodEnd(subscription);
    const after = Date.now();

    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    expect(result.getTime()).toBeGreaterThanOrEqual(before + thirtyDaysMs);
    expect(result.getTime()).toBeLessThanOrEqual(after + thirtyDaysMs);
  });
});

describe('getInvoiceSubscriptionId', () => {
  it('should extract subscription ID from parent.subscription_details.subscription string', () => {
    const invoice = {
      parent: { subscription_details: { subscription: 'sub_test123' } }
    } as unknown as Stripe.Invoice;

    expect(getInvoiceSubscriptionId(invoice)).toBe('sub_test123');
  });

  it('should extract subscription ID from parent.subscription_details.subscription object', () => {
    const invoice = {
      parent: { subscription_details: { subscription: { id: 'sub_object456' } } }
    } as unknown as Stripe.Invoice;

    expect(getInvoiceSubscriptionId(invoice)).toBe('sub_object456');
  });

  it('should return null when parent is undefined', () => {
    const invoice = {} as unknown as Stripe.Invoice;
    expect(getInvoiceSubscriptionId(invoice)).toBeNull();
  });

  it('should return null when parent is null', () => {
    const invoice = { parent: null } as unknown as Stripe.Invoice;
    expect(getInvoiceSubscriptionId(invoice)).toBeNull();
  });

  it('should return null when subscription_details is undefined', () => {
    const invoice = { parent: {} } as unknown as Stripe.Invoice;
    expect(getInvoiceSubscriptionId(invoice)).toBeNull();
  });

  it('should return null when subscription is undefined', () => {
    const invoice = { parent: { subscription_details: {} } } as unknown as Stripe.Invoice;
    expect(getInvoiceSubscriptionId(invoice)).toBeNull();
  });
});

describe('extractDiscountCodeType', () => {
  it('should extract discount code type from subscription', () => {
    const subscription = {
      discounts: [{ source: { coupon: { metadata: { code_type: 'early_bird' } } } }]
    } as unknown as Stripe.Subscription;

    expect(extractDiscountCodeType(subscription)).toBe('early_bird');
  });

  it('should return null when discounts is empty', () => {
    const subscription = { discounts: [] } as unknown as Stripe.Subscription;
    expect(extractDiscountCodeType(subscription)).toBeNull();
  });

  it('should return null when discounts is undefined', () => {
    const subscription = {} as unknown as Stripe.Subscription;
    expect(extractDiscountCodeType(subscription)).toBeNull();
  });

  it('should return null when discount is a string ID', () => {
    const subscription = { discounts: ['disc_123'] } as unknown as Stripe.Subscription;
    expect(extractDiscountCodeType(subscription)).toBeNull();
  });

  it('should return null when coupon is a string ID', () => {
    const subscription = {
      discounts: [{ source: { coupon: 'coupon_123' } }]
    } as unknown as Stripe.Subscription;

    expect(extractDiscountCodeType(subscription)).toBeNull();
  });

  it('should return null when metadata.code_type is undefined', () => {
    const subscription = {
      discounts: [{ source: { coupon: { metadata: {} } } }]
    } as unknown as Stripe.Subscription;

    expect(extractDiscountCodeType(subscription)).toBeNull();
  });

  it('should return null when coupon has no metadata', () => {
    const subscription = {
      discounts: [{ source: { coupon: {} } }]
    } as unknown as Stripe.Subscription;

    expect(extractDiscountCodeType(subscription)).toBeNull();
  });
});
