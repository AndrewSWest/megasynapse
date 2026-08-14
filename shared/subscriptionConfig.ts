/**
 * Subscription configuration - single source of truth for pricing
 * Internal IDs: basic, premium, elite (customer-facing names may change)
 */

export type PlanTier = "basic" | "premium" | "elite";
export type BillingPeriod = "monthly" | "annual";

export interface PlanFeature {
  text: string;
  included: boolean;
}

export interface PlanConfig {
  id: PlanTier;
  name: string;
  tagline: string;
  icon: string;
  monthlyPrice: number;
  annualPrice: number; // 25% discount applied
  features: PlanFeature[];
  trialDays: number;
  isAvailable: boolean;
  comingSoon?: boolean;
  maxSlots?: number; // For limited availability (premium)
}

export const ANNUAL_DISCOUNT = 0.25; // 25% discount for annual billing

export const PLANS: Record<PlanTier, PlanConfig> = {
  basic: {
    id: "basic",
    name: "Launch",
    tagline: "Learn fast with AI tools and community",
    icon: "💡",
    monthlyPrice: 29.99,
    annualPrice: Math.round(29.99 * 12 * (1 - ANNUAL_DISCOUNT) * 100) / 100, // ~$269.91/year
    trialDays: 7,
    isAvailable: true,
    features: [
      { text: "AI Accelerator Coach", included: true },
      { text: "Slack founder group for quick guidance", included: true },
      { text: "Community accountability", included: true },
      { text: "Basic deck review", included: true },
    ],
  },
  premium: {
    id: "premium",
    name: "Build",
    tagline: "Build investor materials that prove your story",
    icon: "✏️",
    monthlyPrice: 199.99,
    annualPrice: Math.round(199.99 * 12 * (1 - ANNUAL_DISCOUNT) * 100) / 100, // ~$1799.91/year
    trialDays: 0,
    isAvailable: true,
    maxSlots: 4, // Limited to first 4 customers
    features: [
      { text: "Everything in Launch", included: true },
      { text: "Deck & Story Builder", included: true },
      { text: "1-on-1 monthly human feedback", included: true },
      { text: "Validation framework access", included: true },
      { text: "Priority support", included: true },
    ],
  },
  elite: {
    id: "elite",
    name: "Accelerate",
    tagline: "Become Techstars-ready with weekly mentorship",
    icon: "🚀",
    monthlyPrice: 1999,
    annualPrice: Math.round(1999 * 12 * (1 - ANNUAL_DISCOUNT) * 100) / 100, // ~$17991/year
    trialDays: 0,
    isAvailable: false,
    comingSoon: true,
    features: [
      { text: "Everything in Build", included: true },
      { text: "Live mentor sessions (weekly)", included: true },
      { text: "Business validation support", included: true },
      { text: "Pitch rehearsal & feedback", included: true },
      { text: "Direct access to mentors", included: true },
      { text: "Accelerator application prep", included: true },
    ],
  },
};

export const PLAN_ORDER: PlanTier[] = ["basic", "premium", "elite"];

/**
 * Get price for a plan based on billing period
 */
export function getPlanPrice(tier: PlanTier, period: BillingPeriod): number {
  const plan = PLANS[tier];
  if (period === "annual") {
    return plan.annualPrice;
  }
  return plan.monthlyPrice;
}

/**
 * Get monthly equivalent price (for display)
 */
export function getMonthlyEquivalent(tier: PlanTier, period: BillingPeriod): number {
  const plan = PLANS[tier];
  if (period === "annual") {
    return Math.round((plan.annualPrice / 12) * 100) / 100;
  }
  return plan.monthlyPrice;
}

/**
 * Format price for display
 */
export function formatPrice(price: number): string {
  if (price >= 1000) {
    return `$${price.toLocaleString()}`;
  }
  return `$${price.toFixed(price % 1 === 0 ? 0 : 2)}`;
}

/**
 * Check if plan tier is valid
 */
export function isValidPlanTier(tier: string): tier is PlanTier {
  return tier === "basic" || tier === "premium" || tier === "elite";
}

/**
 * Check if billing period is valid
 */
export function isValidBillingPeriod(period: string): period is BillingPeriod {
  return period === "monthly" || period === "annual";
}
