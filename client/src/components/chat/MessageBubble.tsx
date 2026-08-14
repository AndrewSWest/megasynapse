import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Copy, RotateCcw, Edit, User, Bot } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import type { Message } from "@shared/schema";
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MessageBubbleProps {
  message: Message;
}

export default function MessageBubble({ message }: MessageBubbleProps) {
  const { toast } = useToast();
  const [isEditing, setIsEditing] = useState(false);

  const formatTime = (date: Date) => {
    return new Date(date).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      toast({
        title: "Copied to clipboard",
        description: "Message content has been copied",
      });
    } catch (error) {
      toast({
        title: "Failed to copy",
        description: "Could not copy message to clipboard",
        variant: "destructive",
      });
    }
  };

  const handleRegenerate = () => {
    // TODO: Implement regenerate functionality
    toast({
      title: "Regenerate",
      description: "This feature will be implemented soon",
    });
  };

  const handleEdit = () => {
    // TODO: Implement edit functionality
    setIsEditing(!isEditing);
    toast({
      title: "Edit",
      description: "This feature will be implemented soon",
    });
  };

  if (message.role === "user") {
    return (
      <div className="flex justify-end mb-4" data-testid={`message-user-${message.id}`}>
        <div className="max-w-3xl">
          <div className="bg-emerald text-charcoal p-4 rounded-2xl rounded-br-md">
            <p className="font-inter whitespace-pre-wrap">{message.content}</p>
          </div>
          <div className="flex items-center justify-end gap-2 mt-2">
            <span className="text-xs text-muted-foreground">
              {formatTime(new Date(message.createdAt!))}
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleEdit}
                  className="text-muted-foreground hover:text-foreground text-xs p-1 h-auto"
                  data-testid={`button-edit-${message.id}`}
                >
                  <Edit className="h-3 w-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Edit message</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>
    );
  }

  if (message.role === "assistant") {
    return (
      <div className="flex justify-start mb-4" data-testid={`message-assistant-${message.id}`}>
        <div className="max-w-3xl">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 bg-emerald rounded-full flex items-center justify-center flex-shrink-0 mt-1">
              <Bot className="h-4 w-4 text-charcoal" />
            </div>
            <div className="bg-card border border-border p-4 rounded-2xl rounded-bl-md flex-1">
              <div className="prose prose-sm max-w-none dark:prose-invert prose-headings:font-inter-tight prose-headings:text-foreground prose-p:font-inter prose-p:text-foreground prose-strong:text-foreground prose-code:bg-muted prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-code:text-sm">
                <ReactMarkdown 
                  remarkPlugins={[remarkGfm]}
                  components={{
                    a: ({ node, ...props }) => (
                      <a {...props} target="_blank" rel="noopener noreferrer" />
                    ),
                  }}
                >
                  {message.content}
                </ReactMarkdown>
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between mt-2 ml-11">
            <span className="text-xs text-muted-foreground">
              {formatTime(new Date(message.createdAt!))}
            </span>
            <div className="flex items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleCopy}
                    className="text-muted-foreground hover:text-foreground text-xs p-1 h-auto"
                    data-testid={`button-copy-${message.id}`}
                  >
                    <Copy className="h-3 w-3" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Copy message</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleRegenerate}
                    className="text-muted-foreground hover:text-foreground text-xs p-1 h-auto"
                    data-testid={`button-regenerate-${message.id}`}
                  >
                    <RotateCcw className="h-3 w-3" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Regenerate response</TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // System messages (like conversation summaries)
  return (
    <div className="flex justify-center mb-4" data-testid={`message-system-${message.id}`}>
      <div className="max-w-2xl bg-muted border border-border p-3 rounded-lg text-center">
        <div className="prose prose-sm max-w-none prose-p:text-muted-foreground prose-p:font-inter prose-p:text-sm prose-p:text-center">
          <ReactMarkdown 
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ node, ...props }) => (
                <a {...props} target="_blank" rel="noopener noreferrer" />
              ),
            }}
          >
            {message.content}
          </ReactMarkdown>
        </div>
        <span className="text-xs text-muted-foreground">
          {formatTime(new Date(message.createdAt!))}
        </span>
      </div>
    </div>
  );
}
