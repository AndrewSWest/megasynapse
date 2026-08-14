// PostgreSQL Token Store Implementation
// Database-specific implementation separated from interface

import { db } from "../../db";
import { authProviders } from "@shared/schema";
import { eq, and } from "drizzle-orm";
import { TokenStore, TokenStoreError } from "../interfaces/tokenStore";
import { logger } from "../../utils/logger";

export class PostgresTokenStore implements TokenStore {
  async updateUserGoogleTokens(userId: string, accessToken: string, refreshToken?: string): Promise<void> {
    try {
      const updateData: any = {
        accessToken: accessToken,
        updatedAt: new Date(),
      };
      
      if (refreshToken) {
        updateData.refreshToken = refreshToken;
      }

      await db
        .update(authProviders)
        .set(updateData)
        .where(and(
          eq(authProviders.userId, userId),
          eq(authProviders.provider, 'google')
        ));

    } catch (error: any) {
      logger.error('[TokenStore] Update error:', error);
      throw new TokenStoreError('Failed to update Google tokens', 'UPDATE_ERROR');
    }
  }

  async getUserGoogleTokens(userId: string): Promise<{ accessToken?: string; refreshToken?: string }> {
    try {
      const [authProvider] = await db
        .select({
          accessToken: authProviders.accessToken,
          refreshToken: authProviders.refreshToken,
        })
        .from(authProviders)
        .where(and(
          eq(authProviders.userId, userId),
          eq(authProviders.provider, 'google')
        ));

      if (!authProvider) {
        throw new TokenStoreError('Google auth not found for user', 'USER_NOT_FOUND');
      }

      return {
        accessToken: authProvider.accessToken || undefined,
        refreshToken: authProvider.refreshToken || undefined,
      };

    } catch (error: any) {
      logger.error('[TokenStore] Get error:', error);
      
      if (error instanceof TokenStoreError) {
        throw error;
      }
      
      throw new TokenStoreError('Failed to get Google tokens', 'GET_ERROR');
    }
  }
}