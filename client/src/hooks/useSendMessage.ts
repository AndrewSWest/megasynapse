import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { isUnauthorizedError } from "@/lib/authUtils";
import { getLoginUrl } from "@/lib/authEndpoints";

interface SendMessageParams {
  content: string;
  model?: string;
  conversationId: number | null;
  onConversationCreate?: (id: number) => void;
}

export const SEND_MESSAGE_MUTATION_KEY = ["send-message"];

// Optimistic messages use Date.now() as ID (e.g., 1732834591623)
// Server messages use PostgreSQL sequential IDs (e.g., 1, 2, 3, ...)
// This cutoff (Nov 2023) safely distinguishes between them
const OPTIMISTIC_ID_THRESHOLD = 1700000000000;

// Helper to check if a message ID is optimistic (client-generated)
export function isOptimisticMessageId(id: number | string): boolean {
  return typeof id === 'number' && id >= OPTIMISTIC_ID_THRESHOLD;
}

export function useSendMessage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const sendMessageMutation = useMutation({
    mutationKey: SEND_MESSAGE_MUTATION_KEY,
    mutationFn: async ({ content, model, conversationId, onConversationCreate }: SendMessageParams) => {
      let actualConversationId: number;
      let isNewConversation = false;
      
      if (!conversationId) {
        // Create new conversation first
        const convResponse = await apiRequest("POST", "/api/conversations", {
          title: content.slice(0, 50) + (content.length > 50 ? "..." : ""),
        });
        const newConversation = await convResponse.json();
        actualConversationId = newConversation.id;
        isNewConversation = true;
        
        // Add optimistic user message to cache IMMEDIATELY after creating conversation
        // This happens BEFORE onConversationCreate so the message is ready when ChatArea renders
        const optimisticMessage = {
          id: Date.now(),
          conversationId: actualConversationId,
          role: "user" as const,
          content,
          createdAt: new Date().toISOString(),
        };
        queryClient.setQueryData(
          ["/api/conversations", actualConversationId, "messages"],
          [optimisticMessage]
        );
        
        // Now notify parent - ChatArea will render with the optimistic message already in cache
        onConversationCreate?.(actualConversationId);
      } else {
        actualConversationId = conversationId;
      }
      
      // Send message to conversation - wrap in try/catch to handle errors for new conversations
      try {
        const response = await apiRequest("POST", `/api/conversations/${actualConversationId}/messages`, {
          role: "user",
          content,
          model,
        });
        return { ...await response.json(), conversationId: actualConversationId, isNewConversation };
      } catch (error) {
        // For new conversations, we need to pass the conversationId for proper cleanup
        // Attach the new conversation ID to the error for onError handler
        if (isNewConversation) {
          (error as any).newConversationId = actualConversationId;
        }
        throw error;
      }
    },
    onMutate: async ({ content, conversationId }) => {
      if (conversationId) {
        // For existing conversations, add optimistic message to cache
        const optimisticMessage = {
          id: Date.now(),
          conversationId,
          role: "user" as const,
          content,
          createdAt: new Date().toISOString(),
        };
        
        // Cancel any outgoing refetches
        await queryClient.cancelQueries({ queryKey: ["/api/conversations", conversationId, "messages"] });
        
        // Snapshot previous value for rollback
        const previousMessages = queryClient.getQueryData(["/api/conversations", conversationId, "messages"]);
        
        queryClient.setQueryData(
          ["/api/conversations", conversationId, "messages"],
          (old: any[]) => [...(old || []), optimisticMessage]
        );
        
        return { previousMessages, conversationId };
      }
      // For new conversations, optimistic message is added in mutationFn after conversation creation
      return { previousMessages: null, conversationId: null };
    },
    onSuccess: (data) => {
      // Replace optimistic message with real messages from server
      if (data.userMessage && data.assistantMessage) {
        queryClient.setQueryData(
          ["/api/conversations", data.conversationId, "messages"],
          (old: any[] = []) => {
            // Remove optimistic messages (client-generated IDs) and add real messages
            const withoutOptimistic = old.filter((m: any) => !isOptimisticMessageId(m.id));
            return [...withoutOptimistic, data.userMessage, data.assistantMessage];
          }
        );
      }
      
      // Invalidate conversations list (for new conversations or title updates)
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      
      // Handle document generation success
      if (data.generatedDocument) {
        toast({
          title: "Document Created",
          description: `${data.generatedDocument.title} has been created successfully`,
          variant: "default",
        });
        queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
      }
    },
    onError: (error, variables, context) => {
      // Rollback optimistic update on error for existing conversations
      if (context?.previousMessages && context?.conversationId) {
        queryClient.setQueryData(
          ["/api/conversations", context.conversationId, "messages"],
          context.previousMessages
        );
      }
      
      // For new conversations, clear the optimistic message we added in mutationFn
      const newConversationId = (error as any).newConversationId;
      if (newConversationId) {
        // Remove the messages cache entry for the new conversation to clear optimistic message
        queryClient.removeQueries({ queryKey: ["/api/conversations", newConversationId, "messages"] });
        // Also invalidate conversations list since the new conversation was created but message failed
        queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      }
      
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
      
      // Handle usage limit reached error (HTTP 402)
      // The apiRequest throws Error with format "${status}: ${text}"
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.startsWith('402:') || errorMessage.includes('USAGE_LIMIT_REACHED')) {
        // Invalidate usage data to trigger the banner and disable buttons
        // Don't show toast or redirect - let the UI handle it gracefully
        queryClient.invalidateQueries({ queryKey: ["/api/subscription/usage"] });
        return;
      }
      
      toast({
        title: "Error",
        description: "Failed to send message",
        variant: "destructive",
      });
    },
  });

  return {
    sendMessage: sendMessageMutation.mutate,
    isPending: sendMessageMutation.isPending,
  };
}
