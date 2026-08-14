/**
 * AI Chat Service
 *
 * This service orchestrates the complete AI chat interaction flow, including:
 * - User message persistence
 * - RAG (Retrieval-Augmented Generation) pipeline for context retrieval
 * - AI response generation with function calling support
 * - Tool execution (document generation)
 * - Google Drive integration for document uploads
 * - Token tracking and conversation management
 *
 * **Why this service exists:**
 * Originally, all this logic lived in a 236-line handler in routes.ts, making it
 * difficult to test and reuse. This service extracts that business logic into a
 * testable, dependency-injected function that can be called from routes or tests.
 *
 * **Key responsibilities:**
 * 1. Message persistence (user input → database)
 * 2. RAG pipeline (semantic search)
 * 3. AI generation (chat completion with system prompts)
 * 4. Tool calling (generate_document function)
 * 5. Document creation (local storage + Google Drive)
 * 6. Token accounting (conversation spend tracking)
 *
 * **Usage:**
 * ```typescript
 * const result = await sendAiChatMessage({
 *   userId: 'user-123',
 *   conversationId: 456,
 *   content: 'What is our market size?',
 * }, {
 *   chatModel: openaiChatModel,
 *   embeddingModel: openaiEmbeddingModel,
 * });
 * ```
 */

import { ChatModel, ChatMessage } from "../adapters/interfaces/chatModel";
import { EmbeddingModel } from "../adapters/interfaces/embeddingModel";
import { storage } from "../storage";
import { generateChatResponse, generateDocumentContent, estimateTokenCount } from "./openai";
import { createGoogleDoc } from "./googleDrive";
import { createRAGService } from "./ragService";
import { createEmbeddingJobService } from "./embeddingJobService";
import { SEARCH_CONFIG } from "../../shared/searchConfig";
import { isValidModel, DEFAULT_MODEL } from "../../shared/config";
import { executeWebSearch } from "./webSearch";
import { trackTokenUsage, checkUsageLimit } from "./tokenUsage";
import type { Message, Document } from "@shared/schema";
import { logger } from '../utils/logger';

export interface SendMessageParams {
  userId: string;
  conversationId: number;
  content: string;
  model?: string;
}

export interface SendMessageDeps {
  chatModel: ChatModel;
  embeddingModel: EmbeddingModel;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  publishedDate?: string;
}

export interface SearchExecution {
  query: string;
  results: SearchResult[];
  maxResults?: number;
  searchType?: 'general' | 'news' | 'academic';
  dateFilter?: 'past_day' | 'past_week' | 'past_month' | 'past_year';
}

export interface SendMessageSuccessResult {
  status: 'success';
  userMessage: Message;
  aiMessage: Message;
  totalTokens: number;
  citations: Array<{ docId: number; docTitle: string; docUrl?: string }>;
  generatedDocument?: Document | null;
  searchResults?: SearchExecution[];
  usageLimitReached?: boolean;
  remainingBudgetCents?: number;
}

export interface SendMessageLimitReachedResult {
  status: 'limit_reached';
  limitCents: number;
  usedCents: number;
  remainingCents: number;
}

export type SendMessageResult = SendMessageSuccessResult | SendMessageLimitReachedResult;

