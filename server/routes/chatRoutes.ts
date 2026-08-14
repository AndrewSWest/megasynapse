import { Router } from "express";
import { storage } from "../storage";
import { logger } from "../utils/logger";
import { insertConversationSchema } from "@shared/schema";
import { sendAiChatMessage } from "../services/aiChatService";
import { condenseConversation, estimateTokenCount } from "../services/openai";
import * as chatController from "../controllers/chatController";

export default function createChatRoutes(isAuthenticated: any) {
  const router = Router();

  // Get all conversations for user
  router.get("/conversations", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const conversations = await storage.getUserConversations(userId);
      res.json(conversations);
    } catch (error) {
      logger.error("Error fetching conversations:", error);
      res.status(500).json({ message: "Failed to fetch conversations" });
    }
  });

  // Create new conversation
  router.post("/conversations", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const conversationData = insertConversationSchema.parse({
        ...req.body,
        userId,
      });

      const conversation = await storage.createConversation(conversationData);
      res.json(conversation);
    } catch (error) {
      logger.error("Error creating conversation:", error);
      res.status(500).json({ message: "Failed to create conversation" });
    }
  });

  // Get messages for a conversation
  router.get(
    "/conversations/:id/messages",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const conversationId = parseInt(req.params.id);
        const messages = await storage.getConversationMessages(conversationId);
        res.json(messages);
      } catch (error) {
        logger.error("Error fetching messages:", error);
        res.status(500).json({ message: "Failed to fetch messages" });
      }
    },
  );

  // Send message to conversation
  router.post(
    "/conversations/:id/messages",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const conversationId = parseInt(req.params.id);

        const result = await sendAiChatMessage(
          {
            userId,
            conversationId,
            content: req.body.content,
            model: req.body.model,
          },
          {
            chatModel: req.container.chatModel,
            embeddingModel: req.container.embeddingModel,
          },
        );

        if (result.status === 'limit_reached') {
          return res.status(402).json({
            message: "You've reached your token usage limit for this billing period. Please upgrade your subscription to continue.",
            code: 'USAGE_LIMIT_REACHED',
            limitCents: result.limitCents,
            usedCents: result.usedCents,
            upgradeUrl: '/checkout',
          });
        }

        res.json(result);
      } catch (error) {
        logger.error("Error sending message:", error);
        res.status(500).json({ message: "Failed to send message" });
      }
    },
  );

  // Condense conversation
  router.post(
    "/conversations/:id/condense",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const conversationId = parseInt(req.params.id);
        const messages = await storage.getConversationMessages(conversationId);

        const chatMessages = messages.map((msg) => ({
          role: msg.role as "user" | "assistant" | "system",
          content: msg.content,
        }));

        const summary = await condenseConversation(
          req.container.chatModel,
          chatMessages,
        );

        // Create new conversation with summary as first message
        const userId = req.user.claims.sub;
        const originalConv = await storage.getConversation(conversationId);

        // Handle part numbering in title
        const originalTitle = originalConv?.title || "Conversation";
        const partPattern = /^pt(\d+)\s*-\s*/i;
        const match = originalTitle.match(partPattern);

        let newTitle: string;
        if (match) {
          // Increment existing part number
          const currentPart = parseInt(match[1]);
          const nextPart = currentPart + 1;
          const titleWithoutPart = originalTitle.replace(partPattern, "");
          newTitle = `pt${nextPart} - ${titleWithoutPart}`;
        } else {
          // No part number exists, start with pt2
          newTitle = `pt2 - ${originalTitle}`;
        }

        const newConversation = await storage.createConversation({
          userId,
          title: newTitle,
          tokenCount: estimateTokenCount(summary),
        });

        await storage.createMessage({
          conversationId: newConversation.id,
          role: "assistant",
          content: `Previous conversation summary: ${summary}`,
          tokenCount: estimateTokenCount(summary),
        });

        res.json(newConversation);
      } catch (error) {
        logger.error("Error condensing conversation:", error);
        res.status(500).json({ message: "Failed to condense conversation" });
      }
    },
  );

  // Update conversation
  router.put("/conversations/:id", isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.claims.sub;
      const conversationId = parseInt(req.params.id);
      const { title } = req.body;

      await chatController.updateConversationTitle(userId, conversationId, title);
      
      const updatedConversation = await storage.getConversation(conversationId);
      res.json(updatedConversation);
    } catch (error: any) {
      logger.error("Error updating conversation:", error);
      
      if (error.message === "Conversation not found") {
        return res.status(404).json({ message: "Conversation not found" });
      }
      
      res.status(500).json({ message: "Failed to update conversation" });
    }
  });

  // Delete conversation
  router.delete("/conversations/:id", isAuthenticated, async (req: any, res) => {
    try {
      const conversationId = parseInt(req.params.id);
      await storage.deleteConversation(conversationId);
      res.json({ success: true });
    } catch (error) {
      logger.error("Error deleting conversation:", error);
      res.status(500).json({ message: "Failed to delete conversation" });
    }
  });

  return router;
}
