import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { openGoogleAuthPopup } from "@/lib/googleAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { apiRequest } from "@/lib/queryClient";
import { isUnauthorizedError } from "@/lib/authUtils";
import { formatTokenCount } from "@/lib/utils";
import { Plus, Link as LinkIcon, Lightbulb, Sparkles, LogOut, Check, X, Folder, FileText, ChevronRight, Home, PenSquare, FileEdit, Unlink, Trash2, Loader2, Upload } from "lucide-react";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { getDocumentPrompt } from "@/lib/documentPrompts";
import { DEFAULT_MODEL, isValidModel } from "@shared/config";
import { useSendMessage, isOptimisticMessageId } from "@/hooks/useSendMessage";
import { useUsageLimit } from "@/hooks/useUsageLimit";
import { buildDocumentGenerationPrompt } from "@shared/documentMessages";
import { DOCUMENT_TYPES } from "@shared/documentTypes";
import { getLoginUrl } from "@/lib/authEndpoints";
import type { Document, Message } from "@shared/schema";

interface DocumentSidebarProps {
  conversationId: number | null;
  onConversationCreate: (id: number) => void;
}

type DocumentState = "linked" | "upload_failed" | "generating" | "uploading" | "not_generated";

function getDocumentState(
  document: Document, 
  isGenerating: boolean = false, 
  isUploading: boolean = false
): DocumentState {
  // Check for active processing states first
  if (isGenerating) {
    return "generating";
  }
  
  if (isUploading) {
    return "uploading";
  }
  
  // Check if document has upload_failed status
  if (document.status === "upload_failed") {
    return "upload_failed";
  }
  
  // Check if document has "generated" status (content exists but not uploaded)
  // This is also effectively upload_failed - user can retry
  if (document.status === "generated") {
    return "upload_failed";
  }
  
  // Fallback: Check if document has content but no Google Doc link
  // (for documents created before proper status tracking was added)
  if (document.content && document.content.length > 0 && !document.googleDocUrl) {
    return "upload_failed";
  }
  
  // Check if document is linked to Google Drive
  if (document.googleDocUrl && document.googleDocId) {
    return "linked";
  }
  
  return "not_generated";
}

function getStatusIndicator(state: DocumentState) {
  switch (state) {
    case "linked":
      return {
        color: "bg-green-500",
        label: "Linked",
        icon: null,
      };
    case "upload_failed":
      return {
        color: "bg-yellow-500",
        label: "Upload Failed",
        icon: null,
      };
    case "generating":
      return {
        color: "bg-blue-500",
        label: "Generating",
        icon: <Loader2 className="w-2 h-2 animate-spin text-white" />,
      };
    case "uploading":
      return {
        color: "bg-blue-500",
        label: "Uploading",
        icon: <Loader2 className="w-2 h-2 animate-spin text-white" />,
      };
    case "not_generated":
      return {
        color: "bg-slate-400",
        label: "Not Generated",
        icon: null,
      };
  }
}

interface GoogleDocListItem {
  id: string;
  name: string;
  url: string;
  modifiedTime?: string;
  isFolder: boolean;
  mimeType?: string;
}

interface FolderBreadcrumb {
  id: string;
  name: string;
}