export async function sendAiChatMessage(
  params: SendMessageParams,
  deps: SendMessageDeps
): Promise<SendMessageResult> {
  const { userId, conversationId, content, model } = params;
  const { chatModel, embeddingModel } = deps;

  // Validate and select model
  const selectedModel = isValidModel(model) ? model : DEFAULT_MODEL;

  // Check if user has remaining usage budget before generating AI response
  const usageLimitCheck = await checkUsageLimit(userId, storage);
  if (!usageLimitCheck.allowed) {
    return {
      status: 'limit_reached' as const,
      limitCents: usageLimitCheck.limitCents,
      usedCents: usageLimitCheck.usedCents,
      remainingCents: usageLimitCheck.remainingCents,
    };
  }

  // Save user message
  const userMessage = await storage.createMessage({
    conversationId,
    role: "user",
    content,
    tokenCount: estimateTokenCount(content),
  });

  // Get recent messages for context
  const recentMessages = await storage.getConversationMessages(conversationId);
  const chatMessages = recentMessages.slice(-10).map(msg => ({
    role: msg.role as "user" | "assistant" | "system",
    content: msg.content,
  }));

  // Use RAG to find relevant document chunks based on the user's message
  let documentContext = '';
  let ragCitations: Array<{ docId: number; docTitle: string; docUrl?: string }> = [];

  try {
    const maxContextTokens = 8000;

    // Create ragService instance with embeddingModel
    const ragServiceInstance = createRAGService(embeddingModel);

    // Perform semantic search
    logger.info(`[RAG] Semantic search params: limit=${SEARCH_CONFIG.DEFAULT_FINAL_LIMIT}, maxContextTokens=${maxContextTokens}`);

    const ragResult = await ragServiceInstance.searchDocuments(userId, content, {
      limit: SEARCH_CONFIG.DEFAULT_FINAL_LIMIT,
      includeFallback: true,
      maxContextTokens: maxContextTokens,
    });

    logger.info(`[RAG] Search results: ${ragResult.chunks.length} chunks, ${ragResult.stats.totalChunks} total, from ${new Set(ragResult.chunks.map(c => c.chunk.documentId)).size} unique documents`);

    // Build context from semantic search results
    if (ragResult.context) {
      documentContext = ragResult.context;
      
      // Convert citation map to array for backward compatibility
      ragCitations = Array.from(ragResult.citationMap.values());

      logger.info(`[RAG] Retrieved ${ragResult.stats.totalChunks} relevant chunks from semantic search for user ${userId}`);
      logger.info(`[RAG] Citations: ${ragCitations.map(c => `"${c.docTitle}" (id: ${c.docId})`).join(', ')}`);
    }

  } catch (error) {
    logger.error('[RAG] Error retrieving document context:', error);
    // No fallback - just continue with empty context
    documentContext = '';
  }

  // Generate AI response with RAG context (function calling always enabled)
  const aiResponse = await generateChatResponse(
    chatModel,
    chatMessages,
    documentContext,
    selectedModel
  );

  // Handle tool calls (web_search and generate_document)
  let generatedDocument: Document | null = null;
  const searchResults: SearchExecution[] = [];
  let finalAiResponse = aiResponse;
  let hasWebSearch = false;

  if (aiResponse.toolCalls && aiResponse.toolCalls.length > 0) {
    // Separate web_search and generate_document calls
    const webSearchCalls = aiResponse.toolCalls.filter(tc => tc.function.name === 'web_search');
    const documentCalls = aiResponse.toolCalls.filter(tc => tc.function.name === 'generate_document');

    // Handle web_search calls
    if (webSearchCalls.length > 0) {
      hasWebSearch = true;
      for (const toolCall of webSearchCalls) {
        try {
          const args = JSON.parse(toolCall.function.arguments);
          const { query, maxResults, searchType, dateFilter } = args;

          if (!query) {
            logger.error('[Web Search] Missing required query parameter');
            continue;
          }

          // Simple one-line tool log
          const queryPreview = query.length > 20 ? query.substring(0, 20) + '...' : query;
          logger.info(`[Tool] web_search called with "${queryPreview}"`);

          logger.info(`[Web Search] AI requested web search: "${query}"`, {
            maxResults,
            searchType,
            dateFilter,
          });

          // Execute search
          const results = await executeWebSearch(query, {
            maxResults,
            searchType,
            dateFilter,
          });

          // Store search execution metadata (preserve undefined values so tests can verify parameter usage)
          searchResults.push({
            query,
            results,
            maxResults: maxResults !== undefined ? maxResults : undefined,
            searchType: searchType !== undefined ? searchType : undefined,
            dateFilter: dateFilter !== undefined ? dateFilter : undefined,
          });

          logger.info(`[Web Search] Found ${results.length} results for query: "${query}"`);
        } catch (error) {
          logger.error('[Web Search] Error executing search:', error);
          // Continue with empty results
          const args = JSON.parse(toolCall.function.arguments);
          searchResults.push({
            query: args.query,
            results: [],
            maxResults: args.maxResults,
            searchType: args.searchType,
            dateFilter: args.dateFilter,
          });
        }
      }

      // Feed search results back to AI for synthesis with citations
      if (searchResults.length > 0 && searchResults.some(sr => sr.results.length > 0)) {
        // Format search results for each tool call
        const formatSearchResultsForToolCall = (sr: SearchExecution) => {
          const formattedResults = sr.results.map((r, i) =>
            `${i + 1}. ${r.title}\n   URL: ${r.url}\n   ${r.snippet}`
          ).join('\n\n');
          return `Search results for "${sr.query}":\n\n${formattedResults}\n\nPlease provide a detailed, comprehensive answer based on these search results. CRITICAL: You must cite your sources by including URLs (like https://example.com) or clearly mentioning source names. Include citations like [Source: URL] or "according to [source name]" or include URLs directly in your response. Always cite sources when using information from the search results.`;
        };

        // Build proper tool response messages for OpenAI
        // Include assistant message WITH tool_calls, then tool response messages
        const messagesWithSearchResults: ChatMessage[] = [
          ...chatMessages,
          // Assistant message with the tool_calls that triggered the search
          {
            role: 'assistant' as const,
            content: aiResponse.content || '',
            tool_calls: webSearchCalls
          },
          // One tool response per search tool call
          ...webSearchCalls.map((tc, idx) => ({
            role: 'tool' as const,
            tool_call_id: tc.id,
            content: formatSearchResultsForToolCall(searchResults[idx])
          }))
        ];

        logger.info('[Web Search] Feeding results back to AI for synthesis');
        // Make second AI call with search results - need longer response for comprehensive answers
        // Disable tools for synthesis since we've already done the search
        // Increase maxTokens to ensure comprehensive response (higher for GPT-5)
        const synthesisMaxTokens = selectedModel === 'gpt-5' ? 4000 : 2000;
        finalAiResponse = await generateChatResponse(
          chatModel,
          messagesWithSearchResults,
          documentContext,
          selectedModel,
          { maxTokens: synthesisMaxTokens, enableTools: false }  // More tokens, no tools needed for synthesis
        );
        
        // If response is too short, it might be because the AI didn't get enough context
        // Log this for debugging
        if (finalAiResponse.content.length < 100) {
          logger.warn(`[Web Search] AI response is very short (${finalAiResponse.content.length} chars). This might indicate an issue with synthesis.`);
        }
      } else if (searchResults.length > 0) {
        // Web search was attempted but returned no results
        // Provide a meaningful response instead of "I'll help you with that."
        const queries = searchResults.map(sr => sr.query).join('", "');
        finalAiResponse = {
          ...finalAiResponse,
          content: `I searched the web for "${queries}" but couldn't find any relevant results. This might be due to the search terms or temporary connectivity issues. Would you like me to try a different search query, or can I help you with something else based on the information I already have?`,
        };
        logger.info('[Web Search] No results found, providing fallback response');
      }
    }

    // Handle generate_document calls
    if (documentCalls.length > 0) {
      for (const toolCall of documentCalls) {
        try {
          const args = JSON.parse(toolCall.function.arguments);
          const documentType = args.documentType;

          // Simple one-line tool log
          logger.info(`[Tool] generate_document called with "${documentType}"`);

          // Validate documentType against allowed types
          const validDocumentTypes = [
            'business-plan', 'market-research', 'pitch-deck', 'testimonials',
            'branding-guide', 'icp', 'roadmap', 'assumptions-risks',
            'customer-interviews', 'experiment-plan', 'prd', 'gtm',
            'traction', 'vision-mission', 'recruiting'
          ];

          if (!validDocumentTypes.includes(documentType)) {
            logger.warn(`[Document Generation] Invalid documentType requested: ${documentType}`);
            continue;
          }

          logger.info(`[Document Generation] AI requested document generation via chat: ${documentType}`);

          // Build conversation context for document generation
          const conversationContext = recentMessages
            .map((msg) => `${msg.role}: ${msg.content}`)
            .join('\n\n');

          // Generate the document using the existing service
          const docResponse = await generateDocumentContent(
            chatModel,
            documentType,
            conversationContext
          );

          // Only create document if generation succeeded (not requesting more info)
          if (!docResponse.needsMoreInfo) {
            // Upload to Google Drive if user has tokens
            let googleDocId: string | null = null;
            let googleDocUrl: string | null = null;

            try {
              const authProvider = await storage.getAuthProvider(userId, 'google');
              if (authProvider?.accessToken) {
                const googleDriveResult = await createGoogleDoc(
                  docResponse.title,
                  docResponse.content,
                  userId,
                  authProvider.accessToken,
                  authProvider.refreshToken || undefined
                );
                googleDocId = googleDriveResult.id;
                googleDocUrl = googleDriveResult.url;
                logger.info(`[Document Generation] Created Google Doc: ${googleDocUrl}`);
              } else {
                logger.info(`[Document Generation] User has no Google tokens, skipping Drive upload`);
              }
            } catch (driveError) {
              logger.error('[Document Generation] Failed to create Google Doc:', driveError);
              // Continue without Google Doc - we'll still save to database
            }

            // Save document to database
            generatedDocument = await storage.createDocument({
              userId,
              type: documentType,
              title: docResponse.title,
              content: docResponse.content,
              googleDocId,
              googleDocUrl,
            });

            logger.info(`[Document Generation] Document created successfully: ${generatedDocument.id}`);

            // Link document to conversation for context tracking
            await storage.linkDocumentToConversation(generatedDocument.id, conversationId);
            logger.info(`[Document Generation] Document ${generatedDocument.id} linked to conversation ${conversationId}`);

            // Generate embeddings for the document so it can be found via RAG
            const embeddingJobService = createEmbeddingJobService(embeddingModel);
            await embeddingJobService.enqueueJob(generatedDocument.id, userId, 'new_document');
            logger.info(`[Document Generation] Embedding job enqueued for document ${generatedDocument.id}`);
            
            // Update finalAiResponse with a meaningful message about the generated document
            // This replaces any placeholder like "I'll help you with that." with actual content
            const docLink = googleDocUrl ? ` You can view it [here](${googleDocUrl}).` : '';
            const documentMessage = `I've created your **${docResponse.title}** document.${docLink} The document has been saved and linked to our conversation. Let me know if you'd like me to make any changes or create additional documents.`;
            finalAiResponse = {
              ...finalAiResponse,
              content: documentMessage,
            };
          }
        } catch (error) {
          logger.error('[Document Generation] Error generating document from tool call:', error);
        }
      }
    }
  }

  // Save AI message (using completion tokens only for message storage)
  // Use finalAiResponse which may include synthesized search results
  const aiMessage = await storage.createMessage({
    conversationId,
    role: "assistant",
    content: finalAiResponse.content,
    tokenCount: finalAiResponse.tokenCount,  // completion tokens only
  });

  // Update conversation token count (only actual conversation content, not system prompt)
  // If web search was used, we made two AI calls - include both token counts
  const currentConversation = await storage.getConversation(conversationId);
  const previousTokens = currentConversation?.tokenCount || 0;
  const conversationContentTokens = (userMessage.tokenCount || 0) + finalAiResponse.tokenCount;
  // Add tokens from initial AI call if web search was used (for tracking total API costs)
  const totalApiTokens = hasWebSearch ? aiResponse.totalTokens + finalAiResponse.totalTokens : finalAiResponse.totalTokens;
  const newTotalSpend = previousTokens + conversationContentTokens;

  await storage.updateConversationTokens(conversationId, newTotalSpend);

  // Track token usage for billing
  // Note: tokenCount is completion tokens in the ChatResponse from openai.ts
  const finalPromptTokens = finalAiResponse.promptTokens || 0;
  const finalCompletionTokens = finalAiResponse.tokenCount || 0;
  const finalCachedTokens = finalAiResponse.cachedTokens || 0;
  
  let usageResult = await trackTokenUsage(
    userId,
    selectedModel,
    finalPromptTokens,
    finalCompletionTokens,
    finalCachedTokens,
    storage
  );
  
  // If web search was used, also track the initial AI call tokens
  if (hasWebSearch) {
    const initialPromptTokens = aiResponse.promptTokens || 0;
    const initialCompletionTokens = aiResponse.tokenCount || 0;
    const initialCachedTokens = aiResponse.cachedTokens || 0;
    
    usageResult = await trackTokenUsage(
      userId,
      selectedModel,
      initialPromptTokens,
      initialCompletionTokens,
      initialCachedTokens,
      storage
    );
  }
  
  logger.info(`[Token Usage] Remaining budget for user ${userId}: ${usageResult.remainingCents} cents`);

  return {
    status: 'success' as const,
    userMessage,
    aiMessage,
    totalTokens: newTotalSpend,
    citations: ragCitations,
    generatedDocument,
    searchResults: searchResults.length > 0 ? searchResults : undefined,
    usageLimitReached: usageResult.limitReached,
    remainingBudgetCents: usageResult.remainingCents,
  };
}
