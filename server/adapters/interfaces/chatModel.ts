// Chat Model Adapter Interface
// Pure interface definitions with no SDK dependencies

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;    // Required when role is 'tool'
  tool_calls?: ToolCall[];  // Present on assistant messages that invoke tools
}

export interface ToolCall {
  type: 'function';
  id: string;
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatOptions {
  model?: string;
  maxTokens?: number;
  temperature?: number;
  responseFormat?: 'text' | 'json';
  tools?: boolean;
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
}

export interface ChatResponse {
  content: string;
  totalTokens: number;
  completionTokens: number;
  promptTokens?: number;       // From usage.prompt_tokens
  cachedTokens?: number;       // From usage.prompt_tokens_details.cached_tokens
  toolCalls?: ToolCall[];
}

export interface DocumentGenerationOptions {
  documentType: string;
  action: 'generate' | 'amend';
  existingContent?: string;
}

export interface DocumentResponseNeedsInfo {
  needsMoreInfo: true;
  questions: string[];
}

export interface DocumentResponseReady {
  needsMoreInfo: false;
  title: string;
  content: string;
}

export type DocumentResponse = DocumentResponseNeedsInfo | DocumentResponseReady;

// Chat Model Adapter Interface
export interface ChatModel {
  generateResponse(messages: ChatMessage[], systemPrompt?: string, options?: ChatOptions): Promise<ChatResponse>;
  generateDocument(conversationContext: string, options: DocumentGenerationOptions): Promise<DocumentResponse>;
  condenseConversation(messages: ChatMessage[]): Promise<string>;
  estimateTokenCount(text: string): number;
}

// Domain errors (no SDK error leakage)
export class ChatModelError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'ChatModelError';
  }
}