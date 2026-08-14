import Stripe from "stripe";
import { logger } from "../utils/logger";
import { getEnvForEnvironment } from "../utils/environment";
import { PLANS, type PlanTier, type BillingPeriod, getPlanPrice } from "@shared/subscriptionConfig";
import { Result, ok, err, createAppError, AppError, wrapStripeError } from "../utils/errors";

const stripeSecretKey = getEnvForEnvironment("STRIPE_PROD_SECRET_KEY", "STRIPE_SECRET_KEY");

if (!stripeSecretKey) {
  logger.warn("[Stripe] Secret key not configured - set either STRIPE_PROD_SECRET_KEY (production) or STRIPE_SECRET_KEY (development) to enable payment features");
}

export const stripe = stripeSecretKey
  ? new Stripe(stripeSecretKey)
  : null;

export function isStripeConfigured(): boolean {
  return stripe !== null;
}

export function getStripePublishableKey(): string | null {
  return getEnvForEnvironment("STRIPE_PROD_PUBLISHABLE_KEY", "STRIPE_PUBLISHABLE_KEY") || null;
}

export interface CreateCheckoutSessionParams {
  userId: string;
  email: string;
  planTier: PlanTier;
  billingPeriod: BillingPeriod;
  successUrl: string;
  cancelUrl: string;
  customerId?: string;
  skipTrial?: boolean;
}

export async function createCheckoutSession(
  params: CreateCheckoutSessionParams
): Promise<Result<Stripe.Checkout.Session>> {
  if (!stripe) {
    return err(createAppError("STRIPE_NOT_CONFIGURED", "Stripe is not configured"));
  }

  const { userId, email, planTier, billingPeriod, successUrl, cancelUrl, customerId, skipTrial = false } = params;
  const plan = PLANS[planTier];

  if (!plan.isAvailable) {
    return err(createAppError("PLAN_NOT_AVAILABLE", `Plan ${planTier} is not available`, {
      context: { planTier },
    }));
  }

  const priceInCents = Math.round(getPlanPrice(planTier, billingPeriod) * 100);
  const interval = billingPeriod === "annual" ? "year" : "month";

  const sessionConfig: Stripe.Checkout.SessionCreateParams = {
    mode: "subscription",
    payment_method_types: ["card"],
    customer_email: customerId ? undefined : email,
    customer: customerId || undefined,
    client_reference_id: userId, // Used by webhook to identify user
    success_url: `${successUrl}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: cancelUrl,
    allow_promotion_codes: true,
    metadata: {
      userId,
      planTier,
      billingPeriod,
    },
    line_items: [
      {
        price_data: {
          currency: "usd",
          unit_amount: priceInCents,
          recurring: {
            interval,
          },
          product_data: {
            name: plan.name,
            description: plan.tagline,
          },
        },
        quantity: 1,
      },
    ],
  };

  // Only include trial if plan has trial days AND user hasn't used trial before
  const shouldIncludeTrial = plan.trialDays > 0 && !skipTrial;

  sessionConfig.subscription_data = {
    metadata: { userId, planTier, billingPeriod },
    ...(shouldIncludeTrial && { trial_period_days: plan.trialDays }),
  };

  if (shouldIncludeTrial) {
    logger.info(`[Stripe] Including ${plan.trialDays}-day trial for user ${userId}`);
  } else if (plan.trialDays > 0 && skipTrial) {
    logger.info(`[Stripe] Skipping trial for user ${userId} - already used trial`);
  }

  try {
    const session = await stripe.checkout.sessions.create(sessionConfig);
    logger.info(`[Stripe] Created checkout session ${session.id} for user ${userId}, plan: ${planTier}`);
    return ok(session);
  } catch (error) {
    return err(wrapStripeError(error, { operation: "createCheckoutSession", userId, planTier }));
  }
}

export async function createBillingPortalSession(
  customerId: string,
  returnUrl: string
): Promise<Result<Stripe.BillingPortal.Session>> {
  if (!stripe) {
    return err(createAppError("STRIPE_NOT_CONFIGURED", "Stripe is not configured"));
  }

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl,
    });
    logger.info(`[Stripe] Created billing portal session for customer ${customerId}`);
    return ok(session);
  } catch (error) {
    return err(wrapStripeError(error, { operation: "createBillingPortalSession", customerId }));
  }
}

export async function getSubscription(
  subscriptionId: string
): Promise<Result<Stripe.Subscription | null>> {
  if (!stripe) {
    return err(createAppError("STRIPE_NOT_CONFIGURED", "Stripe is not configured"));
  }

  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    return ok(subscription);
  } catch (error: any) {
    if (error.code === "resource_missing") {
      return ok(null);
    }
    return err(wrapStripeError(error, { operation: "getSubscription", subscriptionId }));
  }
}

export async function cancelSubscription(
  subscriptionId: string,
  immediately = false
): Promise<Result<Stripe.Subscription>> {
  if (!stripe) {
    return err(createAppError("STRIPE_NOT_CONFIGURED", "Stripe is not configured"));
  }

  try {
    if (immediately) {
      const sub = await stripe.subscriptions.cancel(subscriptionId);
      return ok(sub);
    }
    const sub = await stripe.subscriptions.update(subscriptionId, {
      cancel_at_period_end: true,
    });
    return ok(sub);
  } catch (error) {
    return err(wrapStripeError(error, { operation: "cancelSubscription", subscriptionId, immediately }));
  }
}

export function constructWebhookEvent(
  payload: string | Buffer,
  signature: string
): Result<Stripe.Event> {
  if (!stripe) {
    return err(createAppError("STRIPE_NOT_CONFIGURED", "Stripe is not configured"));
  }

  const webhookSecret = getEnvForEnvironment("STRIPE_PROD_WEBHOOK_SECRET", "STRIPE_WEBHOOK_SECRET");

  if (!webhookSecret) {
    return err(createAppError(
      "WEBHOOK_SECRET_NOT_CONFIGURED",
      "Stripe webhook secret is not configured - set either STRIPE_PROD_WEBHOOK_SECRET (production) or STRIPE_WEBHOOK_SECRET (development)"
    ));
  }

  try {
    const event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
    return ok(event);
  } catch (error) {
    return err(createAppError("INVALID_SIGNATURE", "Webhook signature verification failed", {
      context: { error: String(error) },
    }));
  }
}

export async function getCustomer(
  customerId: string
): Promise<Result<Stripe.Customer | Stripe.DeletedCustomer | null>> {
  if (!stripe) {
    return err(createAppError("STRIPE_NOT_CONFIGURED", "Stripe is not configured"));
  }

  try {
    const customer = await stripe.customers.retrieve(customerId);
    return ok(customer);
  } catch (error: any) {
    if (error.code === "resource_missing") {
      return ok(null);
    }
    return err(wrapStripeError(error, { operation: "getCustomer", customerId }));
  }
}

export function extractDiscountCodeType(subscription: Stripe.Subscription): string | null {
  const discounts = subscription.discounts;
  if (!discounts || discounts.length === 0) {
    return null;
  }
  const firstDiscount = discounts[0];
  if (typeof firstDiscount === 'string') {
    return null;
  }
  const coupon = firstDiscount?.source?.coupon;
  if (!coupon || typeof coupon === 'string') {
    return null;
  }
  return coupon.metadata?.code_type ?? null;
}
