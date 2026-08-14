// Dependency Injection Container
// Creates and wires together all adapters based on environment

import { ChatModel } from "./adapters/interfaces/chatModel";
import { EmbeddingModel } from "./adapters/interfaces/embeddingModel";
import { VectorIndex } from "./adapters/interfaces/vectorIndex";
import { DriveClient } from "./adapters/interfaces/driveClient";
import { TokenStore } from "./adapters/interfaces/tokenStore";

// Import concrete implementations
import { OpenAIChatModel } from "./adapters/providers/openaiChatModel";
import { OpenAIEmbeddingModel } from "./adapters/providers/openaiEmbeddingModel";
import { PostgresVectorIndex } from "./adapters/providers/postgresVectorIndex";
import { GoogleDriveClient } from "./adapters/providers/googleDriveClient";
import { PostgresTokenStore } from "./adapters/providers/postgresTokenStore";

export interface ServiceContainer {
  chatModel: ChatModel;
  embeddingModel: EmbeddingModel;
  vectorIndex: VectorIndex;
  driveClient: DriveClient;
  tokenStore: TokenStore;
}

export interface ContainerConfig {
  openaiApiKey: string;
  googleClientId: string;
  googleClientSecret: string;
  useTestAdapters?: boolean;
}

export function createContainer(config: ContainerConfig): ServiceContainer {
  if (config.useTestAdapters) {
    // For testing, we'll return fake adapters (to be implemented later)
    throw new Error("Test adapters not yet implemented");
  }

  // Validate required configuration
  if (!config.openaiApiKey) {
    throw new Error("OPENAI_API_KEY is required");
  }
  if (!config.googleClientId || !config.googleClientSecret) {
    throw new Error("Google OAuth credentials are required");
  }

  // Create token store first (needed by drive client)
  const tokenStore = new PostgresTokenStore();

  // Create all production adapters
  const chatModel = new OpenAIChatModel(config.openaiApiKey);
  const embeddingModel = new OpenAIEmbeddingModel(config.openaiApiKey);
  const vectorIndex = new PostgresVectorIndex();
  const driveClient = new GoogleDriveClient(
    config.googleClientId,
    config.googleClientSecret,
    tokenStore
  );

  return {
    chatModel,
    embeddingModel,
    vectorIndex,
    driveClient,
    tokenStore,
  };
}

// Create container from environment variables
export function createContainerFromEnv(): ServiceContainer {
  const config: ContainerConfig = {
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    // Only use test adapters when explicitly requested, not on NODE_ENV=test
    useTestAdapters: process.env.USE_TEST_ADAPTERS === 'true',
  };

  return createContainer(config);
}

// Type augmentation for Express Request to include container
declare global {
  namespace Express {
    interface Request {
      container?: ServiceContainer;
    }
  }
}