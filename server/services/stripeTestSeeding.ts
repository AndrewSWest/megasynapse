import Stripe from "stripe";
import { isStripeConfigured } from "./stripe";
import { logger } from "../utils/logger";
import { PLANS, type PlanTier, type BillingPeriod, getPlanPrice } from "@shared/subscriptionConfig";

const DEV_METADATA_KEY = "megasynapse_dev_user_id";

// Create a dedicated Stripe instance for dev seeding with a key that has full permissions
// Falls back to main Stripe key if seeding key not configured
const seedingApiKey = process.env.STRIPE_DEV_SEEDING_KEY || process.env.STRIPE_SECRET_KEY;
const seedingStripe: Stripe | null = seedingApiKey
  ? new Stripe(seedingApiKey)
  : null;

export function isSeedingKeyConfigured(): boolean {
  return !!process.env.STRIPE_DEV_SEEDING_KEY;
}

export interface StripeTestUserConfig {
  userId: string;
  email: string;
  planTier: PlanTier;
  billingPeriod: BillingPeriod;
  desiredStatus: "trialing" | "active" | "canceled" | "past_due";
  cancelAtPeriodEnd?: boolean;
}

export interface StripeTestResult {
  customerId: string;
  subscriptionId: string;
  status: string;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
}

async function findExistingCustomer(userId: string): Promise<Stripe.Customer | null> {
  if (!seedingStripe) return null;

  try {
    const customers = await seedingStripe.customers.search({
      query: `metadata['${DEV_METADATA_KEY}']:'${userId}'`,
      limit: 1,
    });

    if (customers.data.length > 0) {
      return customers.data[0];
    }
  } catch (error: any) {
    logger.warn(`[StripeTestSeeding] Error searching for customer: ${error.message}`);
  }

  return null;
}

async function createOrGetCustomer(userId: string, email: string): Promise<Stripe.Customer> {
  if (!seedingStripe) throw new Error("Stripe not configured");

  const existing = await findExistingCustomer(userId);
  if (existing) {
    // Verify customer still exists (search API has eventual consistency and may return deleted customers)
    try {
      const verified = await seedingStripe.customers.retrieve(existing.id);
      if (verified && !(verified as any).deleted) {
        logger.info(`[StripeTestSeeding] Found existing customer ${existing.id} for ${userId}`);
        return verified as Stripe.Customer;
      }
    } catch (e: any) {
      logger.info(`[StripeTestSeeding] Customer ${existing.id} no longer exists, creating new one`);
    }
  }

  const customer = await seedingStripe.customers.create({
    email,
    metadata: {
      [DEV_METADATA_KEY]: userId,
      environment: "development",
    },
  });

  logger.info(`[StripeTestSeeding] Created new customer ${customer.id} for ${userId}`);
  return customer;
}

async function cancelAllSubscriptions(customerId: string): Promise<void> {
  if (!seedingStripe) return;

  const subscriptions = await seedingStripe.subscriptions.list({
    customer: customerId,
    status: "all",
  });

  for (const sub of subscriptions.data) {
    if (sub.status !== "canceled") {
      try {
        await seedingStripe.subscriptions.cancel(sub.id);
        logger.info(`[StripeTestSeeding] Canceled subscription ${sub.id}`);
      } catch (error: any) {
        logger.warn(`[StripeTestSeeding] Failed to cancel subscription ${sub.id}: ${error.message}`);
      }
    }
  }
}

async function detachAllPaymentMethods(customerId: string): Promise<void> {
  if (!seedingStripe) return;

  try {
    const paymentMethods = await seedingStripe.paymentMethods.list({
      customer: customerId,
      type: "card",
    });

    for (const pm of paymentMethods.data) {
      try {
        await seedingStripe.paymentMethods.detach(pm.id);
      } catch (e) {
        // Ignore errors on individual detach
      }
    }

    if (paymentMethods.data.length > 0) {
      logger.info(`[StripeTestSeeding] Detached ${paymentMethods.data.length} old payment methods from ${customerId}`);
    }
  } catch (error: any) {
    logger.warn(`[StripeTestSeeding] Could not list/detach payment methods: ${error.message}`);
  }
}

