import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { getLoginUrl, getLogoutUrl } from "@/lib/authEndpoints";
import { useLocation, useSearch } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useSubscription } from "@/hooks/useSubscription";
import { Loader2, AlertCircle, LogOut, User as UserIcon, Settings } from "lucide-react";
import DevLoginPanel from "@/components/DevLoginPanel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { SubscriptionButtons } from "@/components/SubscriptionButtons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

export default function Landing() {
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const { subscription, hasActiveSubscription, needsRenewal, isLoading: subscriptionLoading } = useSubscription();
  const [showExpiredDialog, setShowExpiredDialog] = useState(false);

  const searchParams = new URLSearchParams(searchString);
  const loginError = searchParams.get("login_error");

  const isLoading = authLoading || (isAuthenticated && subscriptionLoading);

  useEffect(() => {
    if (!isLoading && isAuthenticated && needsRenewal) {
      setShowExpiredDialog(true);
    }
  }, [isLoading, isAuthenticated, needsRenewal]);

  const handleRenewSubscription = () => {
    setShowExpiredDialog(false);
    const plan = subscription?.planTier || "basic";
    const period = subscription?.billingPeriod || "monthly";
    setLocation(`/checkout/${plan}/${period}?from=/`);
  };

  // Auto-redirect authenticated users with active subscriptions to the app
  useEffect(() => {
    if (!isLoading && isAuthenticated && hasActiveSubscription && !needsRenewal) {
      setLocation("/app");
    }
  }, [isLoading, isAuthenticated, hasActiveSubscription, needsRenewal, setLocation]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald" />
      </div>
    );
  }

  const handleLogout = () => {
    window.location.href = getLogoutUrl();
  };


  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
      {import.meta.env.DEV && <DevLoginPanel />}
      <Card className="w-full max-w-2xl">
        <CardContent className="pt-8 text-center">
          <div className="mb-8">
            <h1 className="text-4xl font-inter-tight font-bold text-emerald mb-4">
              MegaSynapse
            </h1>
            <p className="text-xl text-muted-foreground mb-6">
              AI-Powered Startup Assistant
            </p>
            <p className="text-muted-foreground max-w-lg mx-auto">
              Get expert guidance on business strategy, product development,
              market research, and all aspects of building a successful startup.
              Generate professional documents, chat with AI, and manage your
              startup journey.
            </p>
          </div>

          {loginError && (
            <Alert variant="destructive" className="mb-6 max-w-md mx-auto">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                Login failed. Please try again.
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
              {!isAuthenticated ? (
                <Button
                  onClick={() => (window.location.href = getLoginUrl())}
                  className="bg-emerald hover:bg-emerald/90 text-charcoal font-inter-tight font-semibold py-3 px-6"
                  data-testid="button-login"
                >
                  Login
                </Button>
              ) : (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button 
                        className="flex items-center gap-3 p-3 bg-muted rounded-lg max-w-[280px] hover:bg-muted/80 transition-colors cursor-pointer" 
                        data-testid="user-info-display"
                      >
                        <Avatar className="w-8 h-8 flex-shrink-0">
                          <AvatarImage src={user?.profileImageUrl || ""} />
                          <AvatarFallback className="bg-emerald text-charcoal">
                            <UserIcon className="h-4 w-4" />
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0 text-left">
                          <p className="text-sm font-medium text-foreground truncate" data-testid="text-user-name">
                            {user?.firstName && user?.lastName 
                              ? `${user.firstName} ${user.lastName}` 
                              : user?.email || "User"}
                          </p>
                          <p className="text-xs text-muted-foreground truncate" data-testid="text-subscription-type">
                            {subscription?.plan?.name || "No subscription"}
                          </p>
                        </div>
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem 
                        onClick={() => setLocation("/account")}
                        className="cursor-pointer"
                        data-testid="menu-item-account"
                      >
                        <Settings className="h-4 w-4 mr-2" />
                        Account
                      </DropdownMenuItem>
                      <DropdownMenuItem 
                        onClick={handleLogout}
                        className="cursor-pointer text-destructive focus:text-destructive"
                        data-testid="menu-item-logout"
                      >
                        <LogOut className="h-4 w-4 mr-2" />
                        Logout
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  {hasActiveSubscription ? (
                    <Button
                      onClick={() => setLocation("/app")}
                      className="bg-emerald hover:bg-emerald/90 text-charcoal font-inter-tight font-semibold py-3 px-6"
                      data-testid="button-go-to-app"
                    >
                      Go to App
                    </Button>
                  ) : (
                    <SubscriptionButtons fromPath="/" />
                  )}
                </>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-8">
              <div className="bg-card p-6 rounded-lg border border-border">
                <div className="text-emerald text-2xl mb-2">💬</div>
                <h3 className="font-space-grotesk font-semibold mb-2">
                  AI Chat Assistant
                </h3>
                <p className="text-sm text-muted-foreground">
                  Get expert startup advice with context-aware conversations
                </p>
              </div>

              <div className="bg-card p-6 rounded-lg border border-border">
                <div className="text-emerald text-2xl mb-2">📄</div>
                <h3 className="font-space-grotesk font-semibold mb-2">
                  Document Generation
                </h3>
                <p className="text-sm text-muted-foreground">
                  Create business plans, pitch decks, market research, and 15
                  essential startup documents
                </p>
              </div>

              <div className="bg-card p-6 rounded-lg border border-border">
                <div className="text-emerald text-2xl mb-2">📌</div>
                <h3 className="font-space-grotesk font-semibold mb-2">
                  Smart Context
                </h3>
                <p className="text-sm text-muted-foreground">
                  AI automatically finds relevant documents for personalized responses
                </p>
              </div>

              <div className="bg-card p-6 rounded-lg border border-border">
                <div className="text-emerald text-2xl mb-2">🔗</div>
                <h3 className="font-space-grotesk font-semibold mb-2">
                  Google Drive Integration
                </h3>
                <p className="text-sm text-muted-foreground">
                  Sync with your existing Google Docs and collaborate seamlessly
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Dialog open={showExpiredDialog} onOpenChange={setShowExpiredDialog}>
        <DialogContent className="sm:max-w-md" data-testid="subscription-expired-dialog">
          <DialogHeader className="text-center">
            <div className="flex justify-center mb-4">
              <AlertCircle className="h-16 w-16 text-yellow-500" />
            </div>
            <DialogTitle className="text-2xl font-inter-tight font-bold">
              Subscription Expired
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Your {subscription?.plan?.name || "subscription"} plan has expired. 
              Renew now to continue using MegaSynapse.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 mt-4">
            <Button
              onClick={handleRenewSubscription}
              className="w-full bg-emerald hover:bg-emerald/90 text-charcoal font-inter-tight font-semibold"
              data-testid="button-renew-subscription"
            >
              Renew Subscription
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
