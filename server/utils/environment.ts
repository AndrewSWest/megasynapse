/**
 * Environment detection utilities.
 * 
 * Single source of truth: REPLIT_DEPLOYMENT is the authoritative signal.
 * When set, we're in production. When unset, we're in development.
 */

/**
 * Determines if we're running in a production deployment.
 * Returns true when REPLIT_DEPLOYMENT is set (this is set by Replit during deployment).
 * 
 * This is the authoritative check - all other environment checks derive from this.
 */
export function isProduction(): boolean {
  return !!process.env.REPLIT_DEPLOYMENT;
}

/**
 * Determines if we're in a development environment.
 * This is simply the inverse of isProduction() - there's one source of truth.
 */
export function isDevEnvironment(): boolean {
  return !isProduction();
}

/**
 * Gets an environment variable based on the current environment.
 * Returns the production value in production, development value otherwise.
 */
export function getEnvForEnvironment(prodKey: string, devKey: string): string | undefined {
  return isProduction() ? process.env[prodKey] : process.env[devKey];
}

/**
 * Constructs the base URL from an Express request.
 * Handles protocol detection (including behind reverse proxies) and host extraction.
 */
export function getBaseUrlFromRequest(req: { get(header: string): string | undefined; secure: boolean }): string {
  const host = req.get("host") || "localhost:5000";
  // Check X-Forwarded-Proto for reverse proxy scenarios (e.g., Replit, Heroku, AWS)
  // Header can contain multiple values like "https, http" - take the first one
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProto || (req.secure ? "https" : "http");
  return `${protocol}://${host}`;
}
