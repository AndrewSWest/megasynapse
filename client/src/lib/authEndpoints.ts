/**
 * Auth endpoint helpers
 * 
 * Uses config-based environment detection instead of hostname sniffing
 * This ensures frontend and backend always agree on which auth provider to use
 */

import { getAuthProvider } from '@/config';

/**
 * Get the login endpoint URL based on configured auth provider
 * Returns the correct endpoint for the current environment
 */
export function getLoginUrl(): string {
  const authProvider = getAuthProvider();
  return authProvider === 'local' 
    ? '/api/auth/local/login' 
    : '/api/auth/google/login';
}

/**
 * Get the logout endpoint URL (same for both environments)
 */
export function getLogoutUrl(): string {
  return '/api/logout';
}
