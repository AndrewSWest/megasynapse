import { Response } from "express";
import { storage } from "../storage";
import { logger } from "../utils/logger";

// Note: Condense logic remains in routes.ts for now as it needs specific handling

/**
 * Update conversation title
 */
export async function updateConversationTitle(
  userId: string,
  conversationId: number,
  title: string,
): Promise<void> {
  // Verify ownership
  const conversation = await storage.getConversation(conversationId);
  if (!conversation || conversation.userId !== userId) {
    throw new Error("Conversation not found");
  }

  // Sanitize title - trim and fallback to default if empty
  const sanitizedTitle = title?.trim() || "New Conversation";

  await storage.updateConversation(conversationId, { title: sanitizedTitle });
}

/**
 * Delete a conversation and all its messages
 */
export async function deleteConversation(
  userId: string,
  conversationId: number,
): Promise<void> {
  // Verify ownership
  const conversation = await storage.getConversation(conversationId);
  if (!conversation || conversation.userId !== userId) {
    throw new Error("Conversation not found");
  }

  await storage.deleteConversation(conversationId);
}
