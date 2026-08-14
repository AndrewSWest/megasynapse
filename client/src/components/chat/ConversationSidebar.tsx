import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { apiRequest } from "@/lib/queryClient";
import { isUnauthorizedError } from "@/lib/authUtils";
import { getLoginUrl } from "@/lib/authEndpoints";
import { formatTokenCount } from "@/lib/utils";
import {
  Plus,
  LogOut,
  User as UserIcon,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Edit,
  Trash2,
  Settings,
} from "lucide-react";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Conversation, User, Document } from "@shared/schema";

interface ConversationSidebarProps {
  selectedConversationId: number | null;
  onConversationSelect: (id: number | null) => void;
  collapseMode: "full" | "semi";
}

export default function ConversationSidebar({
  selectedConversationId,
  onConversationSelect,
  collapseMode,
}: ConversationSidebarProps) {
  const [, setLocation] = useLocation();
  const { user } = useAuth() as {
    user: User | undefined;
    isLoading: boolean;
    isAuthenticated: boolean;
  };
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  // Helper variables for readability based on prop-driven collapse mode
  const isFull = collapseMode === "full";
  const isSemi = collapseMode === "semi";

  // Fetch conversations
  const { data: conversations = [], isLoading: conversationsLoading } =
    useQuery<Conversation[]>({
      queryKey: ["/api/conversations"],
      retry: false,
    });

  // Fetch documents
  const { data: documents = [] } = useQuery<Document[]>({
    queryKey: ["/api/documents"],
    retry: false,
  });

  // Rename conversation mutation
  const renameConversationMutation = useMutation({
    mutationFn: async ({ id, title }: { id: number; title: string }) => {
      const response = await apiRequest("PUT", `/api/conversations/${id}`, {
        title,
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      toast({ title: "Conversation renamed successfully" });
    },
    onError: (error: any) => {
      if (isUnauthorizedError(error)) {
        window.location.href = getLoginUrl();
        return;
      }
      toast({ title: "Failed to rename conversation", variant: "destructive" });
    },
  });

  // Delete conversation mutation
  const deleteConversationMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await apiRequest("DELETE", `/api/conversations/${id}`);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      toast({ title: "Conversation deleted successfully" });
      // If the deleted conversation was selected, clear selection
      if (selectedConversationId === deleteConversationMutation.variables) {
        onConversationSelect(null);
      }
    },
    onError: (error: any) => {
      if (isUnauthorizedError(error)) {
        window.location.href = getLoginUrl();
        return;
      }
      toast({ title: "Failed to delete conversation", variant: "destructive" });
    },
  });

  // Condense conversation mutation
  const condenseConversationMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await apiRequest("POST", `/api/conversations/${id}/condense`, {});
      return response.json();
    },
    onSuccess: (newConversation) => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      onConversationSelect(newConversation.id);
      toast({
        title: "Conversation condensed",
        description: "Created a summarized version of your conversation",
      });
    },
    onError: (error: any) => {
      if (isUnauthorizedError(error)) {
        window.location.href = getLoginUrl();
        return;
      }
      toast({ title: "Failed to condense conversation", variant: "destructive" });
    },
  });

  // Create new conversation mutation
  const createConversationMutation = useMutation({
    mutationFn: async (title: string) => {
      const response = await apiRequest("POST", "/api/conversations", {
        title,
      });
      return response.json();
    },
    onSuccess: (newConversation) => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      onConversationSelect(newConversation.id);
      toast({
        title: "New conversation created",
        description: "Ready to chat!",
      });
    },
    onError: (error) => {
      if (isUnauthorizedError(error)) {
        toast({
          title: "Unauthorized",
          description: "You are logged out. Logging in again...",
          variant: "destructive",
        });
        setTimeout(() => {
          window.location.href = getLoginUrl();
        }, 500);
        return;
      }
      toast({
        title: "Error",
        description: "Failed to create conversation",
        variant: "destructive",
      });
    },
  });

  const handleNewChat = () => {
    // Clear current conversation - let ChatArea.tsx create new one with auto-title
    onConversationSelect(null);
  };

  const formatTimeAgo = (date: Date) => {
    const now = new Date();
    const diffInHours = Math.floor(
      (now.getTime() - date.getTime()) / (1000 * 60 * 60),
    );

    if (diffInHours < 1) return "Just now";
    if (diffInHours < 24) return `${diffInHours} hours ago`;
    if (diffInHours < 48) return "1 day ago";
    return `${Math.floor(diffInHours / 24)} days ago`;
  };

  const handleRename = (conversation: Conversation) => {
    const newTitle = prompt(
      "Enter new conversation title:",
      conversation.title,
    );
    if (newTitle && newTitle.trim() && newTitle.trim() !== conversation.title) {
      renameConversationMutation.mutate({
        id: conversation.id,
        title: newTitle.trim(),
      });
    }
  };

  const handleDelete = (conversation: Conversation) => {
    if (
      confirm(
        `Are you sure you want to delete "${conversation.title}"? This action cannot be undone.`,
      )
    ) {
      deleteConversationMutation.mutate(conversation.id);
    }
  };

  return (
    // Main sidebar container - full height with Panel-controlled width
    <div
      className="bg-card border-r border-border flex flex-col h-full transition-all duration-200 w-full"
      data-testid="conversation-sidebar"
    >
      {/* Sidebar Header */}
      {/* Header container with responsive padding and bottom border */}
      <div className={`${isSemi ? "p-2" : "p-4"} border-b border-border`}>
        {/* Logo Container */}
        <div className={`${isSemi ? "mb-2" : "mb-4"}`}>
          {isFull && (
            <h1 className={`${isSemi ? "text-lg" : "text-xl"} font-inter-tight font-bold text-foreground`}>
              MegaSynapse
            </h1>
          )}
        </div>

        {/* New Chat Button */}
        <Button
          onClick={handleNewChat}
          disabled={createConversationMutation.isPending}
          className={`w-full bg-emerald hover:bg-emerald/90 text-charcoal font-inter-tight font-semibold disabled:bg-emerald-disabled disabled:text-slate ${isSemi ? "py-2 px-2" : "py-3 px-4"} rounded-lg transition-all duration-200 flex items-center justify-center gap-2`}
          data-testid="button-new-chat"
        >
          <Plus className="h-4 w-4" />
          {isFull && <span>New Chat</span>}
        </Button>
      </div>

      {/* Conversations List */}
      {/* Main conversations container - flex-grow with min-height constraint */}
      <div className="flex-1 flex flex-col min-h-0">
        {/* Section header container */}
        {isFull && (
          <div className={`${isSemi ? "p-2 pb-0" : "p-4 pb-0"} flex-shrink-0`}>
            <div className={`${isSemi ? "mb-2" : "mb-3"}`}>
              <h3 className={`${isSemi ? "text-xs" : "text-sm"} font-space-grotesk font-medium text-muted-foreground uppercase tracking-wide`}>
                Recent Conversations
              </h3>
            </div>
          </div>
        )}

        {/* Scrollable content container */}
        <div className={`flex-1 min-h-0 overflow-y-auto conversation-scrollbar ${isSemi ? "px-2" : "px-4"}`}>
          {conversationsLoading ? (
            // Loading skeleton container
            <div className="space-y-2 w-full">
              {Array.from({ length: 3 }).map((_, i) => (
                // Individual skeleton item
                <div key={i} className="p-3 rounded-lg animate-pulse">
                  {/* Skeleton title bar */}
                  <div className="h-4 bg-muted rounded mb-2"></div>
                  {/* Skeleton subtitle bar */}
                  <div className="h-3 bg-muted rounded w-3/4"></div>
                </div>
              ))}
            </div>
          ) : conversations.length === 0 ? (
            // Empty state container
            <div className="text-center py-8 w-full">
              <p className="text-muted-foreground text-sm mb-2">
                No conversations yet
              </p>
              <p className="text-muted-foreground text-xs">
                Start by creating a new chat
              </p>
            </div>
          ) : (
            // Conversations list container
            <div className="space-y-2 pb-4 w-full">
              {conversations.map((conversation) => (
                // Individual conversation item
                <div
                  key={conversation.id}
                  onClick={() => onConversationSelect(conversation.id)}
                  className={`${isSemi ? "p-1" : "p-3"} rounded-lg cursor-pointer transition-all duration-200 hover:bg-muted w-full ${
                    selectedConversationId === conversation.id
                      ? "bg-muted border-l-3 border-l-emerald"
                      : ""
                  }`}
                  data-testid={`conversation-item-${conversation.id}`}
                >
                  {/* Conversation header with title and menu */}
                  <div className="flex items-start justify-between gap-2">
                    {isSemi ? (
                      <div className="w-full flex justify-center">
                        <div className={`w-3 h-3 rounded-full ${
                          selectedConversationId === conversation.id ? "bg-emerald" : "bg-muted-foreground"
                        }`}></div>
                      </div>
                    ) : (
                      <>
                        <h4 className={`font-medium ${isSemi ? "text-xs" : "text-sm"} truncate flex-1`}>
                          {conversation.title}
                        </h4>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="p-1 h-6 w-6 hover:bg-muted flex-shrink-0"
                              onClick={(e) => e.stopPropagation()}
                              data-testid={`menu-conversation-${conversation.id}`}
                            >
                              <MoreHorizontal className="h-3 w-3 text-muted-foreground" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="w-48 z-50"
                          >
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRename(conversation);
                              }}
                              data-testid={`rename-conversation-${conversation.id}`}
                            >
                              <Edit className="h-4 w-4 mr-2" />
                              Rename
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDelete(conversation);
                              }}
                              className="text-destructive focus:text-destructive"
                              data-testid={`delete-conversation-${conversation.id}`}
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </>
                    )}
                  </div>
                      {/* Conversation metadata footer */}
                      {isFull && (
                        <div className={`flex items-center ${isSemi ? "mt-1 gap-1" : "mt-2 gap-2"}`}>
                          <span className={`${isSemi ? "text-xs" : "text-xs"} text-muted-foreground truncate flex-1`}>
                            {formatTimeAgo(new Date(conversation.updatedAt!))}
                          </span>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="text-xs bg-emerald text-charcoal px-2 py-1 rounded font-space-grotesk whitespace-nowrap cursor-help flex-shrink-0">
                                {formatTokenCount(
                                  conversation.tokenCount || 0,
                                )}
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>tokens</TooltipContent>
                          </Tooltip>
                        </div>
                      )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Token Usage Meter */}
      {selectedConversationId && isFull && (
        // Token usage meter container with flex-shrink-0
        <div className={`${isSemi ? "p-2" : "p-4"} border-t border-border flex-shrink-0`}>
          {(() => {
            const selectedConv = conversations.find(
              (c) => c.id === selectedConversationId,
            );
            const conversationTokens = selectedConv?.tokenCount || 0;
            const maxTokens = 10000;

            const conversationPercentage = Math.min(
              (conversationTokens / maxTokens) * 100,
              100,
            );

            return (
              <>
                {/* Token usage header */}
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-space-grotesk text-muted-foreground">
                    Token Usage
                  </span>
                  <span className="text-xs font-space-grotesk text-foreground">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="cursor-help">
                          {formatTokenCount(conversationTokens)}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>tokens used</TooltipContent>
                    </Tooltip>
                    {" / "}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="cursor-help">
                          {formatTokenCount(maxTokens)}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>token limit</TooltipContent>
                    </Tooltip>
                  </span>
                </div>

                {/* Token progress bar */}
                <div className="w-full bg-muted rounded-full h-3 relative overflow-hidden">
                  <div
                    className="absolute top-0 left-0 h-full transition-all duration-300 rounded-full"
                    style={{
                      width: `${conversationPercentage}%`,
                      backgroundColor:
                        conversationPercentage > 80 ? "#ef4444" : "#2BCF91",
                    }}
                    data-testid="conversation-tokens"
                  ></div>
                </div>

                {conversationTokens > 8000 && selectedConversationId && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => condenseConversationMutation.mutate(selectedConversationId)}
                        disabled={condenseConversationMutation.isPending}
                        className="w-full mt-3 text-xs text-muted-foreground hover:text-foreground transition-colors"
                        data-testid="button-condense-conversation"
                      >
                        <i className="fas fa-compress-alt mr-2"></i>
                        {condenseConversationMutation.isPending ? "Condensing..." : "Condense conversation history"}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Create a summarized version with key points</TooltipContent>
                  </Tooltip>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* User Authentication Area - Bottom */}
      {/* User profile/auth section with flex-shrink-0 */}
      <div className={`${isSemi ? "p-2" : "p-4"} border-t border-border flex-shrink-0`}>
        {user ? (
          // User profile container with different layouts based on collapse state
          isSemi ? (
            // Semi collapsed state: avatar + logout button (vertical stack)
            <div className="flex flex-col items-center gap-2">
              <Avatar className="w-8 h-8">
                <AvatarImage src={user.profileImageUrl || ""} />
                <AvatarFallback className="bg-emerald text-charcoal">
                  <UserIcon className="h-4 w-4" />
                </AvatarFallback>
              </Avatar>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => (window.location.href = "/api/logout")}
                    className="text-muted-foreground hover:text-foreground p-2 w-10 h-10"
                    data-testid="button-logout"
                  >
                    <LogOut className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">
                  <p>Sign out {user.firstName && user.lastName
                    ? `${user.firstName} ${user.lastName}`
                    : user.email || "User"}</p>
                </TooltipContent>
              </Tooltip>
            </div>
          ) : (
            // Full expanded state: avatar + name with dropdown menu
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="w-full flex items-center gap-3 p-3 bg-muted rounded-lg hover:bg-muted/80 transition-colors cursor-pointer"
                  data-testid="user-menu-trigger"
                >
                  <Avatar className="w-8 h-8 flex-shrink-0">
                    <AvatarImage src={user.profileImageUrl || ""} />
                    <AvatarFallback className="bg-emerald text-charcoal">
                      <UserIcon className="h-4 w-4" />
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0 text-left">
                    <p className="text-sm font-medium text-foreground truncate">
                      {user.firstName && user.lastName
                        ? `${user.firstName} ${user.lastName}`
                        : user.email || "User"}
                    </p>
                    {user.email && (
                      <p className="text-xs text-muted-foreground truncate">
                        {user.email}
                      </p>
                    )}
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
                  onClick={() => (window.location.href = "/api/logout")}
                  className="cursor-pointer text-destructive focus:text-destructive"
                  data-testid="menu-item-logout"
                >
                  <LogOut className="h-4 w-4 mr-2" />
                  Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )
        ) : (
          // Login state
          isSemi ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  onClick={() => (window.location.href = getLoginUrl())}
                  className="w-full p-2 bg-card border border-border rounded-lg hover:border-emerald transition-colors flex items-center justify-center"
                  data-testid="button-google-login"
                >
                  <i className="fab fa-google text-emerald text-lg"></i>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                <p>Sign in with Google</p>
              </TooltipContent>
            </Tooltip>
          ) : (
            <Button
              onClick={() => (window.location.href = getLoginUrl())}
              className="w-full flex items-center gap-3 p-3 bg-card border border-border rounded-lg hover:border-emerald transition-colors"
              data-testid="button-google-login"
            >
              <i className="fab fa-google text-emerald"></i>
              <span className="font-medium">Sign in with Google</span>
            </Button>
          )
        )}
      </div>
    </div>
  );
}
