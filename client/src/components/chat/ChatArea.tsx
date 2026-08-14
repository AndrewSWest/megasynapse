import { useState, useEffect, useRef } from "react";
import { useQuery, useIsMutating, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import MessageBubble from "./MessageBubble";
import { Send } from "lucide-react";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import ModelSelector from "./ModelSelector";
import { DEFAULT_MODEL, isValidModel, type AvailableModel } from "@shared/config";
import { conversationStarters } from "@/lib/chatConstants";
import { useSendMessage, SEND_MESSAGE_MUTATION_KEY } from "@/hooks/useSendMessage";
import { SyncStatusBadge } from "@/components/SyncStatusBadge";
import { SyncStatusBanner } from "@/components/SyncStatusBanner";
import { useUsageLimit } from "@/hooks/useUsageLimit";
import type { Message } from "@shared/schema";

interface ChatAreaProps {
  conversationId: number | null;
  onConversationCreate: (id: number) => void;
}

export default function ChatArea({ conversationId, onConversationCreate }: ChatAreaProps) {
  const [message, setMessage] = useState("");
  const [selectedModel, setSelectedModel] = useState<AvailableModel>(() => {
    // Load model preference from localStorage or default to DEFAULT_MODEL
    const saved = localStorage.getItem("selectedModel");
    return (saved && isValidModel(saved)) ? saved : DEFAULT_MODEL;
  });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  // Use shared message sending hook
  const { sendMessage, isPending } = useSendMessage();
  
  // Check usage limit status
  const { isLimitReached } = useUsageLimit();
  
  // Detect if ANY mutation is in progress that should show typing indicator
  const isSendingMessage = useIsMutating({ mutationKey: SEND_MESSAGE_MUTATION_KEY });
  const isGeneratingDocument = useIsMutating({ mutationKey: ["generate-document"] });
  const isTyping = isSendingMessage > 0 || isGeneratingDocument > 0;

  // Persist model selection to localStorage
  useEffect(() => {
    localStorage.setItem("selectedModel", selectedModel);
  }, [selectedModel]);

  // Fetch messages for current conversation
  const { data: messages = [], isLoading: messagesLoading } = useQuery<Message[]>({
    queryKey: ["/api/conversations", conversationId, "messages"],
    enabled: !!conversationId,
    retry: false,
  });
  
  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  // Handle textarea auto-resize
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 128) + 'px';
    }
  }, [message]);

  const handleSend = () => {
    const trimmedMessage = message.trim();
    if (!trimmedMessage || isPending) return;

    // Clear input immediately
    setMessage("");
    
    sendMessage({ 
      content: trimmedMessage, 
      model: selectedModel,
      conversationId,
      onConversationCreate,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleStarterClick = (starter: typeof conversationStarters[0]) => {
    const content = starter.title;
    
    // Automatically send the message instead of just setting it
    if (!isPending && !isLimitReached) {
      sendMessage({ 
        content, 
        model: selectedModel,
        conversationId,
        onConversationCreate,
      });
    }
  };

  const conversations = queryClient.getQueryData(["/api/conversations"]) as any[] | undefined;
  const currentConversation = conversationId && conversations
    ? conversations.find((c: any) => c.id === conversationId)
    : null;

  return (
    <div className="h-full flex flex-col bg-background" data-testid="chat-area">
      {/* Chat Header */}
      <div className="bg-card border-b border-border p-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-inter-tight font-bold text-lg">
              {currentConversation?.title || "New Conversation"}
            </h2>
            <p className="text-sm text-muted-foreground">
              AI Assistant for Startup Success
            </p>
          </div>
          <div className="flex items-center gap-2">
            <SyncStatusBadge />
            <ModelSelector
              selectedModel={selectedModel}
              onModelChange={setSelectedModel}
              disabled={isPending}
            />
          </div>
        </div>
      </div>

      {/* Messages Container */}
      <ScrollArea className="flex-1 p-4">
        <SyncStatusBanner />
        {!conversationId && messages.length === 0 ? (
          /* Conversation Starters */
          <div className="max-w-2xl mx-auto text-center py-12" data-testid="conversation-starters">
            <h3 className="font-inter-tight font-bold text-2xl mb-6">
              How can I help with your startup today?
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {conversationStarters.map((starter, index) => (
                <Button
                  key={index}
                  variant="outline"
                  onClick={() => handleStarterClick(starter)}
                  className="p-4 h-auto bg-card border border-border rounded-lg hover:border-emerald transition-colors text-left flex flex-col items-start gap-2 whitespace-normal"
                  data-testid={`starter-${index}`}
                >
                  <h4 className="font-semibold flex items-center gap-2">
                    <span>{starter.icon}</span>
                    {starter.title}
                  </h4>
                  <p className="text-sm text-muted-foreground break-words whitespace-normal leading-relaxed">
                    {starter.description}
                  </p>
                </Button>
              ))}
            </div>
          </div>
        ) : (
          /* Chat Messages */
          <div className="space-y-4" data-testid="chat-messages">
            {messagesLoading ? (
              <div className="space-y-4">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="flex gap-3 animate-pulse">
                    <div className="w-8 h-8 bg-muted rounded-full"></div>
                    <div className="flex-1 space-y-2">
                      <div className="h-4 bg-muted rounded w-3/4"></div>
                      <div className="h-4 bg-muted rounded w-1/2"></div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>
                {messages.map((msg) => (
                  <MessageBubble key={msg.id} message={msg} />
                ))}
              </>
            )}

            {/* Typing Indicator */}
            {isTyping && (
              <div className="flex justify-start">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 bg-emerald rounded-full flex items-center justify-center flex-shrink-0">
                    <i className="fas fa-robot text-charcoal text-sm"></i>
                  </div>
                  <div className="bg-card border border-border p-4 rounded-2xl rounded-bl-md">
                    <div className="flex space-x-1">
                      <div className="w-2 h-2 bg-muted-foreground rounded-full animate-pulse"></div>
                      <div className="w-2 h-2 bg-muted-foreground rounded-full animate-pulse delay-200"></div>
                      <div className="w-2 h-2 bg-muted-foreground rounded-full animate-pulse delay-400"></div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        )}
      </ScrollArea>

      {/* Chat Input */}
      <div className="bg-card border-t border-border p-4">
        <div className="max-w-4xl mx-auto">
          <div className="relative">
            <Textarea
              ref={textareaRef}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask me anything about your startup..."
              className="w-full bg-input border border-border rounded-xl p-4 pr-12 resize-none focus:outline-none focus:ring-2 focus:ring-emerald text-foreground placeholder-muted-foreground min-h-[60px] max-h-40 overflow-y-auto conversation-scrollbar"
              rows={2}
              data-testid="input-message"
            />
            <Button
              onClick={handleSend}
              disabled={!message.trim() || isPending || isLimitReached}
              className="absolute right-3 bottom-3 bg-emerald text-charcoal p-2 rounded-lg hover:bg-emerald/90 transition-colors disabled:bg-emerald-disabled disabled:text-slate disabled:cursor-not-allowed"
              size="sm"
              data-testid="button-send-message"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
          <div className="flex items-center justify-between mt-2 text-xs text-muted-foreground">
            <span>Press Enter to send, Shift + Enter for new line</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <span data-testid="text-token-count" className="cursor-help">
                  {message.length > 0 ? Math.ceil(message.length / 4) : 0}
                </span>
              </TooltipTrigger>
              <TooltipContent>tokens</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>
    </div>
  );
}
