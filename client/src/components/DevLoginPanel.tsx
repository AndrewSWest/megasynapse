import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, FlaskConical } from "lucide-react";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface TestUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  description: string;
  subscriptionStatus: string;
  planTier: string | null;
}

interface CurrentUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

interface ResetResponse {
  success: boolean;
  message: string;
  errors?: string[];
  stripeCleanup?: {
    success: boolean;
    errors: string[];
    skipped: boolean;
  };
  seedResult?: {
    success: boolean;
    errors: string[];
  };
}

export default function DevLoginPanel() {
  const [selectedUser, setSelectedUser] = useState<string>("");
  const { toast } = useToast();

  // Fetch current logged-in user
  const { data: currentUser } = useQuery<CurrentUser>({
    queryKey: ["/api/auth/user"],
    retry: false,
  });

  const { data, isLoading } = useQuery<{ users: TestUser[] }>({
    queryKey: ["/api/dev/test-users"],
    retry: false,
    staleTime: Infinity,
  });

  // Set selected user to current logged-in user, or default to basic if not logged in
  useEffect(() => {
    if (data?.users && selectedUser === "") {
      const defaultUser = currentUser?.id && data.users.some(u => u.id === currentUser.id)
        ? currentUser.id
        : "test-active-basic";
      setSelectedUser(defaultUser);
    }
  }, [currentUser, data?.users, selectedUser]);

  const loginMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await fetch(`/api/dev/login/${userId}`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error("Login failed");
      }
      return response.json();
    },
    onSuccess: () => {
      // Full page reload to refresh auth state and trigger proper redirect
      // This ensures the landing page sees fresh auth/subscription data
      window.location.href = "/";
    },
  });

  const resetMutation = useMutation({
    mutationFn: async (): Promise<ResetResponse> => {
      const response = await fetch("/api/dev/reset-test-users", {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error("Reset failed");
      }
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/dev/test-users"] });
      
      // Clear all subscription alert dismissal states from localStorage
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith("subscription-alert-dismissed-") || key?.startsWith("expired-popup-dismissed-")) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(key => localStorage.removeItem(key));
      
      if (!data.success) {
        const errorDetails = data.errors?.length 
          ? data.errors.slice(0, 3).join(". ") + (data.errors.length > 3 ? "..." : "")
          : data.message;
        toast({
          variant: "destructive",
          title: "Reset partially failed",
          description: errorDetails,
        });
      } else {
        toast({
          title: "Reset complete",
          description: "Test users reset to original state",
        });
      }
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Reset failed",
        description: error.message,
      });
    },
  });

  const handleLogin = () => {
    if (selectedUser) {
      loginMutation.mutate(selectedUser);
    }
  };

  if (isLoading) {
    return (
      <div className="fixed left-4 top-4 z-50">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!data?.users) {
    return null;
  }

  const getStatusBadge = (status: string, tier: string | null) => {
    if (status === "none") return "🆕";
    if (status === "trialing") return "⏳";
    if (status === "active" && tier === "premium") return "⭐";
    if (status === "active") return "✅";
    if (status === "canceled") return "❌";
    if (status === "past_due") return "⚠️";
    return "❓";
  };

  return (
    <div className="fixed left-4 top-4 z-50 bg-card border border-border rounded-lg p-3 shadow-lg max-w-xs">
      <div className="flex items-center gap-2 mb-2 text-xs text-muted-foreground">
        <FlaskConical className="h-3 w-3" />
        <span>Dev Login</span>
      </div>
      
      <div className="flex gap-2">
        <Select value={selectedUser} onValueChange={setSelectedUser}>
          <SelectTrigger className="w-[180px] text-xs h-8" data-testid="select-test-user">
            <SelectValue placeholder="Select test user..." />
          </SelectTrigger>
          <SelectContent>
            {data.users.map((user) => (
              <SelectItem key={user.id} value={user.id} className="text-xs">
                {getStatusBadge(user.subscriptionStatus, user.planTier)} {user.firstName} - {user.description.split(" - ")[0]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        
        <Button
          size="sm"
          onClick={handleLogin}
          disabled={!selectedUser || loginMutation.isPending}
          className="h-8 text-xs"
          data-testid="button-dev-login"
        >
          {loginMutation.isPending ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            "Go"
          )}
        </Button>
      </div>
      
      <Button
        variant="ghost"
        size="sm"
        onClick={() => resetMutation.mutate()}
        disabled={resetMutation.isPending}
        className="w-full h-7 text-xs text-muted-foreground hover:text-foreground mt-2"
        data-testid="button-reset-test-users"
      >
        {resetMutation.isPending ? (
          <Loader2 className="h-3 w-3 animate-spin mr-1" />
        ) : null}
        Reset Test Users
      </Button>
    </div>
  );
}
