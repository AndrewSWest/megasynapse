import type { IStorage } from "../storage";
import type { Subscription, UsagePeriod } from "@shared/schema";
import { calculateCost, TIER_LIMITS_CENTS, type TierType } from "./tokenPricing";
import { logger } from "../utils/logger";
import { isComplimentaryEmail } from "@shared/authUtils";

export interface TrackUsageResult {
  success: boolean;
  remainingCents: number;
  limitReached: boolean;
  error?: boolean;
}

export interface UsageLimitCheck {
  allowed: boolean;
  remainingCents: number;
  usedCents: number;
  limitCents: number;
}

function getTierFromSubscription(subscription: Subscription | undefined): TierType {
  if (!subscription) {
    return 'trialing';
  }
  
  if (subscription.complimentary) {
    return 'complimentary';
  }
  
  if (subscription.status === 'trialing') {
    return 'trialing';
  }
  
  const planTier = subscription.planTier as 'basic' | 'premium' | 'elite';
  if (planTier in TIER_LIMITS_CENTS) {
    return planTier;
  }
  
  return 'basic';
}

function getLimitForTier(tier: TierType): number {
  return TIER_LIMITS_CENTS[tier] || TIER_LIMITS_CENTS.basic;
}

export async function getSubscriptionWithComplimentary(
  userId: string,
  storage: IStorage
): Promise<Subscription | undefined> {
  const subscription = await storage.getSubscription(userId);
  if (subscription) {
    return subscription;
  }
  
  // Check if user is a complimentary user (company employee)
  // Complimentary subscriptions are virtual (not stored in DB)
  const user = await storage.getUser(userId);
  if (user && isComplimentaryEmail(user.email)) {
    return {
      id: -1,
      userId,
      stripeCustomerId: '',
      stripeSubscriptionId: null,
      planTier: 'basic',
      billingPeriod: 'monthly',
      status: 'active',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      hasUsedTrial: false,
      complimentary: true,
      discountCodeType: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }
  
  return undefined;
}

export function calculateRollover(
  lastPeriod: UsagePeriod | undefined,
  baseLimitCents: number
): { rolloverCents: number; totalLimitCents: number } {
  if (!lastPeriod) {
    return { rolloverCents: 0, totalLimitCents: baseLimitCents };
  }
  
  const usedCents = lastPeriod.costCentsUsed || 0;
  const lastLimit = lastPeriod.limitCentsUsd || 0;
  const unusedCents = Math.max(0, lastLimit - usedCents);
  
  const maxLimit = baseLimitCents * 2;
  const totalLimitCents = Math.min(baseLimitCents + unusedCents, maxLimit);
  const rolloverCents = totalLimitCents - baseLimitCents;
  
  return { rolloverCents, totalLimitCents };
}

export async function ensureUsagePeriod(
  userId: string,
  subscription: Subscription | undefined,
  storage: IStorage
): Promise<UsagePeriod> {
  const existingPeriod = await storage.getActiveUsagePeriod(userId);
  
  if (existingPeriod) {
    return existingPeriod;
  }
  
  const tier = getTierFromSubscription(subscription);
  const baseLimitCents = getLimitForTier(tier);
  
  const lastClosedPeriod = await storage.getLastClosedUsagePeriod(userId);
  const { rolloverCents, totalLimitCents } = calculateRollover(lastClosedPeriod, baseLimitCents);
  
  const now = new Date();
  let periodEnd: Date;
  
  if (subscription?.currentPeriodEnd) {
    periodEnd = new Date(subscription.currentPeriodEnd);
  } else {
    periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  }
  
  const newPeriod = await storage.createUsagePeriod({
    userId,
    periodStart: now,
    periodEnd,
    baseLimitCentsUsd: baseLimitCents,
    rolloverCentsUsd: rolloverCents,
    limitCentsUsd: totalLimitCents,
    promptTokensUsed: 0,
    completionTokensUsed: 0,
    cachedTokensUsed: 0,
    costCentsUsed: 0,
    status: 'active',
  });
  
  logger.info(`Created new usage period for user ${userId}`, {
    tier,
    baseLimitCents,
    rolloverCents,
    totalLimitCents,
    periodEnd: periodEnd.toISOString(),
  });
  
  return newPeriod;
}

export async function trackTokenUsage(
  userId: string,
  model: string,
  promptTokens: number,
  completionTokens: number,
  cachedTokens: number,
  storage: IStorage
): Promise<TrackUsageResult> {
  try {
    const subscription = await getSubscriptionWithComplimentary(userId, storage);
    const usagePeriod = await ensureUsagePeriod(userId, subscription, storage);
    
    const costCents = calculateCost(model, promptTokens, completionTokens, cachedTokens);
    
    if (usagePeriod.status === 'limit_reached') {
      return {
        success: false,
        remainingCents: 0,
        limitReached: true,
      };
    }
    
    const updatedPeriod = await storage.updateUsagePeriodUsage(
      usagePeriod.id,
      promptTokens,
      completionTokens,
      cachedTokens,
      costCents
    );
    
    const remainingCents = updatedPeriod.limitCentsUsd - (updatedPeriod.costCentsUsed || 0);
    const limitReached = remainingCents <= 0;
    
    if (limitReached && updatedPeriod.status !== 'limit_reached') {
      await storage.closeUsagePeriod(usagePeriod.id, 'limit_reached');
    }
    
    logger.debug(`Token usage tracked for user ${userId}`, {
      model,
      promptTokens,
      completionTokens,
      cachedTokens,
      costCents,
      remainingCents,
      limitReached,
    });
    
    return {
      success: true,
      remainingCents: Math.max(0, remainingCents),
      limitReached,
    };
  } catch (error) {
    logger.error(`Failed to track token usage for user ${userId}`, error);
    return {
      success: false,
      remainingCents: 0,
      limitReached: false,
      error: true,
    };
  }
}

export async function checkUsageLimit(
  userId: string,
  storage: IStorage
): Promise<UsageLimitCheck> {
  try {
    const subscription = await getSubscriptionWithComplimentary(userId, storage);
    
    // Users without any subscription cannot use AI features
    if (!subscription) {
      logger.warn(`User ${userId} has no subscription - AI features not allowed`);
      return {
        allowed: false,
        remainingCents: 0,
        usedCents: 0,
        limitCents: 0,
      };
    }
    
    // Check subscription status - only active, trialing, or complimentary users can proceed
    const validStatuses = ['active', 'trialing'];
    if (!subscription.complimentary && !validStatuses.includes(subscription.status || '')) {
      logger.warn(`User ${userId} has invalid subscription status: ${subscription.status}`);
      return {
        allowed: false,
        remainingCents: 0,
        usedCents: 0,
        limitCents: 0,
      };
    }
    
    const usagePeriod = await ensureUsagePeriod(userId, subscription, storage);
    
    const usedCents = usagePeriod.costCentsUsed || 0;
    const limitCents = usagePeriod.limitCentsUsd;
    const remainingCents = Math.max(0, limitCents - usedCents);
    const allowed = remainingCents > 0 && usagePeriod.status !== 'limit_reached';
    
    return {
      allowed,
      remainingCents,
      usedCents,
      limitCents,
    };
  } catch (error) {
    logger.error(`Failed to check usage limit for user ${userId}`, error);
    return {
      allowed: false,
      remainingCents: 0,
      usedCents: 0,
      limitCents: 0,
    };
  }
}
