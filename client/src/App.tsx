import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/ui/theme-provider";
import { SyncNotificationProvider } from "@/contexts/SyncNotificationContext";
import { useAuth } from "@/hooks/useAuth";
import { useSubscription } from "@/hooks/useSubscription";
import NotFound from "@/pages/not-found";
import Landing from "@/pages/landing";
import Home from "@/pages/home";
import Account from "@/pages/account";
import Checkout from "@/pages/checkout";
import CheckoutDirect from "@/pages/checkout-direct";
import CheckoutSuccess from "@/pages/checkout-success";
import SubscriptionRenewal from "@/pages/subscription-renewal";
import { Loader2 } from "lucide-react";

function AuthenticatedRouter() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { hasActiveSubscription, needsRenewal, isLoading: subLoading } = useSubscription();

  if (authLoading || subLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Redirect to="/" />;
  }

  if (needsRenewal) {
    return <Redirect to="/subscription/renewal" />;
  }

  if (!hasActiveSubscription) {
    return <Redirect to="/" />;
  }

  return <Home />;
}

function Router() {
  const { isLoading: authLoading } = useAuth();

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald" />
      </div>
    );
  }

  return (
    <Switch>
      <Route path="/checkout/:plan/:period" component={CheckoutDirect} />
      <Route path="/checkout/success" component={CheckoutSuccess} />
      <Route path="/checkout" component={Checkout} />
      <Route path="/subscription/renewal" component={SubscriptionRenewal} />
      <Route path="/account" component={Account} />
      <Route path="/app" component={AuthenticatedRouter} />
      <Route path="/" component={Landing} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider delayDuration={300}>
          <SyncNotificationProvider>
            <Toaster />
            <Router />
          </SyncNotificationProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
