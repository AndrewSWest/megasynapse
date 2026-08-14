import { logger } from "./utils/logger";
import { storage } from "./storage";
import { stripe, isStripeConfigured } from "./services/stripe";
import { createStripeTestSubscription, cleanupDevCustomer, isSeedingKeyConfigured, type StripeTestUserConfig } from "./services/stripeTestSeeding";
import { isDevEnvironment } from "./utils/environment";
import type { PlanTier } from "@shared/subscriptionConfig";
import { TIER_LIMITS_CENTS } from "./services/tokenPricing";

// Re-export for backwards compatibility - isDevEnvironment is now centralized in utils/environment
export { isDevEnvironment };

export interface TestUserDefinition {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  profileImageUrl: null;
  description: string;
  subscription: {
    planTier: PlanTier;
    billingPeriod: "monthly" | "annual";
    status: "trialing" | "active" | "canceled" | "past_due" | "unpaid" | "incomplete";
    currentPeriodEnd: Date;
    cancelAtPeriodEnd?: boolean;
    hasUsedTrial?: boolean;
    stripeCustomerId: string;
    stripeSubscriptionId: string;
  } | null;
  tokenUsage?: {
    usedCents: number;
  };
}

const now = new Date();
const twoDaysFromNow = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

export const TEST_USERS: TestUserDefinition[] = [
  {
    id: "test-new-user",
    email: "new@test.local",
    firstName: "New",
    lastName: "User",
    profileImageUrl: null,
    description: "No subscription - sees checkout flow",
    subscription: null,
  },
  {
    id: "test-trialing",
    email: "trialing@test.local",
    firstName: "Trial",
    lastName: "User",
    profileImageUrl: null,
    description: "Active trial with auto-renewal ON - trial will convert to paid",
    subscription: {
      planTier: "basic",
      billingPeriod: "monthly",
      status: "trialing",
      currentPeriodEnd: twoDaysFromNow,
      cancelAtPeriodEnd: false, // Auto-renewal ON, trial will convert to paid
      hasUsedTrial: true,
      stripeCustomerId: "cus_test_trialing",
      stripeSubscriptionId: "sub_test_trialing",
    },
  },
  {
    id: "test-active-basic",
    email: "basic@test.local",
    firstName: "Basic",
    lastName: "User",
    profileImageUrl: null,
    description: "Active Launch (basic) subscription",
    subscription: {
      planTier: "basic",
      billingPeriod: "monthly",
      status: "active",
      currentPeriodEnd: thirtyDaysFromNow,
      stripeCustomerId: "cus_test_basic",
      stripeSubscriptionId: "sub_test_basic",
    },
  },
  {
    id: "test-active-premium",
    email: "premium@test.local",
    firstName: "Premium",
    lastName: "User",
    profileImageUrl: null,
    description: "Active Build (premium) subscription",
    subscription: {
      planTier: "premium",
      billingPeriod: "monthly",
      status: "active",
      currentPeriodEnd: thirtyDaysFromNow,
      stripeCustomerId: "cus_test_premium",
      stripeSubscriptionId: "sub_test_premium",
    },
  },
  {
    id: "test-expired",
    email: "expired@test.local",
    firstName: "Expired",
    lastName: "User",
    profileImageUrl: null,
    description: "Expired subscription - sees renewal flow",
    subscription: {
      planTier: "basic",
      billingPeriod: "monthly",
      status: "canceled",
      currentPeriodEnd: thirtyDaysAgo,
      stripeCustomerId: "cus_test_expired",
      stripeSubscriptionId: "sub_test_expired",
    },
  },
  {
    id: "test-past-due",
    email: "pastdue@test.local",
    firstName: "PastDue",
    lastName: "User",
    profileImageUrl: null,
    description: "Past due payment - sees payment recovery",
    subscription: {
      planTier: "basic",
      billingPeriod: "monthly",
      status: "past_due",
      currentPeriodEnd: thirtyDaysFromNow,
      stripeCustomerId: "cus_test_pastdue",
      stripeSubscriptionId: "sub_test_pastdue",
    },
  },
  {
    id: "test-at-limit",
    email: "atlimit@test.local",
    firstName: "AtLimit",
    lastName: "User",
    profileImageUrl: null,
    description: "At Token Limit - one message from hitting limit",
    subscription: {
      planTier: "basic",
      billingPeriod: "monthly",
      status: "active",
      currentPeriodEnd: thirtyDaysFromNow,
      stripeCustomerId: "cus_test_atlimit",
      stripeSubscriptionId: "sub_test_atlimit",
    },
    tokenUsage: {
      usedCents: 1999.9995, // Basic limit is 2000 cents ($20), only 0.0005 cents remaining - exactly 1 GPT-5 input token away from limit
    },
  },
];

export interface SeedResult {
  success: boolean;
  errors: string[];
}

