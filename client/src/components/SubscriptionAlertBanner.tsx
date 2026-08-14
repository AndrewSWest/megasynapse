import { useState, useEffect } from "react";
import { useSubscription } from "@/hooks/useSubscription";
import { useQuery } from "@tanstack/react-query";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AlertCircle, X, CreditCard, Clock, Sparkles, Zap, AlertOctagon } from "lucide-react";
import { differenceInDays, format } from "date-fns";
import { useLocation } from "wouter";

type AlertType = "expiring_soon" | "payment_failed" | "trial_ending_soon" | "usage_high" | "usage_exceeded" | null;

interface UsageData {
  usedCents: number;
  limitCents: number;
  percentUsed: number;
  periodEnd: string | null;
}

const TRIAL_WARNING_DAYS = 3;
const USAGE_WARNING_THRESHOLD = 80;

function getSubscriptionAlertType(subscription: any): AlertType {
  if (!subscription) return null;

  if (subscription.complimentary) return null;

  const { status, currentPeriodEnd, cancelAtPeriodEnd } = subscription;

  if (status === "past_due") {
    return "payment_failed";
  }

  if (status === "trialing" && currentPeriodEnd) {
    const endDate = new Date(currentPeriodEnd);
    const daysUntilEnd = differenceInDays(endDate, new Date());
    
    if (daysUntilEnd <= TRIAL_WARNING_DAYS && daysUntilEnd >= 0) {
      return "trial_ending_soon";
    }
  }

  if (cancelAtPeriodEnd && currentPeriodEnd) {
    const endDate = new Date(currentPeriodEnd);
    const daysUntilExpiration = differenceInDays(endDate, new Date());
    
    if (daysUntilExpiration <= 3 && daysUntilExpiration >= 0) {
      return "expiring_soon";
    }
  }

  return null;
}

function getUsageAlertType(usage: UsageData | undefined): AlertType {
  if (!usage) return null;
  if (usage.percentUsed >= 100) {
    return "usage_exceeded";
  }
  if (usage.percentUsed >= USAGE_WARNING_THRESHOLD) {
    return "usage_high";
  }
  return null;
}

