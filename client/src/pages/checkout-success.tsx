import { useEffect } from "react";
import { useLocation } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCircle, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

export default function CheckoutSuccess() {
  const [, setLocation] = useLocation();
  const { isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading) {
      if (isAuthenticated) {
        const timer = setTimeout(() => {
          setLocation("/app");
        }, 3000);
        return () => clearTimeout(timer);
      } else {
        setLocation("/");
      }
    }
  }, [isAuthenticated, isLoading, setLocation]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald" />
      </div>
    );
  }

  if (!isAuthenticated) {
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
            <CheckCircle className="h-16 w-16 text-emerald" />
          </div>
          
          <h1 className="text-2xl font-inter-tight font-bold text-foreground mb-4">
            Welcome to MegaSynapse!
          </h1>
          
          <p className="text-muted-foreground mb-6">
            Your subscription is now active. You'll be redirected to the app in a few seconds.
          </p>

          <Button
            onClick={() => setLocation("/app")}
            className="bg-emerald hover:bg-emerald/90 text-charcoal font-inter-tight font-semibold"
            data-testid="button-go-to-app"
          >
            Go to App Now
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