async function createAndAttachPaymentMethod(
  customerId: string, 
  tokenType: "success" | "chargeCustomerFail" = "success"
): Promise<string | null> {
  if (!seedingStripe) throw new Error("Stripe not configured");

  try {
    // Clean up old payment methods first to prevent accumulation
    await detachAllPaymentMethods(customerId);

    // tok_visa: always succeeds
    // tok_chargeCustomerFail: attaches successfully but charges fail (for testing past_due)
    const testToken = tokenType === "chargeCustomerFail" ? "tok_chargeCustomerFail" : "tok_visa";

    const paymentMethod = await seedingStripe.paymentMethods.create({
      type: "card",
      card: {
        token: testToken,
      },
    });

    await seedingStripe.paymentMethods.attach(paymentMethod.id, {
      customer: customerId,
    });

    await seedingStripe.customers.update(customerId, {
      invoice_settings: {
        default_payment_method: paymentMethod.id,
      },
    });

    return paymentMethod.id;
  } catch (error: any) {
    if (error.message?.includes("does not have the required permissions")) {
      logger.warn(`[StripeTestSeeding] Restricted API key - cannot create payment methods. Using trial-only subscriptions.`);
      return null;
    }
    throw error;
  }
}

const priceCache: Map<string, string> = new Map();

async function getOrCreatePrice(
  planTier: PlanTier,
  billingPeriod: BillingPeriod
): Promise<string> {
  if (!seedingStripe) throw new Error("Stripe not configured");

  const cacheKey = `${planTier}_${billingPeriod}`;
  const cachedPrice = priceCache.get(cacheKey);
  if (cachedPrice) {
    return cachedPrice;
  }

  const plan = PLANS[planTier];
  const priceInCents = Math.round(getPlanPrice(planTier, billingPeriod) * 100);
  const interval = billingPeriod === "annual" ? "year" : "month";
  const lookupKey = `dev_${planTier}_${billingPeriod}`;

  try {
    const existingPrices = await seedingStripe.prices.list({
      lookup_keys: [lookupKey],
      limit: 1,
    });

    if (existingPrices.data.length > 0) {
      const priceId = existingPrices.data[0].id;
      priceCache.set(cacheKey, priceId);
      logger.info(`[StripeTestSeeding] Found existing price ${priceId} for ${planTier} ${billingPeriod}`);
      return priceId;
    }
  } catch (error: any) {
    logger.warn(`[StripeTestSeeding] Could not lookup prices: ${error.message}`);
  }

  try {
    const product = await seedingStripe.products.create({
      name: `${plan.name} (Dev)`,
      metadata: {
        planTier,
        billingPeriod,
        environment: "development",
      },
    });

    const price = await seedingStripe.prices.create({
      product: product.id,
      unit_amount: priceInCents,
      currency: "usd",
      recurring: {
        interval,
      },
      lookup_key: lookupKey,
      metadata: {
        planTier,
        billingPeriod,
        environment: "development",
      },
    });

    priceCache.set(cacheKey, price.id);
    logger.info(`[StripeTestSeeding] Created price ${price.id} for ${planTier} ${billingPeriod}`);
    return price.id;
  } catch (error: any) {
    if (error.message?.includes("does not have the required permissions")) {
      throw new Error(`Stripe API key missing product/price write permissions. Cannot create test subscriptions.`);
    }
    throw error;
  }
}

