/**
 * LangSmith Tracing Configuration
 *
 * Provides centralized tracing configuration for logging LLM interactions
 * to LangSmith for observability, debugging, and behavior analysis.
 *
 * Features:
 * - Automatic environment-based enablement (production by default)
 * - Optional dev environment tracing
 * - Graceful degradation if LangSmith is not configured
 * - Helper functions for creating traced operations
 */

import { Client } from 'langsmith';
import { logger } from './logger';
import { randomUUID } from 'crypto';

// Singleton client instance
let langsmithClient: Client | null = null;
let isTracingEnabled = false;

/**
 * Check if tracing should be enabled based on environment configuration
 */
function shouldEnableTracing(): boolean {
  const apiKey = process.env.LANGSMITH_API_KEY;
  const tracingConfig = process.env.LANGSMITH_TRACING || 'true';
  const nodeEnv = process.env.NODE_ENV;

  // No API key = no tracing
  if (!apiKey) {
    return false;
  }

  // 'always' = enable in all environments
  if (tracingConfig === 'always') {
    return true;
  }

  // 'true' = enable only in production
  if (tracingConfig === 'true' && nodeEnv === 'production') {
    return true;
  }

  // 'false' or any other value = disabled
  return false;
}

/**
 * Initialize LangSmith tracing if configured
 */
export function initializeTracing(): void {
  if (shouldEnableTracing()) {
    try {
      langsmithClient = new Client({
        apiKey: process.env.LANGSMITH_API_KEY,
      });

      // Set environment variables for LangSmith SDK
      if (process.env.LANGSMITH_PROJECT) {
        process.env.LANGCHAIN_PROJECT = process.env.LANGSMITH_PROJECT;
      }
      process.env.LANGCHAIN_TRACING_V2 = 'true';
      process.env.LANGCHAIN_API_KEY = process.env.LANGSMITH_API_KEY;

      isTracingEnabled = true;

      const project = process.env.LANGSMITH_PROJECT || 'default';
      logger.info(`[Tracing] LangSmith tracing enabled for project: ${project}`);
    } catch (error) {
      logger.error('[Tracing] Failed to initialize LangSmith client:', error);
      isTracingEnabled = false;
    }
  } else {
    logger.info('[Tracing] LangSmith tracing is disabled');
  }
}

/**
 * Get the LangSmith client (may be null if not configured)
 */
export function getTracingClient(): Client | null {
  return langsmithClient;
}

/**
 * Check if tracing is currently enabled
 */
export function isTracingActive(): boolean {
  return isTracingEnabled;
}

/**
 * Create a traced run for an LLM call
 * Returns a run ID that can be used to track the operation
 */
export async function createTracedRun(params: {
  name: string;
  runType: 'llm' | 'chain' | 'tool' | 'retriever';
  inputs: Record<string, any>;
  metadata?: Record<string, any>;
  tags?: string[];
}): Promise<string | null> {
  if (!isTracingEnabled || !langsmithClient) {
    return null;
  }

  try {
    const runId = randomUUID();

    await langsmithClient.createRun({
      id: runId,
      name: params.name,
      run_type: params.runType,
      inputs: params.inputs,
      start_time: Date.now(),
      project_name: process.env.LANGSMITH_PROJECT || undefined,
      extra: {
        ...params.metadata,
        tags: params.tags,
      },
    });

    return runId;
  } catch (error) {
    logger.error('[Tracing] Failed to create traced run:', error);
    return null;
  }
}

/**
 * End a traced run with outputs and token usage
 */
export async function endTracedRun(params: {
  runId: string;
  outputs: Record<string, any>;
  error?: Error;
  tokenUsage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}): Promise<void> {
  if (!isTracingEnabled || !langsmithClient) {
    return;
  }

  try {
    const updateParams: any = {
      outputs: params.outputs,
      end_time: Date.now(),
    };

    if (params.error) {
      updateParams.error = params.error.message;
    }

    if (params.tokenUsage) {
      updateParams.extra = {
        usage: params.tokenUsage,
      };
    }

    await langsmithClient.updateRun(params.runId, updateParams);
  } catch (error) {
    logger.error('[Tracing] Failed to end traced run:', error);
  }
}

/**
 * Helper to wrap an async operation with tracing
 */
export async function traceOperation<T>(
  params: {
    name: string;
    runType: 'llm' | 'chain' | 'tool' | 'retriever';
    inputs: Record<string, any>;
    metadata?: Record<string, any>;
    tags?: string[];
  },
  operation: () => Promise<T>
): Promise<T> {
  const runId = await createTracedRun(params);

  try {
    const result = await operation();

    if (runId) {
      await endTracedRun({
        runId,
        outputs: { result },
      });
    }

    return result;
  } catch (error) {
    if (runId) {
      await endTracedRun({
        runId,
        outputs: {},
        error: error as Error,
      });
    }
    throw error;
  }
}
