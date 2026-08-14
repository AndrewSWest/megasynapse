import { logger } from "./utils/logger";
import 'dotenv/config';
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { createEmbeddingJobService } from "./services/embeddingJobService";
import { createContentSyncService } from "./services/contentSyncService";
import { CoreDocumentService } from "./services/coreDocumentService";
import { containerMiddleware, initializeContainer } from "./middleware/containerMiddleware";
import { correlationIdMiddleware } from "./middleware/correlationId";
import { errorHandler } from "./middleware/errorHandler";
import { startDriveSyncScheduler } from "./services/driveSyncScheduler";
import { storage } from "./storage";
import { initializeTracing } from "./utils/tracing";
import { createWebhookRouter } from "./routes/subscriptionRoutes";
import { initializePricing } from "./services/tokenPricing";

// Initialize LangSmith tracing early
initializeTracing();

const app = express();

// Correlation ID must be first to ensure all logs include it
app.use(correlationIdMiddleware);

// Stripe webhook needs raw body for signature verification - must be before express.json()
app.use('/api/webhooks/stripe', express.raw({ type: 'application/json' }), createWebhookRouter());

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    // Skip logging Vite dev server health checks
    if (path.startsWith("/api") && !(req.method === "HEAD" && path === "/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

// Initialize service container and add middleware
app.use(containerMiddleware);

import { isProduction } from "./utils/environment";

(async () => {
  // Security: Log environment mode clearly at startup
  const isDeployed = isProduction();
  const nodeEnv = process.env.NODE_ENV;
  
  if (isDeployed) {
    logger.info('[Security] Running in PRODUCTION mode (REPLIT_DEPLOYMENT is set)');
    logger.info('[Security] Dev routes and test users are DISABLED');
  } else if (nodeEnv === 'development') {
    logger.info('[Security] Running in DEVELOPMENT mode');
    logger.info('[Security] Dev routes and test users are ENABLED');
  } else {
    logger.warn(`[Security] Unknown environment mode: NODE_ENV=${nodeEnv}, REPLIT_DEPLOYMENT=${isDeployed}`);
    logger.warn('[Security] Dev routes will be DISABLED for safety');
  }

  // Initialize container early to catch configuration errors
  let container;
  try {
    container = initializeContainer();
    log('[Container] Service container initialized successfully');
  } catch (error) {
    logger.error('[Container] Failed to initialize service container:', error);
    process.exit(1);
  }

  // ContentSyncService will be initialized in the server.listen() callback
  // We provide a lazy getter that throws if accessed before initialization
  let contentSyncServiceInstance: ReturnType<typeof createContentSyncService> | null = null;
  
  const server = await registerRoutes(app, {
    getContentSyncService: () => {
      if (!contentSyncServiceInstance) {
        throw new Error('ContentSyncService not yet initialized - accessed too early');
      }
      return contentSyncServiceInstance;
    }
  });

  // Global structured error handler
  app.use(errorHandler);

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, async () => {
    log(`serving on port ${port}`);
    
    // Initialize token pricing data (seeds default pricing if table is empty)
    try {
      await initializePricing(storage);
      log('[TokenPricing] Pricing data initialized');
    } catch (error) {
      logger.error('[TokenPricing] Failed to initialize pricing:', error);
    }
    
    // Start the background embedding job worker with injected EmbeddingModel
    const embeddingJobService = createEmbeddingJobService(container.embeddingModel);
    embeddingJobService.startWorker(5000); // Poll every 5 seconds
    log('[EmbeddingJobService] Background worker started');

    // Create ContentSyncService with proper dependencies
    contentSyncServiceInstance = createContentSyncService(
      container.driveClient,
      embeddingJobService,
      storage
    );
    log('[ContentSyncService] Service initialized');

    // Process core documents on startup with proper embedding service injection
    try {
      const coreDocumentService = new CoreDocumentService(embeddingJobService);
      await coreDocumentService.initialize();
      log('[CoreDocumentService] Core documents processed on startup');
    } catch (error) {
      logger.error('[CoreDocumentService] Error processing core documents on startup:', error);
    }

    // Start the Google Drive sync scheduler with content sync service
    startDriveSyncScheduler({ contentSyncService: contentSyncServiceInstance });
    log('[DriveSyncScheduler] Background sync scheduler started');
  });
})();
