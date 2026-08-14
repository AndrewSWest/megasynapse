import { describe, it, expect } from "@jest/globals";

type SubscriptionStatus = "active" | "trialing" | "canceled" | "past_due";

interface MockSubscription {
  status?: SubscriptionStatus;
  cancelAtPeriodEnd?: boolean;
  hasUsedTrial?: boolean | null;
}

function shouldIncludeTrial(planTrialDays: number, skipTrial: boolean): boolean {
  return planTrialDays > 0 && !skipTrial;
}

function deriveSkipTrial(existingSubscription: MockSubscription | null): boolean {
  return existingSubscription?.hasUsedTrial ?? false;
}

function shouldSetHasUsedTrial(status: SubscriptionStatus): boolean {
  return status === "trialing";
}

function canCancelSubscription(subscription: MockSubscription | null): boolean {
  if (!subscription) return false;
  return (subscription.status === "active" || subscription.status === "trialing") && 
         !subscription.cancelAtPeriodEnd;
}

describe("Trial Prevention Logic", () => {
  describe("shouldIncludeTrial calculation", () => {
    it("should include trial when plan has trial days and skipTrial is false", () => {
      expect(shouldIncludeTrial(7, false)).toBe(true);
    });

    it("should not include trial when skipTrial is true", () => {
      expect(shouldIncludeTrial(7, true)).toBe(false);
    });

    it("should not include trial when plan has no trial days", () => {
      expect(shouldIncludeTrial(0, false)).toBe(false);
    });

    it("should not include trial when both conditions fail", () => {
      expect(shouldIncludeTrial(0, true)).toBe(false);
    });
  });

  describe("deriveSkipTrial (hasUsedTrial flag handling)", () => {
    it("should return true when hasUsedTrial is true", () => {
      expect(deriveSkipTrial({ hasUsedTrial: true })).toBe(true);
    });

    it("should return false when subscription is null", () => {
      expect(deriveSkipTrial(null)).toBe(false);
    });

    it("should return false when hasUsedTrial is undefined", () => {
      expect(deriveSkipTrial({ hasUsedTrial: undefined })).toBe(false);
    });

    it("should return false when hasUsedTrial is null", () => {
      expect(deriveSkipTrial({ hasUsedTrial: null })).toBe(false);
    });

    it("should return false when hasUsedTrial is false", () => {
      expect(deriveSkipTrial({ hasUsedTrial: false })).toBe(false);
    });

    it("should return false for subscription without hasUsedTrial property", () => {
      expect(deriveSkipTrial({})).toBe(false);
    });
  });

  describe("shouldSetHasUsedTrial (webhook logic)", () => {
    it("should return true when status is trialing", () => {
      expect(shouldSetHasUsedTrial("trialing")).toBe(true);
    });

    it("should return false when status is active", () => {
      expect(shouldSetHasUsedTrial("active")).toBe(false);
    });

    it("should return false when status is canceled", () => {
      expect(shouldSetHasUsedTrial("canceled")).toBe(false);
    });

    it("should return false when status is past_due", () => {
      expect(shouldSetHasUsedTrial("past_due")).toBe(false);
    });
  });
});

describe("Subscription Cancel Logic (canCancelSubscription)", () => {
  it("should allow cancel for active subscription without cancelAtPeriodEnd", () => {
    expect(canCancelSubscription({ status: "active", cancelAtPeriodEnd: false })).toBe(true);
  });

  it("should allow cancel for trialing subscription without cancelAtPeriodEnd", () => {
    expect(canCancelSubscription({ status: "trialing", cancelAtPeriodEnd: false })).toBe(true);
  });

  it("should not allow cancel when already set to cancelAtPeriodEnd", () => {
    expect(canCancelSubscription({ status: "active", cancelAtPeriodEnd: true })).toBe(false);
  });

  it("should not allow cancel for canceled subscription", () => {
    expect(canCancelSubscription({ status: "canceled", cancelAtPeriodEnd: false })).toBe(false);
  });

  it("should not allow cancel for past_due subscription", () => {
    expect(canCancelSubscription({ status: "past_due", cancelAtPeriodEnd: false })).toBe(false);
  });

  it("should not allow cancel for null subscription", () => {
    expect(canCancelSubscription(null)).toBe(false);
  });

  it("should allow cancel for trialing with cancelAtPeriodEnd undefined", () => {
    expect(canCancelSubscription({ status: "trialing" })).toBe(true);
  });
});
