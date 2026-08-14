// Centralized tokenizer utilities
// Pure functions with no external dependencies

import { get_encoding } from "@dqbd/tiktoken";
import { logger } from "./logger";

// Lazy initialization for tokenizers
let gpt4Tokenizer: any = null;
let embeddingTokenizer: any = null;

function getGpt4Tokenizer() {
  if (!gpt4Tokenizer) {
    gpt4Tokenizer = get_encoding("o200k_base");
  }
  return gpt4Tokenizer;
}

function getEmbeddingTokenizer() {
  if (!embeddingTokenizer) {
    embeddingTokenizer = get_encoding("cl100k_base");
  }
  return embeddingTokenizer;
}

export interface TokenizerOptions {
  model?: 'gpt-4' | 'embedding';
}

export function estimateTokenCount(text: string, options: TokenizerOptions = {}): number {
  try {
    // Handle null/undefined input
    if (text == null) {
      return 0;
    }
    
    const tokenizer = options.model === 'embedding' ? getEmbeddingTokenizer() : getGpt4Tokenizer();
    return tokenizer.encode(text).length;
  } catch (error) {
    logger.error("Token counting error:", error);
    // Fallback estimation: roughly 4 characters per token
    if (text == null) {
      return 0;
    }
    return Math.ceil(text.length / 4);
  }
}

export function validateJsonResponse(jsonString: string): { isValid: boolean; data?: any; error?: string } {
  try {
    // Handle null/undefined input
    if (jsonString == null) {
      return { 
        isValid: false, 
        error: 'Input is null or undefined' 
      };
    }
    
    const data = JSON.parse(jsonString);
    return { isValid: true, data };
  } catch (error) {
    return { 
      isValid: false, 
      error: error instanceof Error ? error.message : 'Invalid JSON' 
    };
  }
}

// Cleanup tokenizers when done (for testing)
export function cleanup() {
  try {
    if (gpt4Tokenizer) {
      gpt4Tokenizer.free();
      gpt4Tokenizer = null;
    }
    if (embeddingTokenizer) {
      embeddingTokenizer.free();
      embeddingTokenizer = null;
    }
  } catch (error) {
    // Ignore cleanup errors
  }
}