export async function seedTestUsers(): Promise<SeedResult> {
  const result: SeedResult = { success: true, errors: [] };

  if (!isDevEnvironment()) {
    logger.info("[TestUsers] Skipping test user seeding - not in dev environment");
    return result;
  }

  const useRealStripe = isStripeConfigured();
  const hasDedicatedSeedingKey = isSeedingKeyConfigured();
  logger.info(`[TestUsers] Seeding test users... (real Stripe: ${useRealStripe}, dedicated seeding key: ${hasDedicatedSeedingKey})`);

  for (const testUser of TEST_USERS) {
    try {
      await storage.upsertUser({
        id: testUser.id,
        email: testUser.email,
        firstName: testUser.firstName,
        lastName: testUser.lastName,
        profileImageUrl: testUser.profileImageUrl,
      });

      if (testUser.subscription) {
        let stripeCustomerId = testUser.subscription.stripeCustomerId;
        let stripeSubscriptionId = testUser.subscription.stripeSubscriptionId;
        let currentPeriodEnd = testUser.subscription.currentPeriodEnd;
        let status = testUser.subscription.status;
        let cancelAtPeriodEnd = testUser.subscription.cancelAtPeriodEnd ?? false;

        if (useRealStripe) {
          // Attempt real Stripe seeding for all supported statuses
          // Note: past_due uses Test Clocks to advance time and trigger payment failure
          const validDesiredStatuses = ["trialing", "active", "canceled", "past_due"] as const;
          type ValidDesiredStatus = typeof validDesiredStatuses[number];
          const canCreateRealSubscription = validDesiredStatuses.includes(
            testUser.subscription.status as ValidDesiredStatus
          );

          if (canCreateRealSubscription) {
            try {
              const stripeConfig: StripeTestUserConfig = {
                userId: testUser.id,
                email: testUser.email,
                planTier: testUser.subscription.planTier,
                billingPeriod: testUser.subscription.billingPeriod,
                desiredStatus: testUser.subscription.status as ValidDesiredStatus,
                cancelAtPeriodEnd: testUser.subscription.cancelAtPeriodEnd,
              };

              const stripeResult = await createStripeTestSubscription(stripeConfig);
              stripeCustomerId = stripeResult.customerId;
              stripeSubscriptionId = stripeResult.subscriptionId;
              currentPeriodEnd = stripeResult.currentPeriodEnd;
              status = stripeResult.status as typeof status;
              cancelAtPeriodEnd = stripeResult.cancelAtPeriodEnd;

              logger.info(`[TestUsers] Created real Stripe subscription for ${testUser.id}: ${stripeSubscriptionId} (${stripeResult.status})`);
            } catch (stripeError: any) {
              // If dedicated seeding key is configured, fail hard - no fallback allowed
              if (hasDedicatedSeedingKey) {
                throw new Error(`Stripe seeding failed for ${testUser.id}: ${stripeError.message}`);
              }
              // Only fall back to fake IDs when using restricted main key (no dedicated seeding key)
              logger.warn(`[TestUsers] Failed to create real Stripe subscription for ${testUser.id}: ${stripeError.message}`);
              logger.info(`[TestUsers] Falling back to fake Stripe IDs for ${testUser.id}`);
            }
          }
        }

        await storage.upsertSubscription({
          userId: testUser.id,
          stripeCustomerId,
          stripeSubscriptionId,
          planTier: testUser.subscription.planTier,
          billingPeriod: testUser.subscription.billingPeriod,
          status,
          currentPeriodEnd,
          cancelAtPeriodEnd,
          hasUsedTrial: testUser.subscription.hasUsedTrial ?? (testUser.subscription.status === "trialing"),
        });

        if (testUser.tokenUsage) {
          const periodStart = new Date();
          const periodEnd = currentPeriodEnd;
          const tierKey = testUser.subscription.planTier as keyof typeof TIER_LIMITS_CENTS;
          const baseLimitCentsUsd = TIER_LIMITS_CENTS[tierKey] || TIER_LIMITS_CENTS.basic;
          
          const existingPeriod = await storage.getActiveUsagePeriod(testUser.id);
          if (existingPeriod) {
            await storage.closeUsagePeriod(existingPeriod.id);
          }
          
          await storage.createUsagePeriod({
            userId: testUser.id,
            periodStart,
            periodEnd,
            baseLimitCentsUsd,
            rolloverCentsUsd: 0,
            limitCentsUsd: baseLimitCentsUsd,
            promptTokensUsed: 0,
            completionTokensUsed: 0,
            cachedTokensUsed: 0,
            costCentsUsed: testUser.tokenUsage.usedCents,
            status: 'active',
          });
          logger.info(`[TestUsers] Seeded token usage for ${testUser.id}: ${testUser.tokenUsage.usedCents} cents used (limit: ${baseLimitCentsUsd} cents)`);
        }
      } else {
        if (useRealStripe) {
          try {
            await cleanupDevCustomer(testUser.id);
          } catch (cleanupError: any) {
            logger.warn(`[TestUsers] Failed to cleanup Stripe for ${testUser.id}: ${cleanupError.message}`);
          }
        }
        await storage.deleteSubscription(testUser.id);
      }

      logger.info(`[TestUsers] Seeded: ${testUser.id} (${testUser.description})`);
    } catch (error: any) {
      const errorMsg = `Failed to seed ${testUser.id}: ${error.message}`;
      logger.error(`[TestUsers] ${errorMsg}`);
      result.errors.push(errorMsg);
      result.success = false;
    }
  }

  logger.info("[TestUsers] Test user seeding complete");
  return result;
}