async function createActiveSubscription(
  customerId: string,
  config: StripeTestUserConfig
): Promise<Stripe.Subscription> {
  if (!seedingStripe) throw new Error("Stripe not configured");

  const paymentMethodId = await createAndAttachPaymentMethod(customerId, "success");
  
  if (!paymentMethodId) {
    throw new Error("Cannot create active subscription without payment method - API key lacks permissions");
  }

  const priceId = await getOrCreatePrice(config.planTier, config.billingPeriod);

  const subscription = await seedingStripe.subscriptions.create({
    customer: customerId,
    items: [{ price: priceId }],
    metadata: {
      [DEV_METADATA_KEY]: config.userId,
      planTier: config.planTier,
      billingPeriod: config.billingPeriod,
      environment: "development",
    },
    default_payment_method: paymentMethodId,
  });

  logger.info(`[StripeTestSeeding] Created active subscription ${subscription.id}`);
  return subscription;
}

async function createTrialingSubscription(
  customerId: string,
  config: StripeTestUserConfig
): Promise<Stripe.Subscription> {
  if (!seedingStripe) throw new Error("Stripe not configured");

  const paymentMethodId = await createAndAttachPaymentMethod(customerId, "success");
  
  if (!paymentMethodId) {
    throw new Error("Cannot create trialing subscription without payment method - API key lacks permissions");
  }

  const priceId = await getOrCreatePrice(config.planTier, config.billingPeriod);
  
  // For testing purposes, create a trial that ends in 3 days (to trigger "trial ending soon" warning)
  // This simulates a 7-day trial that started 4 days ago
  const trialDays = 3;
  const trialEnd = Math.floor(Date.now() / 1000) + (trialDays * 24 * 60 * 60);

  const subscription = await seedingStripe.subscriptions.create({
    customer: customerId,
    items: [{ price: priceId }],
    trial_end: trialEnd,
    metadata: {
      [DEV_METADATA_KEY]: config.userId,
      planTier: config.planTier,
      billingPeriod: config.billingPeriod,
      environment: "development",
    },
    cancel_at_period_end: config.cancelAtPeriodEnd ?? false,
    default_payment_method: paymentMethodId,
  });

  logger.info(`[StripeTestSeeding] Created trialing subscription ${subscription.id} ending in ${trialDays} days (simulates 7-day trial, 4 days in), cancelAtPeriodEnd: ${config.cancelAtPeriodEnd ?? false}`);
  return subscription;
}

async function createCanceledSubscription(
  customerId: string,
  config: StripeTestUserConfig
): Promise<Stripe.Subscription> {
  if (!seedingStripe) throw new Error("Stripe not configured");

  const paymentMethodId = await createAndAttachPaymentMethod(customerId, "success");
  
  if (!paymentMethodId) {
    throw new Error("Cannot create canceled subscription without payment method - API key lacks permissions");
  }

  const priceId = await getOrCreatePrice(config.planTier, config.billingPeriod);

  const subscription = await seedingStripe.subscriptions.create({
    customer: customerId,
    items: [{ price: priceId }],
    metadata: {
      [DEV_METADATA_KEY]: config.userId,
      planTier: config.planTier,
      billingPeriod: config.billingPeriod,
      environment: "development",
    },
    default_payment_method: paymentMethodId,
  });

  const canceled = await seedingStripe.subscriptions.cancel(subscription.id);
  logger.info(`[StripeTestSeeding] Created and canceled subscription ${canceled.id}`);
  return canceled;
}

async function findExistingTestClock(userId: string): Promise<Stripe.TestHelpers.TestClock | null> {
  if (!seedingStripe) return null;
  
  try {
    const testClocks = await seedingStripe.testHelpers.testClocks.list({ limit: 100 });
    for (const clock of testClocks.data) {
      // Check if clock matches our user and is still usable (not in "deleted" state)
      if (clock.name === `past_due_${userId}` && (clock.status as string) !== 'deleted') {
        return clock;
      }
    }
  } catch (error: any) {
    logger.warn(`[StripeTestSeeding] Error listing test clocks: ${error.message}`);
  }
  return null;
}

