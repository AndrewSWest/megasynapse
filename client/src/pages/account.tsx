import { useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useSubscription } from "@/hooks/useSubscription";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { SubscriptionButtons } from "@/components/SubscriptionButtons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Loader2, User as UserIcon, ArrowLeft, CreditCard, Calendar, AlertCircle, CheckCircle, ExternalLink, Gauge } from "lucide-react";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { formatTokenCount } from "@/lib/utils";

interface UsageData {
  usedCents: number;
  limitCents: number;
  baseLimitCents: number;
  rolloverCents: number;
  remainingCents: number;
  percentUsed: number;
  periodEnd: string;
  promptTokensUsed: number;
  completionTokensUsed: number;
  cachedTokensUsed: number;
}

function formatDisplayTokens(cents: number): string {
  const tokens = Math.max(0, cents) * 1000;
  if (tokens === 0) {
    return "0 tokens";
  }
  return `${formatTokenCount(tokens)} tokens`;
}

function getProgressColor(percentUsed: number): string {
  if (percentUsed < 50) {
    return "bg-emerald-500";
  }
  if (percentUsed < 80) {
    return "bg-yellow-500";
  }
  return "bg-red-500";
}

export default function Account() {
  const [, setLocation] = useLocation();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const { subscription, stripeConfigured, isLoading: subscriptionLoading } = useSubscription();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showCancelDialog, setShowCancelDialog] = useState(false);

  const isTrialing = subscription?.status === "trialing";

  const cancelMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/subscription/cancel");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/subscription"] });
      toast({
        title: isTrialing ? "Free trial canceled" : "Subscription canceled",
        description: isTrialing 
          ? "Your free trial will remain active until the trial period ends."
          : "Your subscription will remain active until the end of your billing period.",
      });
      setShowCancelDialog(false);
    },
    onError: (error: any) => {
      toast({
        title: "Failed to cancel subscription",
        description: error.message || "Please try again or contact support.",
        variant: "destructive",
      });
    },
  });

  const portalMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/subscription/portal");
      return response.json() as Promise<{ url: string }>;
    },
    onSuccess: (data) => {
      if (data.url) {
        window.location.href = data.url;
      }
    },
    onError: (error: any) => {
      toast({
        title: "Unable to open billing portal",
        description: error.message || "Please try again or contact support.",
        variant: "destructive",
      });
    },
  });

  const { data: usageData, isLoading: usageLoading } = useQuery<UsageData>({
    queryKey: ["/api/subscription/usage"],
    enabled: isAuthenticated,
  });

  const isLoading = authLoading || subscriptionLoading;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald" />
      </div>
    );
  }

  if (!isAuthenticated) {
    setLocation("/");
    return null;
  }

  const currentPeriodEnd = subscription?.currentPeriodEnd
    ? new Date(subscription.currentPeriodEnd)
    : null;

  const getStatusBadge = () => {
    if (!subscription) return null;
    
    const { status, cancelAtPeriodEnd, complimentary } = subscription;
    
    // Show complimentary badge for company employees
    if (complimentary) {
      return <Badge className="bg-purple-500 text-white">Complimentary</Badge>;
    }
    
    if (cancelAtPeriodEnd) {
      return <Badge variant="outline" className="text-yellow-600 border-yellow-600">Canceling</Badge>;
    }
    
    switch (status) {
      case "active":
        return <Badge className="bg-emerald text-charcoal">Active</Badge>;
      case "trialing":
        return <Badge className="bg-blue-500 text-white">Trial</Badge>;
      case "past_due":
        return <Badge variant="destructive">Payment Issue</Badge>;
      case "canceled":
        return <Badge variant="secondary">Canceled</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  // Complimentary users have virtual subscriptions and cannot cancel
  const canCancel = subscription && 
    (subscription.status === "active" || subscription.status === "trialing") && 
    !subscription.cancelAtPeriodEnd &&
    !subscription.complimentary;

  const isExpiredOrCanceled = subscription && 
    (subscription.status === "canceled" || subscription.isExpired);

  const handleRenewSubscription = () => {
    const plan = subscription?.planTier || "basic";
    const period = subscription?.billingPeriod || "monthly";
    setLocation(`/checkout/${plan}/${period}?from=/account`);
  };

  return (
    <div className="min-h-screen bg-background text-foreground p-4">
      <div className="max-w-2xl mx-auto">
        <Button
          variant="ghost"
          onClick={() => setLocation("/app")}
          className="mb-6"
          data-testid="button-back"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to App
        </Button>

        <h1 className="text-3xl font-inter-tight font-bold text-foreground mb-8">
          Account Settings
        </h1>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserIcon className="h-5 w-5" />
                Profile
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-4">
                <Avatar className="w-16 h-16">
                  <AvatarImage src={user?.profileImageUrl || ""} />
                  <AvatarFallback className="bg-emerald text-charcoal text-xl">
                    <UserIcon className="h-8 w-8" />
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-lg font-medium" data-testid="text-account-name">
                    {user?.firstName && user?.lastName
                      ? `${user.firstName} ${user.lastName}`
                      : "User"}
                  </p>
                  <p className="text-muted-foreground" data-testid="text-account-email">
                    {user?.email || "No email"}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CreditCard className="h-5 w-5" />
                Subscription
              </CardTitle>
              <CardDescription>
                Manage your subscription and billing
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!stripeConfigured ? (
                <p className="text-muted-foreground">Payment system is not configured.</p>
              ) : !subscription ? (
                <div className="space-y-4">
                  <p className="text-muted-foreground">You don't have an active subscription.</p>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <SubscriptionButtons fromPath="/account" />
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium" data-testid="text-plan-name">
                        {subscription.plan?.name || subscription.planTier} Plan
                      </p>
                      <p className="text-sm text-muted-foreground capitalize">
                        {subscription.billingPeriod} billing
                      </p>
                    </div>
                    {getStatusBadge()}
                  </div>

                  {currentPeriodEnd && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Calendar className="h-4 w-4" />
                      <span data-testid="text-period-end">
                        {subscription.status === "trialing"
                          ? `Free trial ends on ${format(currentPeriodEnd, "MMMM d, yyyy")}`
                          : subscription.cancelAtPeriodEnd
                          ? `Access until ${format(currentPeriodEnd, "MMMM d, yyyy")}`
                          : subscription.status === "canceled"
                          ? `Expired on ${format(currentPeriodEnd, "MMMM d, yyyy")}`
                          : `Renews on ${format(currentPeriodEnd, "MMMM d, yyyy")}`}
                      </span>
                    </div>
                  )}

                  {subscription.cancelAtPeriodEnd && (
                    <Alert className="border-yellow-500 bg-yellow-500/10">
                      <AlertCircle className="h-4 w-4 text-yellow-600" />
                      <AlertDescription className="text-yellow-700 dark:text-yellow-400">
                        {subscription.status === "trialing"
                          ? "Your free trial is set to cancel. You'll have access until your trial ends."
                          : "Your subscription is set to cancel. You'll have access until the end of your billing period."}
                      </AlertDescription>
                    </Alert>
                  )}

                  {subscription.status === "past_due" && (
                    <Alert variant="destructive">
                      <AlertCircle className="h-4 w-4" />
                      <AlertDescription className="flex items-center justify-between">
                        <span>There's an issue with your payment method. Please update it to continue your subscription.</span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => portalMutation.mutate()}
                          disabled={portalMutation.isPending}
                          className="ml-4 shrink-0"
                          data-testid="button-update-payment"
                        >
                          {portalMutation.isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-2" />
                          ) : null}
                          Update Payment
                        </Button>
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="pt-4 border-t space-y-3">
                    {!isExpiredOrCanceled && subscription.stripeCustomerId && (
                      <Button
                        variant="outline"
                        onClick={() => portalMutation.mutate()}
                        disabled={portalMutation.isPending}
                        data-testid="button-manage-billing"
                      >
                        {portalMutation.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin mr-2" />
                        ) : (
                          <ExternalLink className="h-4 w-4 mr-2" />
                        )}
                        Manage Billing
                      </Button>
                    )}

                    {isExpiredOrCanceled && (
                      <Button
                        onClick={handleRenewSubscription}
                        className="bg-emerald hover:bg-emerald/90 text-charcoal font-inter-tight font-semibold"
                        data-testid="button-renew-subscription"
                      >
                        Renew Subscription
                      </Button>
                    )}

                    {canCancel && (
                      <AlertDialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            className="text-destructive border-destructive hover:bg-destructive/10"
                            data-testid="button-cancel-subscription"
                          >
                            {isTrialing ? "Cancel Free Trial" : "Cancel Subscription"}
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>
                              {isTrialing ? "Cancel your free trial?" : "Cancel your subscription?"}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              {isTrialing 
                                ? `Your free trial will remain active until ${currentPeriodEnd ? format(currentPeriodEnd, "MMMM d, yyyy") : "the trial ends"}. After that, you'll lose access to premium features.`
                                : `Your subscription will remain active until ${currentPeriodEnd ? format(currentPeriodEnd, "MMMM d, yyyy") : "the end of your billing period"}. After that, you'll lose access to premium features.`}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel data-testid="button-cancel-dialog-cancel">
                              {isTrialing ? "Keep Trial" : "Keep Subscription"}
                            </AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => cancelMutation.mutate()}
                              disabled={cancelMutation.isPending}
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              data-testid="button-cancel-dialog-confirm"
                            >
                              {cancelMutation.isPending ? (
                                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                              ) : null}
                              {isTrialing ? "Yes, Cancel Trial" : "Yes, Cancel Subscription"}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}

                    {subscription.cancelAtPeriodEnd && (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <CheckCircle className="h-4 w-4 text-emerald" />
                        <span>Subscription will not renew</span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Gauge className="h-5 w-5" />
                Token Usage
              </CardTitle>
              <CardDescription>
                Your usage for the current billing period
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {usageLoading ? (
                <div className="flex items-center justify-center py-4">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : usageData ? (
                <>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Tokens used</span>
                      <span className="font-medium" data-testid="text-usage-amount">
                        {formatDisplayTokens(usageData.usedCents)} / {formatDisplayTokens(usageData.limitCents)} this period
                        {usageData.rolloverCents > 0 && (
                          <span className="text-muted-foreground ml-1">
                            (includes {formatDisplayTokens(usageData.rolloverCents)} rollover)
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="relative">
                      <Progress 
                        value={usageData.percentUsed} 
                        className="h-3"
                        data-testid="progress-usage"
                      />
                      <div 
                        className={`absolute top-0 left-0 h-3 rounded-full transition-all ${getProgressColor(usageData.percentUsed)}`}
                        style={{ width: `${Math.min(100, usageData.percentUsed)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-sm text-muted-foreground" data-testid="text-token-breakdown">
                    <span>Prompt: {formatTokenCount(usageData.promptTokensUsed)}</span>
                    <span>|</span>
                    <span>Completion: {formatTokenCount(usageData.completionTokensUsed)}</span>
                    <span>|</span>
                    <span>Cached: {formatTokenCount(usageData.cachedTokensUsed)}</span>
                  </div>

                  {usageData.periodEnd && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Calendar className="h-4 w-4" />
                      <span data-testid="text-usage-period-end">
                        Period ends {format(new Date(usageData.periodEnd), "MMMM d, yyyy")}
                      </span>
                    </div>
                  )}

                  <div className="pt-2 text-sm">
                    <span className="text-muted-foreground">Remaining: </span>
                    <span className="font-medium text-foreground" data-testid="text-remaining-budget">
                      {formatDisplayTokens(usageData.remainingCents)}
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-muted-foreground">Unable to load usage data.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