function isRealStripeCustomerId(id: string | null | undefined): boolean {
  if (!id) return false;
  return id.startsWith("cus_") && !id.startsWith("cus_test_");
}

function isRealStripeSubscriptionId(id: string | null | undefined): boolean {
  if (!id) return false;
  return id.startsWith("sub_") && !id.startsWith("sub_test_");
}

export interface StripeCleanupResult {
  success: boolean;
  errors: string[];
  skipped: boolean;
}

async function cleanupStripeDataForTestUsers(): Promise<StripeCleanupResult> {
  const result: StripeCleanupResult = { success: true, errors: [], skipped: false };

  if (!isStripeConfigured() || !stripe) {
    logger.info("[TestUsers] Stripe not configured, skipping Stripe cleanup");
    result.skipped = true;
    return result;
  }

  logger.info("[TestUsers] Cleaning up Stripe data for test users...");

  for (const testUser of TEST_USERS) {
    try {
      const subscription = await storage.getSubscription(testUser.id);
      
      if (!subscription) {
        logger.debug(`[TestUsers] No subscription found for ${testUser.id}`);
        continue;
      }

      if (isRealStripeSubscriptionId(subscription.stripeSubscriptionId)) {
        try {
          logger.info(`[TestUsers] Canceling Stripe subscription ${subscription.stripeSubscriptionId} for ${testUser.id}`);
          await stripe.subscriptions.cancel(subscription.stripeSubscriptionId!, {
            prorate: false,
          });
          logger.info(`[TestUsers] Successfully canceled subscription ${subscription.stripeSubscriptionId}`);
        } catch (error: any) {
          if (error.code === "resource_missing") {
            logger.info(`[TestUsers] Subscription ${subscription.stripeSubscriptionId} already deleted in Stripe`);
          } else if (error.raw?.message?.includes("No such subscription")) {
            logger.info(`[TestUsers] Subscription ${subscription.stripeSubscriptionId} not found in Stripe`);
          } else {
            const errorMsg = `Failed to cancel subscription for ${testUser.id}: ${error.message}`;
            logger.warn(`[TestUsers] ${errorMsg}`);
            result.errors.push(errorMsg);
            result.success = false;
          }
        }
      }

      if (isRealStripeCustomerId(subscription.stripeCustomerId)) {
        try {
          logger.info(`[TestUsers] Deleting Stripe customer ${subscription.stripeCustomerId} for ${testUser.id}`);
          await stripe.customers.del(subscription.stripeCustomerId!);
          logger.info(`[TestUsers] Successfully deleted customer ${subscription.stripeCustomerId}`);
        } catch (error: any) {
          if (error.code === "resource_missing") {
            logger.info(`[TestUsers] Customer ${subscription.stripeCustomerId} already deleted in Stripe`);
          } else if (error.raw?.message?.includes("No such customer")) {
            logger.info(`[TestUsers] Customer ${subscription.stripeCustomerId} not found in Stripe`);
          } else {
            const errorMsg = `Failed to delete customer for ${testUser.id}: ${error.message}`;
            logger.warn(`[TestUsers] ${errorMsg}`);
            result.errors.push(errorMsg);
            result.success = false;
          }
        }
      }
    } catch (error: any) {
      const errorMsg = `Error cleaning up Stripe data for ${testUser.id}: ${error.message}`;
      logger.error(`[TestUsers] ${errorMsg}`);
      result.errors.push(errorMsg);
      result.success = false;
    }
  }

  logger.info("[TestUsers] Stripe cleanup complete");
  return result;
}

export interface ResetTestUsersResult {
  success: boolean;
  stripeCleanup: StripeCleanupResult;
  seedResult: SeedResult;
  message: string;
  errors: string[];
}

export async function resetTestUsers(): Promise<ResetTestUsersResult> {
  if (!isDevEnvironment()) {
    throw new Error("Cannot reset test users outside of development environment");
  }

  logger.info("[TestUsers] Resetting all test users to original state...");
  
  const stripeCleanup = await cleanupStripeDataForTestUsers();
  const seedResult = await seedTestUsers();
  
  logger.info("[TestUsers] Reset complete");

  const allErrors = [...stripeCleanup.errors, ...seedResult.errors];
  const success = stripeCleanup.success && seedResult.success;

  let message = "Test users reset to original state";
  if (!success) {
    const parts: string[] = [];
    if (!stripeCleanup.success) parts.push("Stripe cleanup failed");
    if (!seedResult.success) parts.push("database seeding failed");
    message = `Reset completed with errors: ${parts.join(" and ")}`;
  }

  return {
    success,
    stripeCleanup,
    seedResult,
    message,
    errors: allErrors,
  };
}

export function getTestUserById(id: string): TestUserDefinition | undefined {
  return TEST_USERS.find((u) => u.id === id);
}
