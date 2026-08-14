import { useEffect, useState, useRef, useCallback } from "react";
import { useAuth } from "@/hooks/useAuth";
import ConversationSidebar from "@/components/chat/ConversationSidebar";
import ChatArea from "@/components/chat/ChatArea";
import DocumentSidebar from "@/components/chat/DocumentSidebar";
import { SubscriptionAlertBanner } from "@/components/SubscriptionAlertBanner";
import { PanelGroup, Panel, PanelResizeHandle } from "react-resizable-panels";

export default function Home() {
  const { isAuthenticated, isLoading } = useAuth();
  const [selectedConversationId, setSelectedConversationId] = useState<number | null>(null);
  
  // Sidebar collapse state management
  const [collapseMode, setCollapseMode] = useState<"full" | "semi">("full");
  const leftPanelRef = useRef<HTMLDivElement>(null);
  const resizeTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  // Hysteresis thresholds to prevent jitter
  const COLLAPSE_THRESHOLD = 120; // Collapse when width <= 120px
  const EXPAND_THRESHOLD = 140;   // Expand when width >= 140px
  
  const updateCollapseMode = useCallback((width: number) => {
    if (width <= COLLAPSE_THRESHOLD && collapseMode === "full") {
      setCollapseMode("semi");
    } else if (width >= EXPAND_THRESHOLD && collapseMode === "semi") {
      setCollapseMode("full");
    }
  }, [collapseMode]);
  
  // Set up ResizeObserver to monitor left panel width
  useEffect(() => {
    const element = leftPanelRef.current;
    if (!element) return;
    
    const resizeObserver = new ResizeObserver((entries) => {
      if (entries[0]) {
        const width = entries[0].contentRect.width;
        
        // Debounce the state update to smooth transitions
        if (resizeTimeoutRef.current) {
          clearTimeout(resizeTimeoutRef.current);
        }
        
        resizeTimeoutRef.current = setTimeout(() => {
          updateCollapseMode(width);
        }, 100);
      }
    });
    
    resizeObserver.observe(element);
    
    return () => {
      resizeObserver.disconnect();
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current);
      }
    };
  }, [updateCollapseMode]);

  // Note: Router already handles redirecting to Landing page if not authenticated
  // This component only renders when authenticated, so no need to check here

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <div className="text-center">
          <div className="w-8 h-8 border-4 border-emerald border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null; // Will redirect to login
  }

  return (
    <div className="h-screen overflow-hidden bg-background text-foreground flex flex-col">
      <SubscriptionAlertBanner />
      <div className="flex-1 min-h-0">
        <PanelGroup direction="horizontal">
          {/* Left Sidebar - Conversations */}
          <Panel 
            defaultSize={20} 
            minSize={15} 
            maxSize={35}
          >
            <div ref={leftPanelRef} className="h-full">
              <ConversationSidebar
                selectedConversationId={selectedConversationId}
                onConversationSelect={setSelectedConversationId}
                collapseMode={collapseMode}
              />
            </div>
          </Panel>

          <PanelResizeHandle className="w-1 bg-border hover:bg-accent transition-colors cursor-col-resize" />

          {/* Main Chat Area */}
          <Panel defaultSize={55} minSize={30}>
            <ChatArea
              conversationId={selectedConversationId}
              onConversationCreate={setSelectedConversationId}
            />
          </Panel>

          <PanelResizeHandle className="w-1 bg-border hover:bg-accent transition-colors cursor-col-resize" />

          {/* Right Sidebar - Documents */}
          <Panel defaultSize={25} minSize={15} maxSize={40}>
            <DocumentSidebar
              conversationId={selectedConversationId}
              onConversationCreate={setSelectedConversationId}
            />
          </Panel>
        </PanelGroup>
      </div>
    </div>
  );
}
