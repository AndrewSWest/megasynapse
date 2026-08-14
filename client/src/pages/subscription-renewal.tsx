import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertCircle, Loader2 } from "lucide-react";
import { useSubscription } from "@/hooks/useSubscription";
import { useLocation } from "wouter";

export default function SubscriptionRenewal() {
  const { subscription, isLoading } = useSubscription();
  const [, setLocation] = useLocation();

  const handleRenewSubscription = () => {
    const plan = subscription?.planTier || "basic";
    const period = subscription?.billingPeriod || "monthly";
    setLocation(`/checkout/${plan}/${period}?from=/`);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardContent className="pt-8 text-center">
          <div className="flex justify-center mb-6">
            <AlertCircle className="h-16 w-16 text-yellow-500" />
          </div>
          
          <h1 className="text-2xl font-inter-tight font-bold text-foreground mb-4">
            Subscription Expired
          </h1>
          
          <p className="text-muted-foreground mb-6">
            Your {subscription?.plan?.name || "subscription"} plan has expired. 
            Renew now to continue using MegaSynapse.
          </p>

          <div className="space-y-4">
            <Button
              onClick={handleRenewSubscription}
              className="w-full bg-emerald hover:bg-emerald/90 text-charcoal font-inter-tight font-semibold"
              data-testid="button-renew-subscription"
            >
              Renew Subscription
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
