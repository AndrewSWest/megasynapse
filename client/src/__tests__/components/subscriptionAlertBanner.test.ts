import { describe, it, expect } from "@jest/globals";

type AlertType = "expiring_soon" | "payment_failed" | "trial_ending_soon" | "usage_high" | null;

interface UsageData {
  usedCents: number;
  limitCents: number;
  percentUsed: number;
  periodEnd: string | null;
}

const TRIAL_WARNING_DAYS = 3;

function getAlertType(subscription: any): AlertType {
  if (!subscription) return null;

  const { status, currentPeriodEnd, cancelAtPeriodEnd } = subscription;

  if (status === "past_due") {
    return "payment_failed";
  }

  if (status === "trialing" && currentPeriodEnd) {
    const endDate = new Date(currentPeriodEnd);
    const now = new Date();
    const daysUntilEnd = Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    
    if (daysUntilEnd <= TRIAL_WARNING_DAYS && daysUntilEnd >= 0) {
      return "trial_ending_soon";
    }
  }

  if (cancelAtPeriodEnd && currentPeriodEnd) {
    const endDate = new Date(currentPeriodEnd);
    const now = new Date();
    const daysUntilExpiration = Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    
    if (daysUntilExpiration <= 3 && daysUntilExpiration >= 0) {
      return "expiring_soon";
    }
  }

  return null;
}

function getDismissKey(alertType: AlertType, subscriptionId: number | undefined, periodEnd?: string): string {
  if (alertType === "trial_ending_soon") {
    return `subscription-alert-dismissed-trial-${subscriptionId}`;
  }
  if (alertType === "usage_high") {
    if (periodEnd) {
      return `usage-alert-dismissed-${periodEnd}`;
    }
    return `usage-alert-dismissed-unknown-period-${subscriptionId}`;
  }
  return `subscription-alert-dismissed-${alertType}-${subscriptionId}`;
}

describe("getAlertType", () => {
  const now = new Date();
  const twoDaysFromNow = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
  const fiveDaysFromNow = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
  const yesterday = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000);

  it("returns null for null subscription", () => {
    expect(getAlertType(null)).toBeNull();
  });

  it("returns null for undefined subscription", () => {
    expect(getAlertType(undefined)).toBeNull();
  });

  it("returns payment_failed for past_due status", () => {
    const subscription = {
      status: "past_due",
      currentPeriodEnd: twoDaysFromNow.toISOString(),
    };
    expect(getAlertType(subscription)).toBe("payment_failed");
  });

  it("returns trial_ending_soon for trialing with 2 days left", () => {
    const subscription = {
      status: "trialing",
      currentPeriodEnd: twoDaysFromNow.toISOString(),
    };
    expect(getAlertType(subscription)).toBe("trial_ending_soon");
  });

  it("returns trial_ending_soon for trialing ending today", () => {
    const endingToday = new Date(now.getTime() + 1 * 60 * 60 * 1000);
    const subscription = {
      status: "trialing",
      currentPeriodEnd: endingToday.toISOString(),
    };
    expect(getAlertType(subscription)).toBe("trial_ending_soon");
  });

  it("returns null for trialing with more than 3 days left", () => {
    const subscription = {
      status: "trialing",
      currentPeriodEnd: fiveDaysFromNow.toISOString(),
    };
    expect(getAlertType(subscription)).toBeNull();
  });

  it("returns null for trialing that already ended", () => {
    const subscription = {
      status: "trialing",
      currentPeriodEnd: yesterday.toISOString(),
    };
    expect(getAlertType(subscription)).toBeNull();
  });

  it("returns expiring_soon for cancelAtPeriodEnd with 2 days left", () => {
    const subscription = {
      status: "active",
      cancelAtPeriodEnd: true,
      currentPeriodEnd: twoDaysFromNow.toISOString(),
    };
    expect(getAlertType(subscription)).toBe("expiring_soon");
  });

  it("returns null for cancelAtPeriodEnd with more than 3 days left", () => {
    const subscription = {
      status: "active",
      cancelAtPeriodEnd: true,
      currentPeriodEnd: fiveDaysFromNow.toISOString(),
    };
    expect(getAlertType(subscription)).toBeNull();
  });

  it("returns null for active subscription without cancelAtPeriodEnd", () => {
    const subscription = {
      status: "active",
      cancelAtPeriodEnd: false,
      currentPeriodEnd: twoDaysFromNow.toISOString(),
    };
    expect(getAlertType(subscription)).toBeNull();
  });

  it("prioritizes trial_ending_soon over expiring_soon", () => {
    const subscription = {
      status: "trialing",
      cancelAtPeriodEnd: true,
      currentPeriodEnd: twoDaysFromNow.toISOString(),
    };
    expect(getAlertType(subscription)).toBe("trial_ending_soon");
  });

  it("prioritizes payment_failed over trial_ending_soon", () => {
    const subscription = {
      status: "past_due",
      cancelAtPeriodEnd: true,
      currentPeriodEnd: twoDaysFromNow.toISOString(),
    };
    expect(getAlertType(subscription)).toBe("payment_failed");
  });
});

