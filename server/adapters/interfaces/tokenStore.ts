// Token Store Adapter Interface
// Pure interface definitions with no SDK dependencies

// Token Store Adapter Interface
export interface TokenStore {
  updateUserGoogleTokens(userId: string, accessToken: string, refreshToken?: string): Promise<void>;
  getUserGoogleTokens(userId: string): Promise<{ accessToken?: string; refreshToken?: string }>;
}

// Domain errors (no SDK error leakage)
export class TokenStoreError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'TokenStoreError';
  }
}