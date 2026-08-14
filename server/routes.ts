import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { detectAuthProvider } from "../shared/config";
import type { ContentSyncService } from "./services/contentSyncService";
import { logger } from "./utils/logger";
import {
  getUserFriendlyErrorMessage,
  calculateNextRetryTime,
} from "./utils/syncHelpers";

// Import route modules
import createAuthRoutes from "./routes/authRoutes";
import createDriveRoutes from "./routes/driveRoutes";
import createChatRoutes from "./routes/chatRoutes";
import createDocumentRoutes from "./routes/documentRoutes";
import createEmbeddingRoutes from "./routes/embeddingRoutes";
import createSubscriptionRoutes from "./routes/subscriptionRoutes";

// Route dependencies injected from index.ts
export interface RouteDependencies {
  getContentSyncService: () => ContentSyncService;
}

// Re-export sync helpers for backwards compatibility
export { getUserFriendlyErrorMessage, calculateNextRetryTime };

// Helper function to get Google auth provider for a user
async function getGoogleAuth(userId: string) {
  const authProvider = await storage.getAuthProvider(userId, "google");
  if (!authProvider) return null;
  return {
    accessToken: authProvider.accessToken || "",
    refreshToken: authProvider.refreshToken || undefined,
  };
}

// Detect auth provider using shared config logic
const authProvider = detectAuthProvider();
const isReplitEnvironment = authProvider === "google";
logger.info("[Auth Setup] Environment check:", {
  REPLIT_DOMAINS: process.env.REPLIT_DOMAINS,
  authProvider,
  isReplitEnvironment,
  NODE_ENV: process.env.NODE_ENV,
});

const authModule = isReplitEnvironment
  ? await import("./googleOAuthSetup")
  : await import("./localAuth");
logger.info(
  "[Auth Setup] Loaded auth module:",
  isReplitEnvironment ? "googleOAuthSetup" : "localAuth",
);
const { setupAuth, isAuthenticated } = authModule;
logger.info("[Auth Setup] Extracted functions:", {
  hasSetupAuth: !!setupAuth,
  hasIsAuthenticated: !!isAuthenticated,
});

// Production safety: Import centralized environment check
import { isProduction as isProductionEnvironment } from "./utils/environment";

export async function registerRoutes(
  app: Express,
  deps: RouteDependencies,
): Promise<Server> {
  // CRITICAL: Defense-in-depth guard for dev routes
  // This middleware blocks ALL /api/dev/* routes in production
  // even if they were accidentally mounted elsewhere
  app.use('/api/dev', (req, res, next) => {
    if (isProductionEnvironment()) {
      logger.warn(`[Security] Blocked dev route access in production: ${req.method} ${req.path}`);
      return res.status(404).send('Not found');
    }
    if (process.env.NODE_ENV !== 'development') {
      logger.warn(`[Security] Blocked dev route access (NODE_ENV=${process.env.NODE_ENV}): ${req.method} ${req.path}`);
      return res.status(404).send('Not found');
    }
    next();
  });

  // Auth middleware
  logger.info("[Auth Setup] Calling setupAuth...");
  try {
    await setupAuth(app);
    logger.info("[Auth Setup] setupAuth completed successfully");
  } catch (error) {
    logger.error("[Auth Setup] setupAuth failed with error:", error);
    throw error;
  }

  // Passport is already initialized in setupAuth

  // Mount route modules
  app.use('/api', createAuthRoutes(isAuthenticated, authProvider, deps));
  app.use('/api', createDriveRoutes(isAuthenticated, deps));
  app.use('/api', createChatRoutes(isAuthenticated));
  app.use('/api', createDocumentRoutes(isAuthenticated));
  app.use('/api', createEmbeddingRoutes(isAuthenticated));
  app.use('/api', createSubscriptionRoutes(isAuthenticated));

  const httpServer = createServer(app);
  return httpServer;
}