describe("getDismissKey", () => {
  it("returns unique key for trial_ending_soon", () => {
    const key = getDismissKey("trial_ending_soon", 123);
    expect(key).toBe("subscription-alert-dismissed-trial-123");
  });

  it("returns standard key for expiring_soon", () => {
    const key = getDismissKey("expiring_soon", 456);
    expect(key).toBe("subscription-alert-dismissed-expiring_soon-456");
  });

  it("returns standard key for payment_failed", () => {
    const key = getDismissKey("payment_failed", 789);
    expect(key).toBe("subscription-alert-dismissed-payment_failed-789");
  });

  it("handles undefined subscriptionId", () => {
    const key = getDismissKey("trial_ending_soon", undefined);
    expect(key).toBe("subscription-alert-dismissed-trial-undefined");
  });

  it("returns period-based key for usage_high", () => {
    const key = getDismissKey("usage_high", 123, "2025-01-15T00:00:00.000Z");
    expect(key).toBe("usage-alert-dismissed-2025-01-15T00:00:00.000Z");
  });

  it("handles usage_high without periodEnd", () => {
    const key = getDismissKey("usage_high", 123, undefined);
    expect(key).toBe("usage-alert-dismissed-unknown-period-123");
  });
});

const USAGE_WARNING_THRESHOLD = 80;

function getUsageAlertType(usage: UsageData | undefined): AlertType {
  if (!usage) return null;
  if (usage.percentUsed >= USAGE_WARNING_THRESHOLD) {
    return "usage_high";
  }
  return null;
}

describe("getUsageAlertType", () => {
  it("returns null for undefined usage", () => {
    expect(getUsageAlertType(undefined)).toBeNull();
  });

  it("returns null for usage below 80%", () => {
    const usage: UsageData = {
      usedCents: 1500,
      limitCents: 2000,
      percentUsed: 75,
      periodEnd: "2025-01-15T00:00:00.000Z",
    };
    expect(getUsageAlertType(usage)).toBeNull();
  });

  it("returns null for usage at 79%", () => {
    const usage: UsageData = {
      usedCents: 1580,
      limitCents: 2000,
      percentUsed: 79,
      periodEnd: "2025-01-15T00:00:00.000Z",
    };
    expect(getUsageAlertType(usage)).toBeNull();
  });

  it("returns usage_high for usage at exactly 80%", () => {
    const usage: UsageData = {
      usedCents: 1600,
      limitCents: 2000,
      percentUsed: 80,
      periodEnd: "2025-01-15T00:00:00.000Z",
    };
    expect(getUsageAlertType(usage)).toBe("usage_high");
  });

  it("returns usage_high for usage above 80%", () => {
    const usage: UsageData = {
      usedCents: 1800,
      limitCents: 2000,
      percentUsed: 90,
      periodEnd: "2025-01-15T00:00:00.000Z",
    };
    expect(getUsageAlertType(usage)).toBe("usage_high");
  });

  it("returns usage_high for usage at 100%", () => {
    const usage: UsageData = {
      usedCents: 2000,
      limitCents: 2000,
      percentUsed: 100,
      periodEnd: "2025-01-15T00:00:00.000Z",
    };
    expect(getUsageAlertType(usage)).toBe("usage_high");
  });

  it("returns usage_high for usage over 100%", () => {
    const usage: UsageData = {
      usedCents: 2200,
      limitCents: 2000,
      percentUsed: 110,
      periodEnd: "2025-01-15T00:00:00.000Z",
    };
    expect(getUsageAlertType(usage)).toBe("usage_high");
  });

  it("returns null when percentUsed is 0", () => {
    const usage: UsageData = {
      usedCents: 0,
      limitCents: 2000,
      percentUsed: 0,
      periodEnd: "2025-01-15T00:00:00.000Z",
    };
    expect(getUsageAlertType(usage)).toBeNull();
  });
});
