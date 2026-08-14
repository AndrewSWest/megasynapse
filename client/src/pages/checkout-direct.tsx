import { useEffect, useState } from "react";
import { useParams, useLocation, useSearch } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useSubscription } from "@/hooks/useSubscription";
import { getLoginUrl } from "@/lib/authEndpoints";
import { Loader2, AlertCircle, Gift } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { saveCheckoutOrigin } from "./checkout";
import { ExplorePricingButton } from "@/components/SubscriptionButtons";

type PlanTier = "basic" | "premium";
type BillingPeriod = "monthly" | "annual";

export default function CheckoutDirect() {
  const params = useParams<{ plan: string; period: string }>();
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { isComplimentary, isLoading: subscriptionLoading } = useSubscription();
  const [error, setError] = useState<string | null>(null);
  const [isRedirecting, setIsRedirecting] = useState(false);

  const plan = params.plan as PlanTier;
  const period = params.period as BillingPeriod;

  const isValidPlan = plan === "basic" || plan === "premium";
  const isValidPeriod = period === "monthly" || period === "annual";

  useEffect(() => {
    if (authLoading || subscriptionLoading) return;

    // Validate URL parameters first (before auth check to fail fast)
    if (!isValidPlan || !isValidPeriod) {
      const errors: string[] = [];
      if (!isValidPlan) {
        errors.push(`Invalid plan "${params.plan}" - valid options: basic, premium`);
      }
      if (!isValidPeriod) {
        errors.push(`Invalid billing period "${params.period}" - valid options: monthly, annual`);
      }
      setError(errors.join(". "));
      return;
    }

    if (!isAuthenticated) {
      const returnUrl = encodeURIComponent(`/checkout/${plan}/${period}`);
      window.location.href = `${getLoginUrl()}?returnTo=${returnUrl}`;
      return;
    }

    // Check complimentary access before attempting checkout (UX optimization)
    // Backend also validates this as a security safeguard
    if (isComplimentary) {
      return;
    }

    const createCheckout = async () => {
      setIsRedirecting(true);
      
      const searchParams = new URLSearchParams(searchString);
      const origin = searchParams.get("from") || "/";
      saveCheckoutOrigin(origin);
      
      try {
        const response = await apiRequest("POST", "/api/subscription/checkout", {
          planTier: plan,
          billingPeriod: period,
        });

        const data = await response.json();

        if (data.url) {
          window.location.href = data.url;
        } else {
          setError("Failed to create checkout session");
          setIsRedirecting(false);
        }
      } catch (err: any) {
        console.error("Checkout error:", err);
        setError(err.message || "Failed to create checkout session");
        setIsRedirecting(false);
      }
    };

    createCheckout();
  }, [isAuthenticated, authLoading, subscriptionLoading, isComplimentary, plan, period, isValidPlan, isValidPeriod]);

  if (authLoading || subscriptionLoading || isRedirecting) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin text-emerald mx-auto mb-4" />
          <p className="text-muted-foreground">
            {authLoading || subscriptionLoading ? "Checking your account..." : "Redirecting to checkout..."}
          </p>
        </div>
      </div>
    );
  }

  if (isComplimentary) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 text-center">
            <Gift className="h-12 w-12 text-emerald-500 mx-auto mb-4" />
            <h1 className="text-xl font-inter-tight font-bold text-foreground mb-3">
              You have complimentary access
            </h1>
            <p className="text-muted-foreground mb-6">
              Great news! Your account already has complimentary access to MegaSynapse.
              You can start using all the features right away - no payment required.
            </p>
            <div className="flex flex-col gap-3">
              <Button
                onClick={() => setLocation("/")}
                className="w-full bg-emerald-500 hover:bg-emerald-600"
                data-testid="button-start-using"
              >
                Start Using MegaSynapse
              </Button>
              <Button
                variant="outline"
                onClick={() => setLocation("/account")}
                className="w-full"
                data-testid="button-view-account"
              >
                View Account
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 text-center">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <h1 className="text-xl font-inter-tight font-bold text-foreground mb-3">
              We couldn't start your checkout
            </h1>
            <p className="text-muted-foreground mb-6">
              This checkout link is missing or has incorrect information.<br />
              Please return to Pricing and try again.
            </p>
            <div className="flex flex-col gap-3">
              <ExplorePricingButton label="Go to Pricing" fullWidth asLink />
              <Button
                variant="outline"
                onClick={() => setLocation("/")}
                className="w-full"
                data-testid="button-back-home"
              >
                Back to Home
              </Button>
              <p className="text-sm text-muted-foreground">
                Contact Support:{" "}
                <a
                  href="mailto:support@megasynapse.com"
                  className="hover:text-foreground underline"
                  data-testid="link-contact-support"
                >
                  support@megasynapse.com
                </a>
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return null;
}
