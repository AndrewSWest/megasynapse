import { Router, Request, Response } from "express";
import { storage } from "../storage";
import { logger } from "../utils/logger";
import { getBaseUrlFromRequest } from "../utils/environment";
import {
  isStripeConfigured,
  getStripePublishableKey,
  createCheckoutSession,
  createBillingPortalSession,
  constructWebhookEvent,
  extractDiscountCodeType,
  cancelSubscription,
  getSubscription as getStripeSubscription,
  getCustomer as getStripeCustomer,
} from "../services/stripe";
import {
  PLANS,
  isValidPlanTier,
  isValidBillingPeriod,
  type PlanTier,
  type BillingPeriod,
} from "@shared/subscriptionConfig";
import { isComplimentaryEmail } from "@shared/authUtils";
import { ensureUsagePeriod, getSubscriptionWithComplimentary } from "../services/tokenUsage";
import { createAppError, logAppError, AppError } from "../utils/errors";
import { sendAppError } from "../middleware/errorHandler";
import { getCorrelationId } from "../middleware/correlationId";
import type { Subscription } from "@shared/schema";
import type Stripe from "stripe";

export function getSubscriptionPeriodEnd(subscription: Stripe.Subscription): Date {
  // Use subscription-level current_period_end (standard Stripe API location)
  // TypeScript types may not expose this directly, but it's always present in API responses
  const periodEnd = (subscription as any).current_period_end as number | undefined;
  if (periodEnd) {
    return new Date(periodEnd * 1000);
  }
  // Fallback to 30 days from now if not available
  return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
}

export function getInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const parent = invoice.parent as { subscription_details?: { subscription?: string | Stripe.Subscription } } | undefined;
  if (parent?.subscription_details?.subscription) {
    const sub = parent.subscription_details.subscription;
    return typeof sub === 'string' ? sub : sub.id;
  }
  return null;
}

async function resetUsagePeriod(userId: string, subscription: Subscription) {
  const activePeriod = await storage.getActiveUsagePeriod(userId);
  if (activePeriod) {
    await storage.closeUsagePeriod(activePeriod.id);
    logger.info(`[UsageReset] Closed period ${activePeriod.id} for user ${userId}`);
  }
  await ensureUsagePeriod(userId, subscription, storage);
  logger.info(`[UsageReset] Created new period for user ${userId}`);
}