export default function DocumentSidebar({ conversationId, onConversationCreate }: DocumentSidebarProps) {
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkingDocType, setLinkingDocType] = useState("");
  const [googleDocUrl, setGoogleDocUrl] = useState("");
  const [browseDialogOpen, setBrowseDialogOpen] = useState(false);
  const [currentFolderId, setCurrentFolderId] = useState<string | undefined>(undefined);
  const [folderPath, setFolderPath] = useState<FolderBreadcrumb[]>([]);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [documentToDelete, setDocumentToDelete] = useState<Document | null>(null);
  const [generatingDocType, setGeneratingDocType] = useState<string | null>(null);
  const [uploadingDocId, setUploadingDocId] = useState<number | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  
  // Use shared message sending hook
  const { sendMessage } = useSendMessage();
  
  // Check usage limit status
  const { isLimitReached } = useUsageLimit();

  // Fetch user documents
  const { data: documents = [], isLoading } = useQuery<Document[]>({
    queryKey: ["/api/documents"],
    retry: false,
  });

  // Fetch messages for current conversation
  const { data: messages = [] } = useQuery<Message[]>({
    queryKey: ["/api/conversations", conversationId, "messages"],
    enabled: !!conversationId,
    retry: false,
  });

  // Fetch Google Docs when browse dialog is open
  const { data: googleDocs = [], isLoading: isLoadingGoogleDocs } = useQuery<GoogleDocListItem[]>({
    queryKey: ["/api/google-drive/documents", currentFolderId],
    queryFn: async () => {
      const url = currentFolderId 
        ? `/api/google-drive/documents?folderId=${currentFolderId}`
        : "/api/google-drive/documents";
      const response = await fetch(url, { credentials: 'include' });
      if (!response.ok) throw new Error('Failed to fetch');
      return response.json();
    },
    enabled: browseDialogOpen && !!user?.googleAccessToken,
    retry: false,
  });

  // Generate document mutation
  const generateDocumentMutation = useMutation({
    mutationKey: ["generate-document"],
    mutationFn: async ({ type }: { type: string }) => {
      // Guard: conversationId must exist for document generation
      if (!conversationId) {
        throw new Error("Cannot generate document without an active conversation");
      }
      setGeneratingDocType(type); // Track which document is being generated
      const response = await apiRequest("POST", "/api/documents/generate", {
        type,
        conversationId,
      });
      return response.json();
    },
    onMutate: async ({ type }) => {
      // Guard: conversationId must exist
      if (!conversationId) {
        return { previousMessages: null };
      }
      
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ["/api/conversations", conversationId, "messages"] });
      
      // Snapshot the previous value BEFORE adding optimistic update
      const previousMessages = queryClient.getQueryData(["/api/conversations", conversationId, "messages"]);
      
      // Add optimistic user message
      const existingDoc = documents.find((d: Document) => d.type === type);
      const isAmending = !!existingDoc;
      const documentTitle = DOCUMENT_TYPES.find(d => d.type === type)?.title || type;
      
      const optimisticMessage = {
        id: Date.now(),
        conversationId,
        role: 'user' as const,
        content: buildDocumentGenerationPrompt(type, isAmending, documentTitle),
        createdAt: new Date().toISOString(),
      };
      
      queryClient.setQueryData(
        ["/api/conversations", conversationId, "messages"],
        (old: any[] = []) => [...old, optimisticMessage]
      );
      
      return { previousMessages };
    },
    onSuccess: (data) => {
      setGeneratingDocType(null); // Clear generating state
      
      // Replace optimistic message with real server messages
      // Filter out optimistic messages (client-generated IDs)
      const reconcileMessages = (old: any[] = []) => {
        const withoutOptimistic = old.filter((m: any) => !isOptimisticMessageId(m.id));
        // Add the real user message and assistant message from server
        const newMessages = [...withoutOptimistic];
        if (data.userMessage) {
          newMessages.push(data.userMessage);
        }
        if (data.message) {
          newMessages.push(data.message);
        }
        if (data.completionMessage) {
          newMessages.push(data.completionMessage);
        }
        return newMessages;
      };
      
      queryClient.setQueryData(
        ["/api/conversations", conversationId, "messages"],
        reconcileMessages
      );
      
      // Also invalidate to ensure future refetches use canonical server data
      queryClient.invalidateQueries({ 
        queryKey: ["/api/conversations", conversationId, "messages"],
        refetchType: 'none' // Don't refetch now, just mark stale for next access
      });
      
      // Check if AI needs more information
      if (data.needsMoreInfo) {
        toast({
          title: "More information needed",
          description: "I've asked some questions in the chat to help create a better document",
        });
        return;
      }

      // Document was generated successfully
      queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
      toast({
        title: data.isAmending ? "Document amended" : "Document generated",
        description: `${DOCUMENT_TYPES.find((d: { type: string }) => d.type === data.document.type)?.title} has been ${data.isAmending ? "updated" : "created"} successfully`,
      });
    },
    onError: (error, variables, context) => {
      setGeneratingDocType(null); // Clear generating state
      
      // Rollback optimistic updates on error
      if (context?.previousMessages) {
        queryClient.setQueryData(
          ["/api/conversations", conversationId, "messages"],
          context.previousMessages
        );
      }
      
      // Invalidate to ensure messages cache is refreshed from server
      if (conversationId) {
        queryClient.invalidateQueries({ 
          queryKey: ["/api/conversations", conversationId, "messages"]
        });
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
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.startsWith('402:') || errorMessage.includes('USAGE_LIMIT_REACHED')) {
        // Invalidate usage data to trigger the banner and disable buttons
        queryClient.invalidateQueries({ queryKey: ["/api/subscription/usage"] });
        return;
      }
      
      // Check if it's a Google auth expiration error
      if (error.message.includes("Google Drive authentication expired") || error.message.includes("GOOGLE_AUTH_EXPIRED")) {
        // Refresh user data to update the UI immediately
        queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
        toast({
          title: "Google Drive Disconnected",
          description: "Your Google Drive connection has expired. Please reconnect to continue generating documents.",
          variant: "destructive",
        });
        return;
      }
      
      // Check if it's a content generation error
      if (error.message.includes("Document content generation failed")) {
        toast({
          title: "Content Generation Error",
          description: "Document content generation failed - no content was generated. Please try again.",
          variant: "destructive",
        });
        return;
      }
      
      toast({
        title: "Error",
        description: "Failed to generate document",
        variant: "destructive",
      });
    },
  });

  // Link document mutation
  const linkDocumentMutation = useMutation({
    mutationFn: async ({ type, googleDocUrl }: { type: string; googleDocUrl: string }) => {
      const response = await apiRequest("POST", "/api/documents/link", {
        type,
        googleDocUrl,
      });
      return response.json();
    },
    onSuccess: (data) => {
      // Check if document needs access permissions
      if (data.needsAccess) {
        toast({
          title: "Share Required",
          description: data.message,
          className: "bg-green-500 text-black border-green-600",
        });
        return;
      }
      
      queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
      setLinkDialogOpen(false);
      setGoogleDocUrl("");
      setLinkingDocType("");
      toast({
        title: "Document linked",
        description: "Google Doc has been linked successfully",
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
      
      // Check if it's a Google auth expiration error
      if (error.message.includes("Google Drive authentication expired") || error.message.includes("GOOGLE_AUTH_EXPIRED")) {
        // Refresh user data to update the UI immediately
        queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
        toast({
          title: "Google Drive Disconnected",
          description: "Your Google Drive connection has expired. Please reconnect to continue.",
          variant: "destructive",
        });
        return;
      }
      
      // Check if it's an insufficient scope error - automatically reconnect
      if (error.message.includes("Google Drive permissions need to be updated") || error.message.includes("GOOGLE_INSUFFICIENT_SCOPE")) {
        toast({
          title: "Updating Permissions",
          description: "Reconnecting Google Drive with updated permissions...",
        });
        
        // Automatically trigger reconnection
        setIsConnectingGoogle(true);
        openGoogleAuthPopup().then(async (result) => {
          setIsConnectingGoogle(false);
          if (result.success) {
            await queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
            await queryClient.invalidateQueries({ queryKey: ['/api/documents'] });
            toast({
              title: "Permissions Updated",
              description: "Google Drive reconnected successfully. Please try again.",
            });
          } else {
            toast({
              title: "Reconnection Failed",
              description: result.error || "Failed to update Google Drive permissions",
              variant: "destructive",
            });
          }
        });
        return;
      }
      
      toast({
        title: "Error",
        description: error.message || "Failed to link document. Please check the URL.",
        variant: "destructive",
      });
    },
  });

  // Unlink document mutation
  const unlinkDocumentMutation = useMutation({
    mutationFn: async ({ id }: { id: number }) => {
      const response = await apiRequest("DELETE", `/api/documents/${id}/unlink`, {});
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
      toast({
        title: "Document unlinked",
        description: "Document has been unlinked successfully",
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
        description: "Failed to unlink document",
        variant: "destructive",
      });
    },
  });

  // Disconnect Google Drive mutation
  const disconnectGoogleMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/auth/google/disconnect", {});
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
      toast({
        title: "Google Drive Disconnected",
        description: "You can reconnect anytime to access your documents",
      });
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: error.message || "Failed to disconnect Google Drive",
        variant: "destructive",
      });
    },
  });

  // Delete document mutation
  const deleteDocumentMutation = useMutation({
    mutationFn: async ({ id }: { id: number }) => {
      const response = await apiRequest("DELETE", `/api/documents/${id}/delete`, {});
      return response.json();
    },
    onSuccess: (data: { success: boolean; driveDeleteFailed?: boolean; message?: string }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
      setDeleteDialogOpen(false);
      setDocumentToDelete(null);
      
      // Show different toast based on Drive deletion status
      if (data.driveDeleteFailed && data.message) {
        // Partial success - local deletion succeeded but Drive deletion failed
        toast({
          title: "Document deleted locally",
          description: data.message,
          className: "bg-yellow-500 dark:bg-yellow-600 text-black border-yellow-600 dark:border-yellow-700",
        });
      } else {
        // Full success - both local and Drive deletion succeeded
        toast({
          title: "Document deleted",
          description: "Document has been permanently deleted from Google Drive and this app",
        });
      }
    },
    onError: (error) => {
      // Only treat actual authentication errors as logout
      // Drive-specific auth errors are now handled gracefully by the backend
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
        description: "Failed to delete document",
        variant: "destructive",
      });
    },
  });

  // Retry upload mutation - for documents with content but no Google Doc
  const retryUploadMutation = useMutation({
    mutationFn: async ({ id }: { id: number }) => {
      setUploadingDocId(id); // Track which document is being uploaded
      const response = await apiRequest("POST", `/api/documents/${id}/retry-upload`, {});
      return response.json();
    },
    onSuccess: (data) => {
      setUploadingDocId(null); // Clear uploading state
      queryClient.invalidateQueries({ queryKey: ["/api/documents"] });
      toast({
        title: "Document uploaded",
        description: "Document has been successfully uploaded to Google Drive",
      });
    },
    onError: (error) => {
      setUploadingDocId(null); // Clear uploading state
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
      
      // Check if it's a Google auth expiration error
      if (error.message.includes("Google Drive authentication expired") || error.message.includes("GOOGLE_AUTH_EXPIRED")) {
        queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
        toast({
          title: "Google Drive Disconnected",
          description: "Your Google Drive connection has expired. Please reconnect to retry upload.",
          variant: "destructive",
        });
        return;
      }
      
      toast({
        title: "Upload Failed",
        description: error.message || "Failed to upload document to Google Drive",
        variant: "destructive",
      });
    },
  });

  const getDocumentByType = (type: string) => {
    return documents.find(doc => doc.type === type);
  };

  const handleGoogleAuth = async (): Promise<boolean> => {
    if (user?.googleAccessToken) {
      return true;
    }

    setIsConnectingGoogle(true);
    try {
      const result = await openGoogleAuthPopup();
      if (result.success) {
        // Refresh user data to get the new token
        await queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
        // Refresh documents list to show connected state
        await queryClient.invalidateQueries({ queryKey: ['/api/documents'] });
        
        // Poll for sync status to show appropriate toast
        // Give background sync a couple seconds to complete
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        try {
          const response = await apiRequest("GET", "/api/auth/google/sync-status", {});
          const syncStatus = await response.json();
          
          // Show persistent error if exists
          if (syncStatus.hasPersistentError) {
            toast({
              title: "Google Drive Connected",
              description: "Connected, but sync is experiencing issues. Your documents may not be up to date.",
              variant: "destructive",
            });
          } else {
            // Success toast
            toast({
              title: "Google Drive Connected",
              description: "You can now generate documents to your Google Drive",
            });
          }
        } catch (syncError) {
          // Fallback if sync status check fails - still connected
          toast({
            title: "Google Drive Connected",
            description: "You can now generate documents to your Google Drive",
          });
        }
        
        return true;
      } else {
        toast({
          title: "Connection Failed",
          description: result.error || "Failed to connect Google Drive",
          variant: "destructive",
        });
        return false;
      }
    } catch (error) {
      toast({
        title: "Connection Error",
        description: "An error occurred while connecting to Google Drive",
        variant: "destructive",
      });
      return false;
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleGenerate = async (type: string) => {
    const existingDoc = documents.find((d: Document) => d.type === type);
    const isAmending = !!existingDoc;
    const documentTitle = DOCUMENT_TYPES.find(d => d.type === type)?.title || type;

    // If no conversation or conversation is empty, send the prompt to start gathering information
    if (!conversationId || messages.length === 0) {
      const prompt = getDocumentPrompt(documentTitle, isAmending);
      
      // Get the selected model from localStorage (same as ChatArea)
      const saved = localStorage.getItem("selectedModel");
      const selectedModel = (saved && isValidModel(saved)) ? saved : DEFAULT_MODEL;
      
      // Use the shared sendMessage function - it handles conversation creation and typing indicator
      sendMessage({
        content: prompt,
        model: selectedModel,
        conversationId,
        onConversationCreate: (newId) => {
          onConversationCreate(newId);
          // Update the title for the new conversation
          apiRequest("PATCH", `/api/conversations/${newId}`, {
            title: `${documentTitle} Discussion`,
          }).catch(() => {
            // Silent fail for title update
          });
        },
      });
      return;
    }

    // Check/request Google Drive connection first
    const hasGoogleAuth = await handleGoogleAuth();
    if (hasGoogleAuth) {
      // Optimistic user message is added in onMutate for proper rollback on error
      generateDocumentMutation.mutate({ type });
    }
  };

  const handleLink = (type: string) => {
    setLinkingDocType(type);
    setLinkDialogOpen(true);
  };

  const handleLinkSubmit = async () => {
    if (!googleDocUrl.trim()) {
      toast({
        title: "Invalid URL",
        description: "Please enter a valid Google Docs URL",
        variant: "destructive",
      });
      return;
    }

    // Check/request Google Drive connection
    const hasGoogleAuth = await handleGoogleAuth();
    if (hasGoogleAuth) {
      linkDocumentMutation.mutate({
        type: linkingDocType,
        googleDocUrl: googleDocUrl.trim(),
      });
    }
  };

  const handleBrowse = async () => {
    // Check/request Google Drive connection
    const hasGoogleAuth = await handleGoogleAuth();
    if (hasGoogleAuth) {
      setBrowseDialogOpen(true);
    }
  };

  const handleSelectDocument = (doc: GoogleDocListItem) => {
    // Auto-fill the URL and close browse dialog
    setGoogleDocUrl(doc.url);
    setBrowseDialogOpen(false);
    // Reset folder navigation
    setCurrentFolderId(undefined);
    setFolderPath([]);
  };

  const handleNavigateToFolder = (folder: GoogleDocListItem) => {
    setCurrentFolderId(folder.id);
    setFolderPath([...folderPath, { id: folder.id, name: folder.name }]);
  };

  const handleNavigateToRoot = () => {
    setCurrentFolderId(undefined);
    setFolderPath([]);
  };

  const handleNavigateToBreadcrumb = (index: number) => {
    if (index === -1) {
      handleNavigateToRoot();
    } else {
      const folder = folderPath[index];
      setCurrentFolderId(folder.id);
      setFolderPath(folderPath.slice(0, index + 1));
    }
  };

  const handleCloseBrowse = () => {
    setBrowseDialogOpen(false);
    setCurrentFolderId(undefined);
    setFolderPath([]);
  };

  const getSuggestedDocuments = (): string[] => {
    // Only show suggestions when AI specifically mentions documents
    // For now, return empty array - suggestions will be added when AI recommends them
    return [];
  };

  const suggestedDocs = getSuggestedDocuments();

  return (
    <div className="w-full h-full bg-card border-l border-border flex flex-col" data-testid="document-sidebar">
      {/* Documents Header */}
      <div className="p-4 border-b border-border">
        <h3 className="font-inter-tight font-bold text-lg mb-2">Startup Documents</h3>
        <p className="text-sm text-muted-foreground mb-3">
          Generate and manage your essential startup documents
        </p>

        {/* Google Drive Connection Status */}
        {!user?.googleAccessToken ? (
          <div className="bg-muted border border-border rounded-lg p-3">
            <p className="text-sm text-muted-foreground mb-2">
              Connect Google Drive to generate documents
            </p>
            <Button 
              size="sm" 
              onClick={handleGoogleAuth}
              disabled={isConnectingGoogle}
              className="w-full bg-muted border border-border text-emerald hover:bg-muted/80 font-medium"
            >
              {isConnectingGoogle ? 'Connecting...' : 'Connect Google Drive'}
            </Button>
          </div>
        ) : (
          <div className="bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800 rounded-lg p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 text-green-800 dark:text-green-200" />
                <p className="text-sm text-green-800 dark:text-green-200">
                  Google Drive connected
                </p>
              </div>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => disconnectGoogleMutation.mutate()}
                disabled={disconnectGoogleMutation.isPending}
                className="h-7 w-7 text-green-800 dark:text-green-200 hover:bg-green-100 dark:hover:bg-green-900/30"
                data-testid="button-disconnect-google"
              >
                <LogOut className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="px-4 pt-4 pb-2 border-b border-border">
        <div className="flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                disabled={!user?.googleAccessToken || isLimitReached}
                className="flex-1 bg-emerald text-charcoal hover:bg-emerald/90 disabled:bg-emerald-disabled disabled:text-slate disabled:cursor-not-allowed"
                data-testid="button-generate-dropdown"
              >
                <PenSquare className="w-4 h-4 mr-2" />
                Generate
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-64 max-h-96 overflow-y-auto">
              {DOCUMENT_TYPES.map((docType) => (
                <DropdownMenuItem
                  key={docType.type}
                  onClick={() => handleGenerate(docType.type)}
                  data-testid={`dropdown-generate-${docType.type}`}
                  className="cursor-pointer"
                >
                  <div className="flex flex-col">
                    <span className="font-medium">{docType.title}</span>
                    <span className="text-xs text-muted-foreground">{docType.description}</span>
                  </div>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            onClick={() => {
              setLinkingDocType("");
              setLinkDialogOpen(true);
            }}
            disabled={!user?.googleAccessToken}
            variant="outline"
            className="flex-1 border-emerald text-emerald hover:bg-emerald/10"
            data-testid="button-link-document"
          >
            <Plus className="w-4 h-4 mr-2" />
            Link
          </Button>
        </div>
      </div>

      {/* Documents List */}
      <div className="flex-1 overflow-y-auto p-4 conversation-scrollbar">
        {isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="bg-muted border border-border rounded-lg p-4 animate-pulse">
                <div className="h-4 bg-muted-foreground/20 rounded mb-2 w-3/4"></div>
                <div className="h-3 bg-muted-foreground/20 rounded w-1/2 mb-3"></div>
                <div className="flex gap-2">
                  <div className="flex-1 h-8 bg-muted-foreground/20 rounded"></div>
                  <div className="w-8 h-8 bg-muted-foreground/20 rounded"></div>
                  <div className="w-8 h-8 bg-muted-foreground/20 rounded"></div>
                </div>
              </div>
            ))}
          </div>
        ) : documents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <FileText className="w-12 h-12 text-muted-foreground mb-3" />
            <h4 className="font-medium text-foreground mb-1">No documents yet</h4>
            <p className="text-sm text-muted-foreground max-w-xs">
              Generate or link a document to get started
            </p>
          </div>
        ) : (
          <div className="space-y-3 pb-4">
            {documents.map((document) => {
              const docType = DOCUMENT_TYPES.find(dt => dt.type === document.type);
              const docTypeName = docType?.title || document.type;
              
              // Check if this document is currently being processed
              const isGenerating = generateDocumentMutation.isPending && generatingDocType === document.type;
              const isUploading = retryUploadMutation.isPending && uploadingDocId === document.id;
              
              const documentState = getDocumentState(document, isGenerating, isUploading);
              const statusInfo = getStatusIndicator(documentState);

              return (
                <div
                  key={document.id}
                  className="bg-muted border border-border rounded-lg p-4 transition-all duration-200 hover:bg-muted/80"
                  data-testid={`document-item-${document.id}`}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        {/* Status indicator dot */}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <div className="flex items-center justify-center w-4 h-4 rounded-full bg-transparent">
                              {statusInfo.icon ? (
                                statusInfo.icon
                              ) : (
                                <div className={`w-2 h-2 rounded-full ${statusInfo.color}`}></div>
                              )}
                            </div>
                          </TooltipTrigger>
                          <TooltipContent>{statusInfo.label}</TooltipContent>
                        </Tooltip>
                        
                        {document.googleDocUrl && user?.googleAccessToken ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <h4 
                                className="font-space-grotesk font-medium text-sm cursor-pointer hover:underline text-blue-600 dark:text-blue-400 truncate flex-1"
                                onClick={() => window.open(document.googleDocUrl!, '_blank')}
                                onMouseDown={(e) => {
                                  if (e.button === 1) {
                                    e.preventDefault();
                                  }
                                }}
                                onAuxClick={(e) => {
                                  if (e.button === 1 && document.googleDocUrl) {
                                    e.preventDefault();
                                    window.open(document.googleDocUrl, '_blank');
                                  }
                                }}
                                data-testid={`link-document-${document.id}`}
                              >
                                {document.title}
                              </h4>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>Open {document.title} in Google Docs</p>
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          <h4 className="font-space-grotesk font-medium text-sm truncate flex-1">
                            {document.title}
                          </h4>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 ml-6">
                        {docTypeName}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 ml-2">
                      {document.tokenCount && document.tokenCount > 0 && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="text-xs bg-emerald text-charcoal px-2 py-1 rounded font-space-grotesk whitespace-nowrap cursor-help">
                              {formatTokenCount(document.tokenCount)}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>tokens</TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {documentState === "upload_failed" ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            onClick={() => retryUploadMutation.mutate({ id: document.id })}
                            disabled={retryUploadMutation.isPending || !user?.googleAccessToken}
                            size="sm"
                            className="flex-1 bg-yellow-500 text-charcoal hover:bg-yellow-600 disabled:bg-yellow-300 disabled:text-slate"
                            data-testid={`button-retry-upload-${document.id}`}
                          >
                            <Upload className="w-3 h-3 mr-1" />
                            Retry Upload
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Upload to Google Drive</TooltipContent>
                      </Tooltip>
                    ) : (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            onClick={() => handleGenerate(document.type)}
                            disabled={generateDocumentMutation.isPending || !user?.googleAccessToken || isLimitReached}
                            size="sm"
                            className="flex-1 bg-emerald text-charcoal hover:bg-emerald/90 disabled:bg-emerald-disabled disabled:text-slate"
                            data-testid={`button-amend-${document.id}`}
                          >
                            <FileEdit className="w-3 h-3 mr-1" />
                            Amend
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Update with new insights</TooltipContent>
                      </Tooltip>
                    )}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          onClick={() => unlinkDocumentMutation.mutate({ id: document.id })}
                          disabled={unlinkDocumentMutation.isPending}
                          size="sm"
                          variant="outline"
                          className="border-border hover:border-orange-500 hover:text-orange-500"
                          data-testid={`button-unlink-${document.id}`}
                        >
                          <Unlink className="w-3 h-3" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Unlink document</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          onClick={() => {
                            setDocumentToDelete(document);
                            setDeleteDialogOpen(true);
                          }}
                          disabled={deleteDocumentMutation.isPending}
                          size="sm"
                          variant="outline"
                          className="border-border hover:border-red-500 hover:text-red-500"
                          data-testid={`button-delete-${document.id}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Delete permanently</TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Link Document Dialog */}
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Link Google Document</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {!linkingDocType ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Select a document type to link
                </p>
                <div className="grid grid-cols-1 gap-2 max-h-96 overflow-y-auto">
                  {DOCUMENT_TYPES.map((docType) => (
                    <Button
                      key={docType.type}
                      onClick={() => setLinkingDocType(docType.type)}
                      variant="outline"
                      className="justify-start text-left h-auto py-3"
                      data-testid={`select-doc-type-${docType.type}`}
                    >
                      <div className="flex flex-col">
                        <span className="font-medium">{docType.title}</span>
                        <span className="text-xs text-muted-foreground">{docType.description}</span>
                      </div>
                    </Button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Paste the URL of your Google Doc to link it as your{" "}
                  {DOCUMENT_TYPES.find(d => d.type === linkingDocType)?.title}.
                </p>
                <div className="flex gap-2">
                  <Input
                    value={googleDocUrl}
                    onChange={(e) => setGoogleDocUrl(e.target.value)}
                    placeholder="https://docs.google.com/document/d/..."
                    data-testid="input-google-doc-url"
                    className="flex-1"
                  />
                  <Button
                    variant="outline"
                    onClick={handleBrowse}
                    disabled={!user?.googleAccessToken}
                    data-testid="button-browse-google-docs"
                  >
                    Browse
                  </Button>
                </div>
                <div className="flex gap-2 justify-end">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setLinkingDocType("");
                      setGoogleDocUrl("");
                    }}
                    data-testid="button-back-to-type-selection"
                  >
                    Back
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setLinkDialogOpen(false);
                      setLinkingDocType("");
                      setGoogleDocUrl("");
                    }}
                    data-testid="button-cancel-link"
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleLinkSubmit}
                    disabled={linkDocumentMutation.isPending || !googleDocUrl.trim()}
                    className="bg-emerald text-charcoal hover:bg-emerald/90 disabled:bg-emerald-disabled disabled:text-slate"
                    data-testid="button-confirm-link"
                  >
                    Link Document
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Browse Google Docs Dialog */}
      <Dialog open={browseDialogOpen} onOpenChange={handleCloseBrowse}>
        <DialogContent className="max-w-2xl max-h-[600px]">
          <DialogHeader>
            <DialogTitle>Select a Google Doc</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Breadcrumb Navigation */}
            <div className="flex items-center gap-1 text-sm text-muted-foreground overflow-x-auto">
              <button
                onClick={handleNavigateToRoot}
                className="flex items-center gap-1 hover:text-foreground transition-colors"
                data-testid="button-navigate-root"
              >
                <Home className="h-4 w-4" />
                <span>My Drive</span>
              </button>
              {folderPath.map((folder, index) => (
                <div key={folder.id} className="flex items-center gap-1">
                  <ChevronRight className="h-4 w-4" />
                  <button
                    onClick={() => handleNavigateToBreadcrumb(index)}
                    className="hover:text-foreground transition-colors"
                    data-testid={`button-navigate-breadcrumb-${index}`}
                  >
                    {folder.name}
                  </button>
                </div>
              ))}
            </div>

            {/* Files and Folders List */}
            {isLoadingGoogleDocs ? (
              <div className="flex justify-center items-center py-8">
                <p className="text-sm text-muted-foreground">Loading...</p>
              </div>
            ) : googleDocs.length === 0 ? (
              <div className="flex justify-center items-center py-8">
                <p className="text-sm text-muted-foreground">No items found</p>
              </div>
            ) : (
              <div className="max-h-[400px] overflow-y-auto space-y-2">
                {googleDocs.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => item.isFolder ? handleNavigateToFolder(item) : handleSelectDocument(item)}
                    className="w-full text-left p-3 rounded-lg border border-border hover:bg-muted transition-colors"
                    data-testid={item.isFolder ? `button-folder-${item.id}` : `button-select-doc-${item.id}`}
                  >
                    <div className="flex items-center gap-2">
                      {item.isFolder ? (
                        <Folder className="h-5 w-5 text-blue-500" />
                      ) : (
                        <FileText className="h-5 w-5 text-green-600" />
                      )}
                      <div className="flex-1">
                        <div className="font-medium">{item.name}</div>
                        {!item.isFolder && item.modifiedTime && (
                          <div className="text-xs text-muted-foreground mt-1">
                            Modified: {new Date(item.modifiedTime).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                      {item.isFolder && (
                        <ChevronRight className="h-5 w-5 text-muted-foreground" />
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2 justify-end">
              <Button
                variant="outline"
                onClick={handleCloseBrowse}
                data-testid="button-close-browse"
              >
                Close
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent data-testid="alert-delete-document">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Document</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete <strong>{documentToDelete?.title}</strong> from your Google Drive and remove it from this app. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setDeleteDialogOpen(false);
                setDocumentToDelete(null);
              }}
              data-testid="button-cancel-delete"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (documentToDelete) {
                  deleteDocumentMutation.mutate({ id: documentToDelete.id });
                }
              }}
              className="bg-red-600 hover:bg-red-700 text-white"
              data-testid="button-confirm-delete"
            >
              Delete Permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
