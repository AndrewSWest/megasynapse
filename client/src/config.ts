/**
 * Frontend configuration
 * 
 * Reads configuration from backend to ensure frontend/backend alignment
 */

import { AUTH_PROVIDERS, type AuthProvider } from "@shared/config";

let cachedAuthProvider: AuthProvider | null = null;

/**
 * Type guard to validate auth provider value
 */
function isValidAuthProvider(value: any): value is AuthProvider {
  return AUTH_PROVIDERS.includes(value);
}

/**
 * Get the auth provider from backend
 * This ensures frontend and backend always agree on which auth to use
 */
async function fetchAuthProvider(): Promise<AuthProvider> {
  if (cachedAuthProvider) {
    return cachedAuthProvider;
  }

  try {
    const response = await fetch('/api/config/auth-provider');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    const data = await response.json();
    
    // Validate the response
    if (!data || !isValidAuthProvider(data.authProvider)) {
      console.warn('Invalid auth provider from backend:', data);
      throw new Error('Invalid auth provider response');
    }
    
    // Cache and return the validated provider
    const validatedProvider: AuthProvider = data.authProvider;
    cachedAuthProvider = validatedProvider;
    return validatedProvider;
  } catch (error) {
    console.error('Failed to fetch auth provider config, defaulting to google:', error);
    // Default to google for production safety
    const defaultProvider: AuthProvider = 'google';
    cachedAuthProvider = defaultProvider;
    return defaultProvider;
  }
}

/**
 * Synchronous getter - returns cached value or 'google' as safe default
 * Use initConfig() on app startup to pre-fetch the config
 */
export function getAuthProvider(): AuthProvider {
  return cachedAuthProvider ?? 'google';
}

/**
 * Initialize config by fetching from backend
 * Call this on app startup before rendering auth UI
 */
export async function initConfig(): Promise<void> {
  await fetchAuthProvider();
}
