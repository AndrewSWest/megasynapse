/**
 * OAuth utility functions for parameter validation and extraction
 */

export interface OAuthQueryParams {
  login_hint?: string | string[];
  [key: string]: any;
}

export interface OAuthOptions {
  accessType?: string;
  prompt?: string;
  include_granted_scopes?: boolean;
  login_hint?: string;
  [key: string]: any;
}

/**
 * Safely extracts login_hint from query parameters
 * Ensures it's a string (not an array) to prevent injection attacks
 * 
 * @param queryParams - Express request query object
 * @returns login_hint string if valid, undefined otherwise
 */
export function extractLoginHint(queryParams: OAuthQueryParams): string | undefined {
  const { login_hint } = queryParams;
  
  // Only accept string values, reject arrays
  if (login_hint && typeof login_hint === 'string') {
    return login_hint;
  }
  
  return undefined;
}

/**
 * Builds OAuth authentication options with optional login_hint
 * 
 * @param baseOptions - Base OAuth options
 * @param queryParams - Express request query object
 * @returns Complete OAuth options object
 */
export function buildOAuthOptions(
  baseOptions: OAuthOptions,
  queryParams: OAuthQueryParams
): OAuthOptions {
  const options = { ...baseOptions };
  const loginHint = extractLoginHint(queryParams);
  
  if (loginHint) {
    options.login_hint = loginHint;
  }
  
  return options;
}