async function createPastDueWithTestClock(
  config: StripeTestUserConfig
): Promise<StripeTestResult> {
  if (!seedingStripe) throw new Error("Stripe not configured");

  logger.info(`[StripeTestSeeding] Creating past_due subscription with Test Clock for ${config.userId}`);

  // Check for existing test clock for this user
  const existingClock = await findExistingTestClock(config.userId);
  if (existingClock) {
    logger.info(`[StripeTestSeeding] Found existing test clock ${existingClock.id} for ${config.userId}`);
    
    // Find customer attached to this clock
    const customers = await seedingStripe.customers.search({
      query: `metadata['${DEV_METADATA_KEY}']:'${config.userId}'`,
      limit: 1,
    });
    
    if (customers.data.length > 0) {
      const customer = customers.data[0];
      
      // Check for existing subscription
      const subscriptions = await seedingStripe.subscriptions.list({
        customer: customer.id,
        status: 'all',
        limit: 10,
      });
      
      // Find a past_due subscription
      const pastDueSub = subscriptions.data.find(s => s.status === 'past_due');
      if (pastDueSub) {
        logger.info(`[StripeTestSeeding] Found existing past_due subscription ${pastDueSub.id}`);
        const periodEnd = (pastDueSub as any).current_period_end;
        return {
          customerId: customer.id,
          subscriptionId: pastDueSub.id,
          status: 'past_due',
          currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          cancelAtPeriodEnd: pastDueSub.cancel_at_period_end,
        };
      }
      
      // Cancel any non-past_due subscriptions
      for (const sub of subscriptions.data) {
        if (sub.status !== 'canceled') {
          try {
            await seedingStripe.subscriptions.cancel(sub.id);
            logger.info(`[StripeTestSeeding] Canceled old subscription ${sub.id}`);
          } catch (e) {}
        }
      }
    }
    
    // Delete the old test clock to start fresh
    try {
      await seedingStripe.testHelpers.testClocks.del(existingClock.id);
      logger.info(`[StripeTestSeeding] Deleted old test clock ${existingClock.id}`);
    } catch (e: any) {
      logger.warn(`[StripeTestSeeding] Could not delete test clock: ${e.message}`);
    }
  }

  // Step 1: Create a test clock
  const testClock = await seedingStripe.testHelpers.testClocks.create({
    frozen_time: Math.floor(Date.now() / 1000),
    name: `past_due_${config.userId}`,
  });
  logger.info(`[StripeTestSeeding] Created test clock ${testClock.id}`);

  // Step 2: Create a customer attached to the test clock
  const customer = await seedingStripe.customers.create({
    email: config.email,
    test_clock: testClock.id,
    metadata: {
      [DEV_METADATA_KEY]: config.userId,
      environment: "development",
    },
  });
  logger.info(`[StripeTestSeeding] Created customer ${customer.id} attached to test clock`);

  // Step 3: Attach a payment method that succeeds initially but fails on charges
  // tok_chargeCustomerFail attaches successfully but any charge attempts fail
  const paymentMethod = await seedingStripe.paymentMethods.create({
    type: "card",
    card: { token: "tok_chargeCustomerFail" },
  });
  
  await seedingStripe.paymentMethods.attach(paymentMethod.id, {
    customer: customer.id,
  });
  
  await seedingStripe.customers.update(customer.id, {
    invoice_settings: {
      default_payment_method: paymentMethod.id,
    },
  });
  logger.info(`[StripeTestSeeding] Attached failing payment method to customer`);

  // Step 4: Create subscription with a short trial (1 day)
  const priceId = await getOrCreatePrice(config.planTier, config.billingPeriod);
  
  const subscription = await seedingStripe.subscriptions.create({
    customer: customer.id,
    items: [{ price: priceId }],
    trial_period_days: 1, // Short trial so we can advance past it
    metadata: {
      [DEV_METADATA_KEY]: config.userId,
      planTier: config.planTier,
      billingPeriod: config.billingPeriod,
      environment: "development",
    },
    default_payment_method: paymentMethod.id,
  });
  logger.info(`[StripeTestSeeding] Created subscription ${subscription.id} with 1-day trial`);

  // Step 5: Advance the test clock past the trial period (2 days ahead)
  // This will trigger the charge attempt which will fail
  const advanceTime = Math.floor(Date.now() / 1000) + (2 * 24 * 60 * 60); // 2 days ahead
  await seedingStripe.testHelpers.testClocks.advance(testClock.id, {
    frozen_time: advanceTime,
  });
  logger.info(`[StripeTestSeeding] Advanced test clock 2 days to trigger payment failure`);

  // Wait a moment for Stripe to process the clock advancement
  await new Promise(resolve => setTimeout(resolve, 2000));

  // Step 6: Retrieve the subscription to check its status
  const updatedSubscription = await seedingStripe.subscriptions.retrieve(subscription.id);
  logger.info(`[StripeTestSeeding] Subscription status after clock advance: ${updatedSubscription.status}`);

  const periodEnd = (updatedSubscription as any).current_period_end;
  return {
    customerId: customer.id,
    subscriptionId: updatedSubscription.id,
    status: updatedSubscription.status,
    currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    cancelAtPeriodEnd: updatedSubscription.cancel_at_period_end,
  };
}

