// OpenAI Chat Model Implementation
// SDK-specific implementation separated from interface

import OpenAI from "openai";
import { estimateTokenCount, validateJsonResponse } from "../../utils/tokenizer";
import {
  ChatModel,
  ChatMessage,
  ChatOptions,
  ChatResponse,
  DocumentGenerationOptions,
  DocumentResponse,
  ChatModelError
} from "../interfaces/chatModel";
import { CONVERSATION_CONDENSING_SYSTEM_PROMPT } from "../../prompts/condensingPrompts";
import { logger } from "../../utils/logger";
import { createTracedRun, endTracedRun, isTracingActive } from "../../utils/tracing";

export class OpenAIChatModel implements ChatModel {
  private client: OpenAI;
  private defaultModel: string;

  constructor(apiKey: string, defaultModel?: string) {
    this.client = new OpenAI({ apiKey });
    // Use environment-configured model, or gpt-5 for local dev/tests, gpt-4o for production
    const envDefault = (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test')
      ? "gpt-5"
      : "gpt-4o";
    this.defaultModel = defaultModel || process.env.OPENAI_CHAT_MODEL || envDefault;
  }

  private isGpt5Model(model: string): boolean {
    return model === 'gpt-5' || model.startsWith('gpt-5-');
  }

  async generateResponse(messages: ChatMessage[], systemPrompt?: string, options: ChatOptions = {}): Promise<ChatResponse> {
    let requestPayload: any = {};
    let runId: string | null = null;

    try {
      // Type that supports OpenAI's full message format including tool messages
      type OpenAIMessage =
        | { role: 'system' | 'user'; content: string }
        | { role: 'assistant'; content: string | null; tool_calls?: Array<{id: string; type: 'function'; function: {name: string; arguments: string}}> }
        | { role: 'tool'; tool_call_id: string; content: string };

      const openaiMessages: OpenAIMessage[] = [];

      if (systemPrompt) {
        openaiMessages.push({ role: 'system', content: systemPrompt });
      }

      // Transform messages to OpenAI format, handling tool messages properly
      for (const msg of messages) {
        if (msg.role === 'tool' && msg.tool_call_id) {
          openaiMessages.push({ role: 'tool', tool_call_id: msg.tool_call_id, content: msg.content });
        } else if (msg.role === 'assistant' && msg.tool_calls) {
          openaiMessages.push({
            role: 'assistant',
            content: msg.content || null,
            tool_calls: msg.tool_calls.map(tc => ({
              id: tc.id,
              type: 'function' as const,
              function: { name: tc.function.name, arguments: tc.function.arguments }
            }))
          });
        } else if (msg.role !== 'tool') {
          openaiMessages.push({ role: msg.role as 'system' | 'user' | 'assistant', content: msg.content });
        }
      }

      const selectedModel = options.model || this.defaultModel;
      const isGpt5 = this.isGpt5Model(selectedModel);

      requestPayload = {
        model: selectedModel,
        messages: openaiMessages,
      };

      // GPT-5 uses max_completion_tokens instead of max_tokens
      // GPT-5 also needs higher token budget because reasoning tokens count against it
      if (isGpt5) {
        const maxTokens = options.maxTokens || 4000;
        requestPayload.max_completion_tokens = maxTokens;
        // GPT-5 supports reasoning_effort to control reasoning token usage
        // Valid values: minimal, low, medium, high (not 'none')
        // Dynamically adjust based on token budget to prevent empty responses
        if (options.reasoningEffort) {
          requestPayload.reasoning_effort = options.reasoningEffort;
        } else if (maxTokens < 2000) {
          // Low budget - minimal reasoning to leave room for actual content
          requestPayload.reasoning_effort = 'minimal';
        } else {
          // Default to low for cost efficiency
          requestPayload.reasoning_effort = 'low';
        }
      } else {
        requestPayload.max_tokens = options.maxTokens || 1000;
      }

      // GPT-5 does NOT support temperature parameter
      if (options.temperature !== undefined && !isGpt5) {
        requestPayload.temperature = options.temperature;
      }

      if (options.responseFormat === 'json') {
        requestPayload.response_format = { type: "json_object" };
      }

      // Add tools if requested
      if (options.tools) {
        requestPayload.tools = [
          {
            type: "function",
            function: {
              name: "generate_document",
              description: "Generate a startup document (business plan, pitch deck, etc.) based on the conversation context. Use this when the user has provided sufficient information and explicitly requests document creation.",
              parameters: {
                type: "object",
                properties: {
                  documentType: {
                    type: "string",
                    enum: [
                      "business-plan",
                      "market-research",
                      "pitch-deck",
                      "testimonials",
                      "branding-guide",
                      "icp",
                      "roadmap",
                      "assumptions-risks",
                      "customer-interviews",
                      "experiment-plan",
                      "prd",
                      "gtm",
                      "traction",
                      "vision-mission",
                      "recruiting"
                    ],
                    description: "The type of document to generate"
                  }
                },
                required: ["documentType"]
              }
            }
          },
          {
            type: "function",
            function: {
              name: "web_search",
              description: "Search the web for current information, recent events, statistics, or any topic that may have changed since your training data cutoff. Use this tool when the user asks about: current events, recent news, specific statistics, or any time-sensitive queries. Also use for academic research queries or when the user explicitly asks for recent information.",
              parameters: {
                type: "object",
                properties: {
                  query: {
                    type: "string",
                    description: "The search query. Make it specific and focused on what information is needed."
                  },
                  maxResults: {
                    type: "number",
                    description: "Maximum number of search results to return. Use 5 or more for complex queries requiring multiple sources. Default is 5.",
                    minimum: 1,
                    maximum: 10
                  },
                  searchType: {
                    type: "string",
                    enum: ["general", "news", "academic"],
                    description: "Type of search: 'news' for recent news articles and current events - ALWAYS use 'news' when the user asks about announcements, news, recent events, or mentions time periods like 'past month', 'past week', 'recent', or 'latest'. Use 'academic' for research papers and scholarly sources. Use 'general' only for broad informational queries that are not time-sensitive or news-related."
                  },
                  dateFilter: {
                    type: "string",
                    enum: ["past_day", "past_week", "past_month", "past_year"],
                    description: "Filter results by recency. Use 'past_day' or 'past_week' for very recent events, 'past_month' for recent developments (use this when user mentions 'past month' or 'recent'), 'past_year' for information from the past year."
                  }
                },
                required: ["query"]
              }
            }
          }
        ];
        requestPayload.tool_choice = "auto";
      }

      logger.info(`[OpenAI] Making ${selectedModel} request with payload:`, {
        model: requestPayload.model,
        messageCount: requestPayload.messages.length,
        maxTokens: requestPayload.max_tokens || requestPayload.max_completion_tokens,
        hasSystemPrompt: requestPayload.messages.some((m: any) => m.role === 'system')
      });

      // Create traced run if tracing is enabled
      if (isTracingActive()) {
        runId = await createTracedRun({
          name: 'chat_completion',
          runType: 'llm',
          inputs: {
            messages: openaiMessages.map(m => {
              if (m.role === 'tool') {
                return { role: m.role, tool_call_id: m.tool_call_id, content: m.content.substring(0, 200) };
              }
              const content = typeof m.content === 'string' ? m.content.substring(0, 200) : '';
              if (m.role === 'assistant' && 'tool_calls' in m && m.tool_calls) {
                return { role: m.role, content, tool_calls: m.tool_calls.map(tc => tc.function.name) };
              }
              return { role: m.role, content };
            }),
            model: selectedModel,
            temperature: requestPayload.temperature,
            maxTokens: requestPayload.max_tokens || requestPayload.max_completion_tokens,
          },
          metadata: {
            hasSystemPrompt: !!systemPrompt,
            toolsEnabled: !!options.tools,
            responseFormat: options.responseFormat,
          },
          tags: ['openai', selectedModel],
        });
      }

      const response = await this.client.chat.completions.create(requestPayload);
      
      // Enhanced logging for GPT-5 debugging
      if (isGpt5) {
        logger.info(`[OpenAI] GPT-5 Response Structure:`, {
          choicesLength: response.choices?.length,
          firstChoiceFinishReason: response.choices?.[0]?.finish_reason,
          messageRole: response.choices?.[0]?.message?.role,
          contentLength: response.choices?.[0]?.message?.content?.length || 0,
          contentPreview: response.choices?.[0]?.message?.content?.substring(0, 100),
          usageTotal: response.usage?.total_tokens,
          usageCompletion: response.usage?.completion_tokens,
          usagePrompt: response.usage?.prompt_tokens
        });
      }
      
      // Validate response structure
      if (!response.choices || response.choices.length === 0) {
        throw new ChatModelError("No choices in response", "INVALID_RESPONSE_STRUCTURE");
      }
      
      if (!response.choices[0].message) {
        throw new ChatModelError("No message in response choice", "INVALID_RESPONSE_STRUCTURE");
      }
      
      const content = response.choices[0].message.content || "";
      const totalTokens = response.usage?.total_tokens || 0;
      const completionTokens = response.usage?.completion_tokens || 0;
      const promptTokens = response.usage?.prompt_tokens || 0;
      const cachedTokens = (response.usage as any)?.prompt_tokens_details?.cached_tokens || 0;
      
      // Extract tool calls if present
      const toolCalls = response.choices[0].message.tool_calls?.filter(tc => tc.type === 'function').map(tc => ({
        type: 'function' as const,
        id: tc.id,
        function: {
          name: tc.function.name,
          arguments: tc.function.arguments
        }
      }));
      
      // Special handling for GPT-5 empty responses
      if (isGpt5 && (!content || content.trim() === "")) {
        logger.warn(`[OpenAI] GPT-5 returned empty content:`, {
          finishReason: response.choices[0].finish_reason,
          totalTokens,
          completionTokens,
          model: selectedModel,
          messageCount: requestPayload.messages?.length
        });
      }

      // End traced run with outputs
      if (runId) {
        await endTracedRun({
          runId,
          outputs: {
            content: content.substring(0, 500), // Truncate for tracing
            toolCalls: toolCalls?.map(tc => tc.function.name),
          },
          tokenUsage: {
            promptTokens: response.usage?.prompt_tokens,
            completionTokens: response.usage?.completion_tokens,
            totalTokens: response.usage?.total_tokens,
          },
        });
      }

      return { content, totalTokens, completionTokens, promptTokens, cachedTokens, toolCalls };
    } catch (error: any) {
      const selectedModel = options.model || this.defaultModel;
      const isGpt5InCatch = this.isGpt5Model(selectedModel);

      // End traced run with error
      if (runId) {
        await endTracedRun({
          runId,
          outputs: {},
          error: error,
        });
      }

      // Enhanced error logging for GPT-5
      if (isGpt5InCatch) {
        logger.error("GPT-5 specific error details:", {
          model: selectedModel,
          errorType: error?.constructor?.name,
          errorMessage: error?.message,
          errorStatus: error?.status,
          errorCode: error?.code,
          messageCount: requestPayload?.messages?.length,
          maxTokens: requestPayload?.max_completion_tokens || requestPayload?.max_tokens,
          stackTrace: error?.stack?.split('\n').slice(0, 3)
        });
      } else {
        logger.error("OpenAI chat error:", error);
      }
      
      // Check for specific GPT-5 errors
      if (isGpt5InCatch && error?.message?.includes('max_completion_tokens')) {
        throw new ChatModelError("GPT-5 max_completion_tokens parameter issue", "GPT5_TOKEN_PARAMETER_ERROR");
      }
      
      if (error.status === 400) {
        const detailMessage = isGpt5InCatch 
          ? "Invalid request for GPT-5 - check max_completion_tokens parameter" 
          : "Invalid request - check model or parameters";
        throw new ChatModelError(detailMessage, "INVALID_REQUEST");
      } else if (error.status === 401) {
        throw new ChatModelError("Invalid API key", "AUTH_ERROR");
      } else if (error.status === 429) {
        // Log rate limit details to help diagnose RPM/RPD/TPM limits
        // OpenAI SDK error structure: error.response.headers (Headers object with .get() method)
        // or error.headers (plain object) or error.response?.headers (various formats)
        
        // First, log the error structure for debugging
        logger.error('Rate limit error structure:', {
          hasErrorResponse: !!error.response,
          hasErrorHeaders: !!error.headers,
          hasResponseHeaders: !!error.response?.headers,
          errorKeys: Object.keys(error).slice(0, 10),
          responseKeys: error.response ? Object.keys(error.response).slice(0, 10) : null
        });
        
        // Try multiple ways to access headers
        let headers: any = null;
        if (error.response?.headers) {
          headers = error.response.headers;
        } else if (error.headers) {
          headers = error.headers;
        }
        
        const getHeader = (name: string): string | null => {
          if (!headers) return null;
          
          // Try Headers object with .get() method (most common in OpenAI SDK)
          if (typeof headers.get === 'function') {
            try {
              const value = headers.get(name);
              if (value) return value;
              // Try lowercase
              const lowerValue = headers.get(name.toLowerCase());
              if (lowerValue) return lowerValue;
            } catch (e) {
              // .get() might throw, continue to other methods
            }
          }
          
          // Try direct property access
          if (headers[name]) return String(headers[name]);
          if (headers[name.toLowerCase()]) return String(headers[name.toLowerCase()]);
          
          // Try iterating if it's an iterable
          if (headers[Symbol.iterator]) {
            for (const [key, value] of headers) {
              if (key.toLowerCase() === name.toLowerCase()) {
                return String(value);
              }
            }
          }
          
          return null;
        };
        
        const requestsLimit = getHeader('x-ratelimit-limit-requests');
        const requestsRemaining = getHeader('x-ratelimit-remaining-requests');
        const requestsReset = getHeader('x-ratelimit-reset-requests');
        const tokensLimit = getHeader('x-ratelimit-limit-tokens');
        const tokensRemaining = getHeader('x-ratelimit-remaining-tokens');
        const tokensReset = getHeader('x-ratelimit-reset-tokens');
        const retryAfter = getHeader('retry-after');
        
        // Also check error.message for rate limit info
        const errorMessage = error.message || '';
        const hasRpmInMessage = /rpm|requests.*minute/i.test(errorMessage);
        const hasRpdInMessage = /rpd|requests.*day/i.test(errorMessage);
        const hasTpmInMessage = /tpm|tokens.*minute/i.test(errorMessage);
        
        // Calculate reset time in seconds to determine if it's RPM, RPD, or TPM
        const now = Math.floor(Date.now() / 1000);
        const requestsResetSeconds = requestsReset ? (parseInt(requestsReset) - now) : null;
        const tokensResetSeconds = tokensReset ? (parseInt(tokensReset) - now) : null;
        
        // Determine limit type
        let limitType = 'Unknown';
        if (requestsResetSeconds !== null) {
          limitType = requestsResetSeconds < 100 ? 'RPM (Requests Per Minute)' : 'RPD (Requests Per Day)';
        } else if (tokensResetSeconds !== null) {
          limitType = 'TPM (Tokens Per Minute)';
        } else if (hasRpmInMessage) {
          limitType = 'RPM (from error message)';
        } else if (hasRpdInMessage) {
          limitType = 'RPD (from error message)';
        } else if (hasTpmInMessage) {
          limitType = 'TPM (from error message)';
        }
        
        logger.error('Rate limit exceeded - Details:', {
          model: selectedModel,
          requestsLimit,
          requestsRemaining,
          requestsResetSeconds: requestsResetSeconds !== null ? `${requestsResetSeconds}s` : null,
          tokensLimit,
          tokensRemaining,
          tokensResetSeconds: tokensResetSeconds !== null ? `${tokensResetSeconds}s` : null,
          retryAfter: retryAfter ? `${retryAfter}s` : null,
          errorMessage: errorMessage.substring(0, 200), // First 200 chars of error message
          limitType
        });
        
        throw new ChatModelError("Rate limit exceeded", "RATE_LIMIT");
      } else if (error.status >= 500) {
        throw new ChatModelError("Service unavailable", "SERVICE_ERROR");
      }
      
      throw new ChatModelError(`Chat generation failed for ${selectedModel}`, "UNKNOWN_ERROR");
    }
  }

  async generateDocument(conversationContext: string, options: DocumentGenerationOptions): Promise<DocumentResponse> {
    let runId: string | null = null;

    try {
      // Create traced run for document generation
      if (isTracingActive()) {
        runId = await createTracedRun({
          name: 'document_generation',
          runType: 'chain',
          inputs: {
            documentType: options.documentType,
            action: options.action,
            hasExistingContent: !!options.existingContent,
            conversationContextLength: conversationContext.length,
          },
          metadata: {
            documentType: options.documentType,
          },
          tags: ['document_generation', options.documentType],
        });
      }

      const systemPrompt = this.getDocumentGenerationPrompt(options.documentType, options.action, options.existingContent);
      
      // Build user message with conversation context and existing document if amending
      let userMessage = `${options.action === "generate" ? "Generate" : "Amend"} a ${options.documentType} document based on this conversation context:\n\n${conversationContext}`;
      
      // Include existing document content in user message when amending for better context
      if (options.action === "amend" && options.existingContent) {
        userMessage += `\n\nCURRENT DOCUMENT CONTENT:\n${options.existingContent}\n\nBased on the conversation above and the current document content, assess what new information could improve this document.`;
      }
      
      const messages: ChatMessage[] = [
        {
          role: 'user',
          content: userMessage
        }
      ];

      const response = await this.generateResponse(messages, systemPrompt, {
        responseFormat: 'json',
        maxTokens: 8000  // Increased maxTokens for document generation to prevent hitting token limits across all models
      });

      // Validate JSON response with proper error handling
      const jsonValidation = validateJsonResponse(response.content);
      if (!jsonValidation.isValid) {
        throw new ChatModelError(`Document generation returned invalid JSON: ${jsonValidation.error}`, "INVALID_JSON_RESPONSE");
      }

      const result = jsonValidation.data;
      
      // Ignore needsMoreInfo - the prompt now instructs to always generate
      // If the AI still returns needsMoreInfo, treat it as an error since we've instructed it not to
      if (result.needsMoreInfo === true) {
        console.warn("Document generation returned needsMoreInfo despite prompt instructions to always generate. Attempting to use title/content if available.");
        // If we have title/content, use it anyway
        if (result.title && result.content) {
          return {
            needsMoreInfo: false,
            title: result.title,
            content: result.content,
          };
        }
        throw new ChatModelError("Document generation returned needsMoreInfo but prompt instructs to always generate. This indicates the AI did not follow instructions.", "INVALID_NEEDS_INFO_RESPONSE");
      }
      
      // Validate document response
      if (!result.title && !result.content) {
        throw new ChatModelError("Document generation returned empty response", "EMPTY_DOCUMENT_RESPONSE");
      }

      const documentResponse: DocumentResponse = {
        needsMoreInfo: false,
        title: result.title || `${options.documentType.replace("-", " ").replace(/\b\w/g, l => l.toUpperCase())}`,
        content: result.content || "",
      };

      // End traced run with success
      if (runId) {
        await endTracedRun({
          runId,
          outputs: {
            needsMoreInfo: false,
            title: documentResponse.title,
            contentLength: documentResponse.content.length,
          },
        });
      }

      return documentResponse;
    } catch (error) {
      // End traced run with error
      if (runId) {
        await endTracedRun({
          runId,
          outputs: {},
          error: error as Error,
        });
      }

      logger.error("Document generation error:", error);
      
      if (error instanceof ChatModelError) {
        throw error;
      }
      
      throw new ChatModelError(`Failed to ${options.action} document`, "DOCUMENT_GENERATION_ERROR");
    }
  }

  async condenseConversation(messages: ChatMessage[]): Promise<string> {
    let runId: string | null = null;

    try {
      // Create traced run for conversation condensing
      if (isTracingActive()) {
        runId = await createTracedRun({
          name: 'condense_conversation',
          runType: 'chain',
          inputs: {
            messageCount: messages.length,
            totalLength: messages.reduce((sum, m) => sum + m.content.length, 0),
          },
          tags: ['conversation_condensing'],
        });
      }

      const systemPrompt = this.getCondensingPrompt();
      const conversationText = messages.map(m => `${m.role}: ${m.content}`).join('\n');

      const condensingMessages: ChatMessage[] = [
        { role: 'user', content: conversationText }
      ];

      const response = await this.generateResponse(condensingMessages, systemPrompt, {
        maxTokens: 2000
      });

      // End traced run with success
      if (runId) {
        await endTracedRun({
          runId,
          outputs: {
            condensedLength: response.content.length,
            compressionRatio: conversationText.length / response.content.length,
          },
        });
      }

      return response.content;
    } catch (error) {
      // End traced run with error
      if (runId) {
        await endTracedRun({
          runId,
          outputs: {},
          error: error as Error,
        });
      }

      logger.error("Conversation condensing error:", error);
      
      if (error instanceof ChatModelError) {
        throw error;
      }
      
      throw new ChatModelError("Failed to condense conversation", "CONDENSING_ERROR");
    }
  }

  estimateTokenCount(text: string): number {
    return estimateTokenCount(text, { model: 'gpt-4' });
  }

  private getDocumentGenerationPrompt(documentType: string, action: string, existingContent?: string): string {
    const basePrompt = `You are an AI assistant helping startup founders create essential business documents. Your task is to assess whether you have enough context to generate a professional, detailed ${documentType} document.

First, evaluate if you have sufficient information. If you don't have enough context, ask for specific details you need. If you have enough information, generate the document.

Return your response as a JSON object with ONE of these two structures:

Option 1 - Need more information:
{
  "needsMoreInfo": true,
  "questions": ["Specific question 1?", "Specific question 2?", "Specific question 3?"]
}

Option 2 - Ready to generate:
{
  "needsMoreInfo": false,
  "title": "Document title",
  "content": "Full document content in markdown format"
}

Guidelines for assessment:
- For ${documentType}, consider what key information is essential
- If critical details are missing, set needsMoreInfo to true and ask 3-5 specific questions
- Questions should be clear, actionable, and focused on gaps in the context
- Only generate the document when you have sufficient detail to make it valuable

Guidelines for generation:
- Create comprehensive, professional documents
- Use proper markdown formatting with headers, lists, and emphasis
- Include specific details and actionable recommendations
- Tailor content to the startup's specific context from the conversation`;

    if (action === 'amend' && existingContent) {
      return basePrompt + `\n\nExisting document content:\n${existingContent}\n\nIMPORTANT - Amendment Assessment:
You are amending an existing document. Follow these rules:
1. Compare the conversation context with the existing document
2. Assess if there is SIGNIFICANT NEW information from the conversation that would meaningfully improve the document
3. If the conversation does NOT contain substantial new details that would enhance the document, set needsMoreInfo to true
4. Ask 3-5 targeted questions that would gather information to improve the document
5. ONLY amend the document (needsMoreInfo: false) if the conversation has valuable new insights not already covered in the existing content
6. When amending, incorporate the new information while preserving valuable existing content`;
    }

    return basePrompt;
  }

  private getCondensingPrompt(): string {
    return CONVERSATION_CONDENSING_SYSTEM_PROMPT;
  }
}