export default function createSubscriptionRoutes(isAuthenticated: any) {
  const router = Router();

  router.get("/subscription/config", async (req: Request, res: Response) => {
    const correlationId = getCorrelationId(req);
    try {
      const premiumCount = await storage.countActivePremiumSubscriptions();
      const premiumAvailable = premiumCount < (PLANS.premium.maxSlots || 4);

      res.json({
        plans: PLANS,
        premiumSlotsRemaining: Math.max(0, (PLANS.premium.maxSlots || 4) - premiumCount),
        premiumAvailable,
        stripeConfigured: isStripeConfigured(),
        publishableKey: getStripePublishableKey(),
      });
    } catch (error: any) {
      const appError = createAppError("INTERNAL_ERROR", error.message || "Failed to fetch subscription config");
      logAppError(appError, correlationId);
      sendAppError(res, appError, correlationId);
    }
  });

  router.get("/subscription", isAuthenticated, async (req: any, res: Response) => {
    const correlationId = getCorrelationId(req);
    try {
      const userId = req.user.claims.sub;

      const subscription = await getSubscriptionWithComplimentary(userId, storage);

      if (!subscription) {
        return res.json({ subscription: null });
      }

      const now = new Date();
      const periodEnd = subscription.currentPeriodEnd;
      const isExpired = periodEnd && periodEnd < now &&
        (subscription.status === "canceled" || subscription.status === "past_due");

      if (subscription.complimentary) {
        const user = await storage.getUser(userId);
        logger.info(`[Subscription] Complimentary access for ${user?.email || userId}`);
      }

      res.json({
        subscription: {
          ...subscription,
          isExpired,
          plan: PLANS[subscription.planTier as PlanTier],
        },
      });
    } catch (error: any) {
      const appError = createAppError("INTERNAL_ERROR", error.message || "Failed to fetch subscription", {
        context: { userId: req.user?.claims?.sub },
      });
      logAppError(appError, correlationId);
      sendAppError(res, appError, correlationId);
    }
  });

  router.post("/subscription/checkout", isAuthenticated, async (req: any, res: Response) => {
    const correlationId = getCorrelationId(req);
    try {
      if (!isStripeConfigured()) {
        const error = createAppError("STRIPE_NOT_CONFIGURED", "Payment system is not configured");
        return sendAppError(res, error, correlationId);
      }

      const userId = req.user.claims.sub;
      const user = await storage.getUser(userId);

      if (!user) {
        const error = createAppError("VALIDATION_ERROR", "User not found", { statusCode: 404 });
        return sendAppError(res, error, correlationId);
      }

      if (isComplimentaryEmail(user.email)) {
        const error = createAppError("COMPLIMENTARY_ACCESS", "You already have complimentary access to MegaSynapse");
        return sendAppError(res, error, correlationId);
      }

      const { planTier, billingPeriod } = req.body as {
        planTier: string;
        billingPeriod: string;
      };

      if (!planTier || !isValidPlanTier(planTier)) {
        const error = createAppError("VALIDATION_ERROR", "Invalid plan tier", {
          context: { planTier },
        });
        return sendAppError(res, error, correlationId);
      }

      if (!billingPeriod || !isValidBillingPeriod(billingPeriod)) {
        const error = createAppError("VALIDATION_ERROR", "Invalid billing period", {
          context: { billingPeriod },
        });
        return sendAppError(res, error, correlationId);
      }

      const plan = PLANS[planTier];

      if (!plan.isAvailable) {
        const error = createAppError("PLAN_NOT_AVAILABLE", `${plan.name} plan is not available yet`, {
          context: { planTier },
        });
        return sendAppError(res, error, correlationId);
      }

      if (planTier === "premium") {
        const premiumCount = await storage.countActivePremiumSubscriptions();
        if (premiumCount >= (plan.maxSlots || 4)) {
          const error = createAppError("PLAN_SOLD_OUT", "Build plan is sold out", {
            context: { planTier, premiumCount, maxSlots: plan.maxSlots },
          });
          return sendAppError(res, error, correlationId);
        }
      }

      const existingSubscription = await storage.getSubscription(userId);
      const stripeCustomerId = existingSubscription?.stripeCustomerId;
      const hasUsedTrial = existingSubscription?.hasUsedTrial ?? false;
      const baseUrl = getBaseUrlFromRequest(req);

      const result = await createCheckoutSession({
        userId,
        email: user.email || "",
        planTier: planTier as PlanTier,
        billingPeriod: billingPeriod as BillingPeriod,
        successUrl: `${baseUrl}/?checkout=success`,
        cancelUrl: `${baseUrl}/?checkout=canceled`,
        customerId: stripeCustomerId || undefined,
        skipTrial: hasUsedTrial,
      });

      if (!result.ok) {
        logAppError(result.error, correlationId, { userId, planTier });
        return sendAppError(res, result.error, correlationId);
      }

      res.json({ url: result.value.url });
    } catch (error: any) {
      const appError = createAppError("INTERNAL_ERROR", error.message || "Failed to create checkout session", {
        context: { userId: req.user?.claims?.sub },
      });
      logAppError(appError, correlationId);
      sendAppError(res, appError, correlationId);
    }
  });

  router.post("/subscription/portal", isAuthenticated, async (req: any, res: Response) => {
    const correlationId = getCorrelationId(req);
    try {
      if (!isStripeConfigured()) {
        const error = createAppError("STRIPE_NOT_CONFIGURED", "Payment system is not configured");
        return sendAppError(res, error, correlationId);
      }

      const userId = req.user.claims.sub;
      const subscription = await storage.getSubscription(userId);

      if (!subscription?.stripeCustomerId) {
        const error = createAppError("SUBSCRIPTION_NOT_FOUND", "No subscription found");
        return sendAppError(res, error, correlationId);
      }

      const returnUrl = `${getBaseUrlFromRequest(req)}/account`;
      const result = await createBillingPortalSession(subscription.stripeCustomerId, returnUrl);

      if (!result.ok) {
        logAppError(result.error, correlationId, { userId });
        return sendAppError(res, result.error, correlationId);
      }

      res.json({ url: result.value.url });
    } catch (error: any) {
      const appError = createAppError("INTERNAL_ERROR", error.message || "Failed to create portal session", {
        context: { userId: req.user?.claims?.sub },
      });
      logAppError(appError, correlationId);
      sendAppError(res, appError, correlationId);
    }
  });

  router.post("/subscription/cancel", isAuthenticated, async (req: any, res: Response) => {
    const correlationId = getCorrelationId(req);
    try {
      if (!isStripeConfigured()) {
        const error = createAppError("STRIPE_NOT_CONFIGURED", "Payment system is not configured");
        return sendAppError(res, error, correlationId);
      }

      const userId = req.user.claims.sub;
      
      // Check if user has complimentary access (cannot cancel virtual subscription)
      const user = await storage.getUser(userId);
      if (user && isComplimentaryEmail(user.email)) {
        const error = createAppError("COMPLIMENTARY_ACCESS", "Complimentary access cannot be canceled. You have free access as a company employee.");
        return sendAppError(res, error, correlationId);
      }

      const subscription = await storage.getSubscription(userId);

      if (!subscription?.stripeSubscriptionId) {
        const error = createAppError("SUBSCRIPTION_NOT_FOUND", "No active subscription found. You may not have a paid subscription to cancel.");
        return sendAppError(res, error, correlationId);
      }

      const result = await cancelSubscription(subscription.stripeSubscriptionId);

      if (!result.ok) {
        logAppError(result.error, correlationId, { userId });
        return sendAppError(res, result.error, correlationId);
      }

      res.json({ success: true, message: "Subscription will be canceled at the end of the billing period" });
    } catch (error: any) {
      const appError = createAppError("INTERNAL_ERROR", error.message || "Failed to cancel subscription", {
        context: { userId: req.user?.claims?.sub },
      });
      logAppError(appError, correlationId);
      sendAppError(res, appError, correlationId);
    }
  });

  router.get("/subscription/usage", isAuthenticated, async (req: any, res: Response) => {
    const correlationId = getCorrelationId(req);
    try {
      const userId = req.user.claims.sub;

      const subscription = await getSubscriptionWithComplimentary(userId, storage);

      if (!subscription) {
        return res.json({
          usedCents: 0,
          limitCents: 0,
          baseLimitCents: 0,
          rolloverCents: 0,
          remainingCents: 0,
          percentUsed: 0,
          periodEnd: null,
          promptTokensUsed: 0,
          completionTokensUsed: 0,
          cachedTokensUsed: 0,
          noSubscription: true,
        });
      }

      const usagePeriod = await ensureUsagePeriod(userId, subscription, storage);

      const usedCents = usagePeriod.costCentsUsed || 0;
      const limitCents = usagePeriod.limitCentsUsd;
      const baseLimitCents = usagePeriod.baseLimitCentsUsd || limitCents;
      const rolloverCents = usagePeriod.rolloverCentsUsd || 0;
      const remainingCents = Math.max(0, limitCents - usedCents);
      const percentUsed = limitCents > 0 ? Math.min(100, (usedCents / limitCents) * 100) : 0;

      res.json({
        usedCents,
        limitCents,
        baseLimitCents,
        rolloverCents,
        remainingCents,
        percentUsed: Math.round(percentUsed * 100) / 100,
        periodEnd: usagePeriod.periodEnd,
        promptTokensUsed: usagePeriod.promptTokensUsed || 0,
        completionTokensUsed: usagePeriod.completionTokensUsed || 0,
        cachedTokensUsed: usagePeriod.cachedTokensUsed || 0,
      });
    } catch (error: any) {
      const appError = createAppError("INTERNAL_ERROR", error.message || "Failed to fetch usage data", {
        context: { userId: req.user?.claims?.sub },
      });
      logAppError(appError, correlationId);
      sendAppError(res, appError, correlationId);
    }
  });

  return router;
}