export async function createStripeTestSubscription(
  config: StripeTestUserConfig
): Promise<StripeTestResult> {
  if (!seedingStripe || !isStripeConfigured()) {
    throw new Error("Stripe is not configured");
  }

  logger.info(`[StripeTestSeeding] Setting up Stripe for ${config.userId} (${config.desiredStatus})`);

  // past_due uses Test Clocks with its own customer creation (attached to clock)
  if (config.desiredStatus === "past_due") {
    return await createPastDueWithTestClock(config);
  }

  // All other statuses use the standard customer/subscription flow
  const customer = await createOrGetCustomer(config.userId, config.email);

  await cancelAllSubscriptions(customer.id);

  let subscription: Stripe.Subscription;

  switch (config.desiredStatus) {
    case "trialing":
      subscription = await createTrialingSubscription(customer.id, config);
      break;
    case "active":
      subscription = await createActiveSubscription(customer.id, config);
      break;
    case "canceled":
      subscription = await createCanceledSubscription(customer.id, config);
      break;
    default:
      throw new Error(`Unknown desired status: ${config.desiredStatus}`);
  }

  // For trialing subscriptions, use trial_end as the relevant date (when trial expires)
  // For other subscriptions, use current_period_end (when billing period ends)
  let currentPeriodEnd: Date;
  if (subscription.status === "trialing" && (subscription as any).trial_end) {
    currentPeriodEnd = new Date((subscription as any).trial_end * 1000);
  } else {
    const periodEnd = (subscription as any).current_period_end;
    currentPeriodEnd = periodEnd ? new Date(periodEnd * 1000) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  }

  return {
    customerId: customer.id,
    subscriptionId: subscription.id,
    status: subscription.status,
    currentPeriodEnd,
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
  };
}

export async function cleanupDevCustomer(userId: string): Promise<void> {
  if (!seedingStripe || !isStripeConfigured()) {
    return;
  }

  const customer = await findExistingCustomer(userId);
  if (!customer) {
    logger.info(`[StripeTestSeeding] No existing customer found for ${userId}`);
    return;
  }

  await cancelAllSubscriptions(customer.id);

  try {
    await seedingStripe.customers.del(customer.id);
    logger.info(`[StripeTestSeeding] Deleted customer ${customer.id} for ${userId}`);
  } catch (error: any) {
    logger.warn(`[StripeTestSeeding] Failed to delete customer ${customer.id}: ${error.message}`);
  }
}
