// Container Middleware
// Attaches the service container to each Express request

import { Request, Response, NextFunction } from 'express';
import { ServiceContainer, createContainerFromEnv } from '../container';
import { logger } from '../utils/logger';

// Create container once at startup (singleton pattern for production)
let container: ServiceContainer | null = null;

export function initializeContainer(): ServiceContainer {
  if (!container) {
    container = createContainerFromEnv();
    logger.info('[Container] Service container initialized');
  }
  return container;
}

export function containerMiddleware(req: Request, res: Response, next: NextFunction): void {
  try {
    // Container should already be initialized at startup
    if (!container) {
      throw new Error('Service container not initialized. Call initializeContainer() at startup.');
    }
    
    // Attach container to request object
    req.container = container;
    next();
  } catch (error) {
    logger.error('[Container] Container middleware error:', error);
    res.status(500).json({ 
      message: 'Service initialization failed',
      error: process.env.NODE_ENV === 'development' ? error : undefined
    });
  }
}

// Helper function to get container from request (with type safety)
export function getContainer(req: Request): ServiceContainer {
  if (!req.container) {
    throw new Error('Service container not available in request context');
  }
  return req.container;
}

// For testing - allows injecting a test container
export function setTestContainer(testContainer: ServiceContainer): void {
  container = testContainer;
}

// For testing - resets the container
export function resetContainer(): void {
  container = null;
}