import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PlanTier } from "@shared/subscriptionConfig";

interface SubscriptionConfig {
  stripeConfigured: boolean;
}

interface SubscriptionData {
  subscription: {
    id: number;
    userId: string;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    planTier: PlanTier;
    billingPeriod: "monthly" | "annual";
    status: "active" | "trialing" | "canceled" | "past_due" | "incomplete";
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean | null;
    discountCodeType: string | null;
    isExpired: boolean;
    complimentary?: boolean;
    plan: {
      name: string;
      monthlyPrice: number;
      annualPrice: number;
      features: Array<{ text: string; included: boolean }>;
    };
  } | null;
}

export function useSubscription() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        queryClient.invalidateQueries({ queryKey: ["/api/subscription"] });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        queryClient.invalidateQueries({ queryKey: ["/api/subscription"] });
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [queryClient]);

  const configQuery = useQuery<SubscriptionConfig>({
    queryKey: ["/api/subscription/config"],
    retry: false,
    staleTime: 10 * 60 * 1000,
  });

  const subscriptionQuery = useQuery<SubscriptionData>({
    queryKey: ["/api/subscription"],
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  const stripeConfigured = configQuery.data?.stripeConfigured ?? false;
  const subscription = subscriptionQuery.data?.subscription;
  const isComplimentary = subscription?.complimentary ?? false;
  
  const hasActiveSubscription = 
    !stripeConfigured || 
    isComplimentary ||
    (subscription && 
      (subscription.status === "active" || subscription.status === "trialing") &&
      !subscription.isExpired);
  
  const isExpired = subscription?.isExpired ?? false;
  
  const needsRenewal = stripeConfigured && !isComplimentary && subscription && 
    (subscription.status === "past_due" || subscription.status === "canceled" || subscription.isExpired);

  return {
    subscription,
    hasActiveSubscription,
    isExpired,
    needsRenewal,
    isComplimentary,
    stripeConfigured,
    isLoading: configQuery.isLoading || subscriptionQuery.isLoading,
    error: subscriptionQuery.error,
  };
}