export function createWebhookRouter() {
  const router = Router();

  router.post("/", async (req: Request, res: Response) => {
    const correlationId = getCorrelationId(req);
    logger.info("[Stripe Webhook] Webhook endpoint hit", { correlationId });

    const sig = req.headers["stripe-signature"];
    if (!sig) {
      const error = createAppError("INVALID_SIGNATURE", "Missing stripe-signature header");
      logAppError(error, correlationId);
      return sendAppError(res, error, correlationId);
    }

    const eventResult = constructWebhookEvent(req.body, sig as string);
    if (!eventResult.ok) {
      logAppError(eventResult.error, correlationId);
      return sendAppError(res, eventResult.error, correlationId);
    }

    const event = eventResult.value;
    logger.info(`[Stripe Webhook] Received event: ${event.type}, id: ${event.id}`, { correlationId });

    let handled = false;

    try {
      // Idempotency check
      const alreadyProcessed = await storage.isStripeEventProcessed(event.id);
      if (alreadyProcessed) {
        logger.info(`[Stripe Webhook] Event ${event.id} already processed, skipping`);
        return res.json({ received: true, message: "Event already processed" });
      }

      switch (event.type) {
        case "checkout.session.completed": {
          const session = event.data.object as Stripe.Checkout.Session;
          await handleCheckoutCompleted(session);
          handled = true;
          break;
        }

        case "customer.subscription.created": {
          const subscription = event.data.object as Stripe.Subscription;
          await handleSubscriptionCreated(subscription);
          handled = true;
          break;
        }

        case "customer.subscription.updated": {
          const subscription = event.data.object as Stripe.Subscription;
          await handleSubscriptionUpdated(subscription);
          handled = true;
          break;
        }

        case "customer.subscription.deleted": {
          const subscription = event.data.object as Stripe.Subscription;
          await handleSubscriptionDeleted(subscription);
          handled = true;
          break;
        }

        case "invoice.payment_failed": {
          const invoice = event.data.object as Stripe.Invoice;
          await handlePaymentFailed(invoice);
          handled = true;
          break;
        }

        case "invoice.payment_succeeded": {
          const invoice = event.data.object as Stripe.Invoice;
          await handlePaymentSucceeded(invoice);
          handled = true;
          break;
        }

        default:
          logger.info(`[Stripe Webhook] Unhandled event type: ${event.type}`);
      }

      // Mark as processed
      await storage.markStripeEventProcessed(event.id, event.type);
      logger.info(`[Stripe Webhook] Event ${event.id} marked as processed`, { correlationId });

    } catch (error: any) {
      const appError = createAppError("INTERNAL_ERROR", error.message || "Webhook processing failed", {
        context: { eventType: event.type, eventId: event.id },
      });
      logAppError(appError, correlationId);
      return sendAppError(res, appError, correlationId);
    }

    logger.info(`[Stripe Webhook] Event ${event.id} processed successfully, handled: ${handled}`);
    res.json({ received: true });
  });

  return router;
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session) {
  // Prefer client_reference_id, fall back to metadata.userId
  const userId = session.client_reference_id || session.metadata?.userId;
  const customerId = session.customer as string;
  const subscriptionId = session.subscription as string;

  if (!customerId || !subscriptionId) {
    const errorMsg = `Missing critical data in checkout session: customerId=${!!customerId}, subscriptionId=${!!subscriptionId}`;
    logger.error(`[Stripe Webhook] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  if (!userId) {
    const errorMsg = `Missing userId in checkout session: customerId=${customerId}, subscriptionId=${subscriptionId}`;
    logger.error(`[Stripe Webhook] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  logger.info(`[Stripe Webhook] Processing checkout: user=${userId}, customer=${customerId}, subscription=${subscriptionId}`);

  // Fetch full subscription from Stripe using Result-returning helper
  const subscriptionResult = await getStripeSubscription(subscriptionId);
  if (!subscriptionResult.ok) {
    logger.error(`[Stripe Webhook] Failed to retrieve subscription ${subscriptionId}:`, subscriptionResult.error);
    throw new Error(`Failed to retrieve subscription: ${subscriptionResult.error.message}`);
  }
  
  const stripeSubscription = subscriptionResult.value;
  if (!stripeSubscription) {
    const errorMsg = `Subscription ${subscriptionId} not found in Stripe`;
    logger.error(`[Stripe Webhook] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  const planTier = extractPlanTierFromSubscription(stripeSubscription);
  const discountCodeType = extractDiscountCodeType(stripeSubscription);
  const periodEnd = getSubscriptionPeriodEnd(stripeSubscription);

  // Determine if this was a trial signup
  const isTrialing = stripeSubscription.status === "trialing";

  const newSubscription = await storage.upsertSubscription({
    userId,
    stripeCustomerId: customerId,
    stripeSubscriptionId: subscriptionId,
    planTier,
    billingPeriod: "monthly",
    status: stripeSubscription.status as any,
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end,
    hasUsedTrial: isTrialing ? true : undefined, // Mark trial as used if starting a trial
    discountCodeType,
  });

  // Create initial usage period for new subscription
  await ensureUsagePeriod(userId, newSubscription, storage);
  logger.info(`[UsageReset] Created initial usage period for user ${userId}`);

  logger.info(`[Stripe Webhook] Checkout completed: subscription ${subscriptionId} created for user ${userId}, trial: ${isTrialing}`);
}

async function handleSubscriptionCreated(subscription: Stripe.Subscription) {
  const subscriptionId = subscription.id;
  const customerId = typeof subscription.customer === 'string' 
    ? subscription.customer 
    : subscription.customer?.id;

  logger.info(`[Stripe Webhook] Processing subscription.created: ${subscriptionId}, customer=${customerId}`);

  // Check if subscription already exists (checkout handler already processed)
  const existingSubscription = await storage.getSubscriptionByStripeSubscriptionId(subscriptionId);
  if (existingSubscription) {
    logger.info(`[Stripe Webhook] Subscription ${subscriptionId} already exists for user ${existingSubscription.userId}, skipping`);
    return;
  }

  if (!customerId) {
    logger.error(`[Stripe Webhook] Missing customer ID in subscription ${subscriptionId}`);
    throw new Error(`Missing customer ID in subscription ${subscriptionId}`);
  }

  // Look up user by Stripe customer ID from existing subscription record
  const existingByCustomer = await storage.getSubscriptionByStripeCustomerId(customerId);
  if (existingByCustomer) {
    // Found a user with this customer ID - update their subscription
    const planTier = extractPlanTierFromSubscription(subscription);
    const discountCodeType = extractDiscountCodeType(subscription);
    const periodEnd = getSubscriptionPeriodEnd(subscription);
    const isTrialing = subscription.status === "trialing";

    const newSubscription = await storage.upsertSubscription({
      userId: existingByCustomer.userId,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      planTier,
      billingPeriod: "monthly",
      status: subscription.status as any,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      hasUsedTrial: isTrialing ? true : undefined,
      discountCodeType,
    });

    await ensureUsagePeriod(existingByCustomer.userId, newSubscription, storage);
    logger.info(`[Stripe Webhook] Subscription created via customer lookup: ${subscriptionId} for user ${existingByCustomer.userId}`);
    return;
  }

  // Check subscription metadata for userId
  const metadataUserId = subscription.metadata?.userId;
  if (metadataUserId) {
    const planTier = extractPlanTierFromSubscription(subscription);
    const discountCodeType = extractDiscountCodeType(subscription);
    const periodEnd = getSubscriptionPeriodEnd(subscription);
    const isTrialing = subscription.status === "trialing";

    const newSubscription = await storage.upsertSubscription({
      userId: metadataUserId,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      planTier,
      billingPeriod: "monthly",
      status: subscription.status as any,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      hasUsedTrial: isTrialing ? true : undefined,
      discountCodeType,
    });

    await ensureUsagePeriod(metadataUserId, newSubscription, storage);
    logger.info(`[Stripe Webhook] Subscription created via metadata: ${subscriptionId} for user ${metadataUserId}`);
    return;
  }

  // Last resort: look up the Stripe customer to get their email
  logger.info(`[Stripe Webhook] Looking up customer ${customerId} to find user by email`);
  const customerResult = await getStripeCustomer(customerId);
  if (customerResult.ok && customerResult.value && !('deleted' in customerResult.value)) {
    const customer = customerResult.value;
    const email = customer.email;
    if (email) {
      const user = await storage.getUserByEmail(email);
      if (user) {
        const planTier = extractPlanTierFromSubscription(subscription);
        const discountCodeType = extractDiscountCodeType(subscription);
        const periodEnd = getSubscriptionPeriodEnd(subscription);
        const isTrialing = subscription.status === "trialing";

        const newSubscription = await storage.upsertSubscription({
          userId: user.id,
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          planTier,
          billingPeriod: "monthly",
          status: subscription.status as any,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: subscription.cancel_at_period_end,
          hasUsedTrial: isTrialing ? true : undefined,
          discountCodeType,
        });

        await ensureUsagePeriod(user.id, newSubscription, storage);
        logger.info(`[Stripe Webhook] Subscription created via email lookup: ${subscriptionId} for user ${user.id} (${email})`);
        return;
      }
      logger.warn(`[Stripe Webhook] No user found for email ${email} - user may not exist in database or email may be different`);
    }
  }

  // Cannot determine user - throw error so Stripe retries
  const errorMsg = `Cannot find user for subscription ${subscriptionId}, customer ${customerId}. No matching user record found.`;
  logger.error(`[Stripe Webhook] ${errorMsg}`);
  throw new Error(errorMsg);
}

async function handleSubscriptionUpdated(subscription: Stripe.Subscription) {
  const subscriptionId = subscription.id;
  logger.info(`[Stripe Webhook] Processing subscription update: ${subscriptionId}`);

  const existingSubscription = await storage.getSubscriptionByStripeSubscriptionId(subscriptionId);
  
  if (!existingSubscription) {
    const errorMsg = `No local subscription found for ${subscriptionId} during update`;
    logger.error(`[Stripe Webhook] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  const planTier = extractPlanTierFromSubscription(subscription);
  const periodEnd = getSubscriptionPeriodEnd(subscription);
  
  // Detect trial-to-active conversion
  const wasTrialing = existingSubscription.status === "trialing";
  const nowActive = subscription.status === "active";
  const trialConverted = wasTrialing && nowActive;

  const updatedSubscription = await storage.updateSubscription(existingSubscription.userId, {
    status: subscription.status as any,
    planTier,
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
  });

  // If trial converted to active, reset usage period with new tier limits
  if (trialConverted) {
    logger.info(`[Stripe Webhook] Trial converted to active for user ${existingSubscription.userId}`);
    await resetUsagePeriod(existingSubscription.userId, updatedSubscription);
  }

  logger.info(`[Stripe Webhook] Subscription updated: ${subscriptionId}, status: ${subscription.status}, cancelAtPeriodEnd: ${subscription.cancel_at_period_end}, user: ${existingSubscription.userId}`);
}

async function handleSubscriptionDeleted(subscription: Stripe.Subscription) {
  const subscriptionId = subscription.id;
  logger.info(`[Stripe Webhook] Processing subscription deletion: ${subscriptionId}`);

  const existingSubscription = await storage.getSubscriptionByStripeSubscriptionId(subscriptionId);
  
  if (!existingSubscription) {
    const errorMsg = `No local subscription found for ${subscriptionId} during deletion`;
    logger.error(`[Stripe Webhook] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  // Re-fetch the current subscription to guard against race conditions during test user reset
  // The subscription may have been replaced with a new one between lookup and update
  const currentSubscription = await storage.getSubscription(existingSubscription.userId);
  if (!currentSubscription || currentSubscription.stripeSubscriptionId !== subscriptionId) {
    logger.info(`[Stripe Webhook] Subscription ${subscriptionId} no longer matches current record for user ${existingSubscription.userId}, skipping cancellation`);
    return;
  }

  await storage.updateSubscription(existingSubscription.userId, {
    status: "canceled",
  });

  logger.info(`[Stripe Webhook] Subscription canceled: ${subscriptionId}, user: ${existingSubscription.userId}`);
}

async function handlePaymentFailed(invoice: Stripe.Invoice) {
  const subscriptionId = getInvoiceSubscriptionId(invoice);
  if (!subscriptionId) {
    const errorMsg = `No subscription ID in failed payment invoice ${invoice.id}`;
    logger.error(`[Stripe Webhook] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  logger.info(`[Stripe Webhook] Processing payment failure for subscription: ${subscriptionId}`);

  const existingSubscription = await storage.getSubscriptionByStripeSubscriptionId(subscriptionId);
  
  if (!existingSubscription) {
    const errorMsg = `No local subscription found for ${subscriptionId} during payment failure`;
    logger.error(`[Stripe Webhook] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  await storage.updateSubscription(existingSubscription.userId, {
    status: "past_due",
  });

  logger.info(`[Stripe Webhook] Payment failed, marked as past_due: subscription ${subscriptionId}, user: ${existingSubscription.userId}`);
}

async function handlePaymentSucceeded(invoice: Stripe.Invoice) {
  const subscriptionId = getInvoiceSubscriptionId(invoice);
  if (!subscriptionId) {
    const errorMsg = `No subscription ID in successful payment invoice ${invoice.id}`;
    logger.error(`[Stripe Webhook] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  logger.info(`[Stripe Webhook] Processing successful payment for subscription: ${subscriptionId}, billing_reason: ${invoice.billing_reason}`);

  const existingSubscription = await storage.getSubscriptionByStripeSubscriptionId(subscriptionId);
  
  if (!existingSubscription) {
    const errorMsg = `No local subscription found for ${subscriptionId} during payment success`;
    logger.error(`[Stripe Webhook] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  // Only update if currently past_due
  if (existingSubscription.status === "past_due") {
    await storage.updateSubscription(existingSubscription.userId, {
      status: "active",
    });
    logger.info(`[Stripe Webhook] Payment succeeded, restored to active: subscription ${subscriptionId}, user: ${existingSubscription.userId}`);
  }

  // Handle billing cycle renewal - reset usage period for new billing period
  if (invoice.billing_reason === "subscription_cycle") {
    logger.info(`[Stripe Webhook] Subscription renewal detected for user ${existingSubscription.userId}`);
    
    // Fetch updated subscription from Stripe to get new period end using Result-returning helper
    const subscriptionResult = await getStripeSubscription(subscriptionId);
    if (!subscriptionResult.ok) {
      logger.error(`[Stripe Webhook] Failed to retrieve subscription ${subscriptionId} for renewal:`, subscriptionResult.error);
      throw new Error(`Failed to retrieve subscription for renewal: ${subscriptionResult.error.message}`);
    }
    
    const stripeSubscription = subscriptionResult.value;
    if (!stripeSubscription) {
      const errorMsg = `Subscription ${subscriptionId} not found in Stripe during renewal`;
      logger.error(`[Stripe Webhook] ${errorMsg}`);
      throw new Error(errorMsg);
    }
    
    const newPeriodEnd = getSubscriptionPeriodEnd(stripeSubscription);
    
    // Update local subscription with new period end
    const updatedSubscription = await storage.updateSubscription(existingSubscription.userId, {
      currentPeriodEnd: newPeriodEnd,
    });
    
    // Reset usage period for the new billing cycle
    await resetUsagePeriod(existingSubscription.userId, updatedSubscription);
    logger.info(`[Stripe Webhook] Usage period reset for renewal: subscription ${subscriptionId}, user: ${existingSubscription.userId}, newPeriodEnd: ${newPeriodEnd.toISOString()}`);
  }
}

function extractPlanTierFromSubscription(subscription: Stripe.Subscription): PlanTier {
  const item = subscription.items?.data?.[0];
  const priceId = item?.price?.id;
  
  // Match against known price IDs or fall back to basic
  if (priceId) {
    const premiumPriceIds = [
      process.env.STRIPE_PREMIUM_MONTHLY_PRICE_ID,
      process.env.STRIPE_PREMIUM_ANNUAL_PRICE_ID,
    ].filter(Boolean);
    
    const elitePriceIds = [
      process.env.STRIPE_ELITE_MONTHLY_PRICE_ID,
      process.env.STRIPE_ELITE_ANNUAL_PRICE_ID,
    ].filter(Boolean);

    if (premiumPriceIds.includes(priceId)) {
      return "premium";
    }
    if (elitePriceIds.includes(priceId)) {
      return "elite";
    }
  }

  return "basic";
}