function getDismissKey(alertType: AlertType, subscriptionId?: number, periodEnd?: string): string {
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

export function SubscriptionAlertBanner() {
  const { subscription, stripeConfigured } = useSubscription();
  const [isDismissed, setIsDismissed] = useState<boolean | null>(null);
  const [, setLocation] = useLocation();

  const { data: usageData } = useQuery<UsageData>({
    queryKey: ["/api/subscription/usage"],
    enabled: !!subscription,
    refetchInterval: 60000,
  });

  const subscriptionAlertType = getSubscriptionAlertType(subscription);
  const usageAlertType = getUsageAlertType(usageData);
  
  const alertType = subscriptionAlertType || usageAlertType;
  
  const dismissKey = alertType 
    ? getDismissKey(alertType, subscription?.id, usageData?.periodEnd || undefined)
    : null;

  useEffect(() => {
    if (alertType && dismissKey) {
      const dismissed = localStorage.getItem(dismissKey);
      setIsDismissed(dismissed === "true");
    } else {
      setIsDismissed(false);
    }
  }, [alertType, dismissKey]);

  const handleDismiss = () => {
    setIsDismissed(true);
    if (dismissKey) {
      localStorage.setItem(dismissKey, "true");
    }
  };

  const handleManageSubscription = () => {
    setLocation("/account");
  };

  const isNonDismissible = alertType === "usage_exceeded";

  if (!stripeConfigured || !alertType || isDismissed === null || (isDismissed && !isNonDismissible)) {
    return null;
  }

  const endDate = subscription?.currentPeriodEnd 
    ? new Date(subscription.currentPeriodEnd) 
    : null;
  const daysUntilExpiration = endDate ? differenceInDays(endDate, new Date()) : 0;

  const getAlertIcon = () => {
    switch (alertType) {
      case "trial_ending_soon":
        return <Sparkles className="h-4 w-4" />;
      case "expiring_soon":
        return <Clock className="h-4 w-4" />;
      case "payment_failed":
        return <CreditCard className="h-4 w-4" />;
      case "usage_high":
        return <Zap className="h-4 w-4" />;
      case "usage_exceeded":
        return <AlertOctagon className="h-4 w-4" />;
      default:
        return <AlertCircle className="h-4 w-4" />;
    }
  };

  const getAlertTitle = () => {
    switch (alertType) {
      case "trial_ending_soon":
        return "Free Trial Ending Soon";
      case "expiring_soon":
        return "Subscription Expiring Soon";
      case "payment_failed":
        return "Payment Issue";
      case "usage_high":
        return "Token Usage High";
      case "usage_exceeded":
        return "Token Limit Reached";
      default:
        return "Alert";
    }
  };

  const getAlertMessage = () => {
    switch (alertType) {
      case "trial_ending_soon":
        return (
          <p>
            Your free trial ends 
            {daysUntilExpiration === 0 
              ? " today" 
              : daysUntilExpiration === 1 
                ? " tomorrow" 
                : ` in ${daysUntilExpiration} days`}
            {endDate && ` (${format(endDate, "MMM d, yyyy")})`}. 
            {subscription?.cancelAtPeriodEnd 
              ? "After that, your access will end."
              : "After that, your subscription will automatically continue."}
          </p>
        );
      case "expiring_soon":
        return (
          <p>
            Your auto-renewal is turned off. Your subscription will expire 
            {daysUntilExpiration === 0 
              ? " today" 
              : daysUntilExpiration === 1 
                ? " tomorrow" 
                : ` in ${daysUntilExpiration} days`}
            {endDate && ` (${format(endDate, "MMM d, yyyy")})`}.
          </p>
        );
      case "payment_failed":
        return (
          <p>
            There was an issue processing your payment. Please update your payment method to continue using MegaSynapse.
          </p>
        );
      case "usage_high":
        return (
          <p>
            You've used {Math.round(usageData?.percentUsed || 0)}% of your monthly token allowance. 
            Consider upgrading your plan for more capacity.
          </p>
        );
      case "usage_exceeded":
        return (
          <p>
            You've reached your token usage limit for this billing period. 
            Upgrade your plan to continue using chat and document generation features.
          </p>
        );
      default:
        return null;
    }
  };

  const alertStyles: Record<string, { alert: string; button: string; dismiss: string }> = {
    trial_ending_soon: {
      alert: "mb-4 relative border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-400",
      button: "border-blue-500 text-blue-700 hover:bg-blue-500/20 dark:text-blue-400",
      dismiss: "absolute top-2 right-2 h-6 w-6 hover:bg-blue-500/20",
    },
    usage_high: {
      alert: "mb-4 relative border-orange-500 bg-orange-500/10 text-orange-700 dark:text-orange-400",
      button: "border-orange-500 text-orange-700 hover:bg-orange-500/20 dark:text-orange-400",
      dismiss: "absolute top-2 right-2 h-6 w-6 hover:bg-orange-500/20",
    },
    usage_exceeded: {
      alert: "mb-4 relative border-red-500 bg-red-500/10 text-red-700 dark:text-red-400",
      button: "border-red-500 text-red-700 hover:bg-red-500/20 dark:text-red-400",
      dismiss: "absolute top-2 right-2 h-6 w-6 hover:bg-red-500/20",
    },
    default: {
      alert: "mb-4 relative border-yellow-500 bg-yellow-500/10 text-yellow-700 dark:text-yellow-400",
      button: "border-yellow-500 text-yellow-700 hover:bg-yellow-500/20 dark:text-yellow-400",
      dismiss: "absolute top-2 right-2 h-6 w-6 hover:bg-yellow-500/20",
    },
  };

  const styles = alertStyles[alertType || "default"] || alertStyles.default;
  const alertClassName = styles.alert;
  const buttonClassName = styles.button;
  const dismissButtonClassName = styles.dismiss;

  return (
    <Alert 
      variant="destructive" 
      className={alertClassName}
      data-testid="subscription-alert-banner"
    >
      {getAlertIcon()}
      
      <AlertTitle className={`flex items-center justify-between ${isNonDismissible ? '' : 'pr-8'}`}>
        <span>{getAlertTitle()}</span>
        {!isNonDismissible && (
          <Button
            variant="ghost"
            size="icon"
            className={dismissButtonClassName}
            onClick={handleDismiss}
            data-testid="subscription-alert-dismiss"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </AlertTitle>
      
      <AlertDescription className="space-y-3">
        {getAlertMessage()}
        
        <Button 
          variant="outline" 
          size="sm" 
          className={buttonClassName}
          onClick={handleManageSubscription}
          data-testid="subscription-alert-manage"
        >
          {alertType === "usage_exceeded" ? "Upgrade Plan" : alertType === "usage_high" ? "View Usage" : "Manage Subscription"}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
