// Google Drive Client Implementation
// SDK-specific implementation separated from interface

import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import {
  DriveClient,
  DriveDocument,
  DriveUser,
  DriveShareOptions,
  DriveClientError
} from "../interfaces/driveClient";
import { TokenStore } from "../interfaces/tokenStore";
import { logger } from "../../utils/logger";

export class GoogleDriveClient implements DriveClient {
  private tokenStore: TokenStore;

  constructor(
    private clientId: string,
    private clientSecret: string,
    tokenStore: TokenStore
  ) {
    this.tokenStore = tokenStore;
  }

  async createDocument(title: string, content: string, user: DriveUser, shareOptions?: DriveShareOptions): Promise<DriveDocument> {
    try {
      const auth = await this.getAuthClient(user);
      const drive = google.drive({ version: 'v3', auth });
      const docs = google.docs({ version: 'v1', auth });

      // Create or find the MegaSynapse folder
      const folderName = 'Megasynapse-Documents';
      const folderId = await this.findOrCreateFolder(drive, folderName);

      // Create the document in the folder
      const createResponse = await drive.files.create({
        requestBody: {
          name: title,
          mimeType: 'application/vnd.google-apps.document',
          parents: [folderId],
        },
      });

      const documentId = createResponse.data.id!;

      // Format content for Google Docs
      const formattedContent = this.formatContentForGoogleDocs(content);

      if (formattedContent.trim().length === 0) {
        throw new DriveClientError('Document content generation failed - no content was generated', 'EMPTY_CONTENT');
      }

      // Insert content into the document
      await docs.documents.batchUpdate({
        documentId,
        requestBody: {
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: formattedContent,
              },
            },
          ],
        },
      });

      // SECURITY FIX: Apply proper sharing permissions
      await this.applySharePermissions(drive, documentId, shareOptions);

      const url = `https://docs.google.com/document/d/${documentId}/edit`;

      return { id: documentId, url };

    } catch (error: any) {
      logger.error('Google Drive create error:', error);
      
      if (error instanceof DriveClientError) {
        throw error;
      }
      
      if (error.code === 401 || error.status === 401) {
        // Try to refresh token before clearing
        try {
          await this.refreshUserTokens(user);
          throw new DriveClientError('Google authentication expired - please try again', 'GOOGLE_AUTH_EXPIRED');
        } catch (refreshError) {
          // Clear invalid tokens only after refresh attempt fails
          await this.tokenStore.updateUserGoogleTokens(user.id, '', '');
          throw new DriveClientError('Google authentication expired', 'GOOGLE_AUTH_EXPIRED');
        }
      }
      
      throw new DriveClientError('Failed to create Google Doc', 'CREATE_ERROR');
    }
  }

  async updateDocument(documentId: string, content: string, user: DriveUser): Promise<void> {
    try {
      const auth = await this.getAuthClient(user);
      const docs = google.docs({ version: 'v1', auth });

      const doc = await docs.documents.get({ documentId });
      const bodyContent = doc.data.body?.content || [];

      const formattedContent = this.formatContentForGoogleDocs(content);

      if (formattedContent.trim().length === 0) {
        throw new DriveClientError('Document content update failed - no content provided', 'EMPTY_CONTENT');
      }

      const requests = [];

      // Clear existing content if present
      if (bodyContent.length > 1) {
        const endIndex = bodyContent[bodyContent.length - 1]?.endIndex || 1;
        if (endIndex > 1) {
          requests.push({
            deleteContentRange: {
              range: {
                startIndex: 1,
                endIndex: endIndex - 1,
              },
            },
          });
        }
      }

      // Insert new content
      requests.push({
        insertText: {
          location: { index: 1 },
          text: formattedContent,
        },
      });

      await docs.documents.batchUpdate({
        documentId,
        requestBody: { requests },
      });

    } catch (error: any) {
      logger.error('Google Drive update error:', error);
      
      if (error instanceof DriveClientError) {
        throw error;
      }
      
      if (error.code === 401 || error.status === 401) {
        try {
          await this.refreshUserTokens(user);
          throw new DriveClientError('Google authentication expired - please try again', 'GOOGLE_AUTH_EXPIRED');
        } catch (refreshError) {
          await this.tokenStore.updateUserGoogleTokens(user.id, '', '');
          throw new DriveClientError('Google authentication expired', 'GOOGLE_AUTH_EXPIRED');
        }
      }
      
      throw new DriveClientError('Failed to update Google Doc', 'UPDATE_ERROR');
    }
  }

  async getDocumentContent(documentId: string, user: DriveUser): Promise<string> {
    try {
      const auth = await this.getAuthClient(user);
      const drive = google.drive({ version: 'v3', auth });
      const docs = google.docs({ version: 'v1', auth });

      // IMPORTANT: First, make a Drive API call to establish permission for this file
      // With drive.file scope, accessing a file via Drive API grants permission to that specific file
      // This is critical for documents that were linked with an old OAuth token
      // Without this, Docs API returns 404 even though the document exists
      await drive.files.get({ 
        fileId: documentId,
        fields: 'id,name' // Minimal fields to reduce response size
      });

      // Now that permission is established, fetch the actual content via Docs API
      const doc = await docs.documents.get({ documentId });
      
      let content = '';
      const bodyContent = doc.data.body?.content || [];
      
      for (const element of bodyContent) {
        if (element.paragraph) {
          for (const textRun of element.paragraph.elements || []) {
            if (textRun.textRun?.content) {
              content += textRun.textRun.content;
            }
          }
        }
      }

      return content;

    } catch (error: any) {
      logger.error('Google Drive get content error:', error);
      
      if (error.code === 401 || error.status === 401) {
        try {
          await this.refreshUserTokens(user);
          throw new DriveClientError('Google authentication expired - please try again', 'GOOGLE_AUTH_EXPIRED');
        } catch (refreshError) {
          await this.tokenStore.updateUserGoogleTokens(user.id, '', '');
          throw new DriveClientError('Google authentication expired', 'GOOGLE_AUTH_EXPIRED');
        }
      }
      
      throw new DriveClientError('Failed to get Google Doc content', 'GET_CONTENT_ERROR');
    }
  }

  validateDocumentLink(url: string): { isValid: boolean; documentId?: string } {
    try {
      const patterns = [
        /docs\.google\.com\/document\/d\/([a-zA-Z0-9-_]+)/,
        /drive\.google\.com\/file\/d\/([a-zA-Z0-9-_]+)/,
      ];

      for (const pattern of patterns) {
        const match = url.match(pattern);
        if (match) {
          return {
            isValid: true,
            documentId: match[1],
          };
        }
      }

      return { isValid: false };

    } catch (error) {
      logger.error('URL validation error:', error);
      return { isValid: false };
    }
  }

  async listDocuments(user: DriveUser): Promise<import('../interfaces/driveClient').DriveDocumentListItem[]> {
    try {
      const auth = await this.getAuthClient(user);
      const drive = google.drive({ version: 'v3', auth });

      const response = await drive.files.list({
        q: "mimeType='application/vnd.google-apps.document' and trashed=false",
        fields: 'files(id, name, modifiedTime)',
        pageSize: 100,
        orderBy: 'modifiedTime desc',
      });

      const files = response.data.files || [];

      return files.map(file => ({
        id: file.id!,
        name: file.name!,
        url: `https://docs.google.com/document/d/${file.id}/edit`,
        modifiedTime: file.modifiedTime || undefined,
      }));

    } catch (error: any) {
      logger.error('Google Drive list error:', error);
      
      if (error.code === 401 || error.status === 401) {
        try {
          await this.refreshUserTokens(user);
          throw new DriveClientError('Google authentication expired - please try again', 'GOOGLE_AUTH_EXPIRED');
        } catch (refreshError) {
          await this.tokenStore.updateUserGoogleTokens(user.id, '', '');
          throw new DriveClientError('Google authentication expired', 'GOOGLE_AUTH_EXPIRED');
        }
      }
      
      throw new DriveClientError('Failed to list Google Docs', 'LIST_ERROR');
    }
  }

  private async getAuthClient(user: DriveUser): Promise<OAuth2Client> {
    if (!user.accessToken) {
      throw new DriveClientError('User access token required for Google Drive access', 'NO_ACCESS_TOKEN');
    }

    const oauth2Client = new OAuth2Client(this.clientId, this.clientSecret);
    
    oauth2Client.setCredentials({
      access_token: user.accessToken,
      refresh_token: user.refreshToken,
    });

    // Set up automatic token refresh
    oauth2Client.on('tokens', async (tokens) => {
      if (tokens.access_token) {
        await this.tokenStore.updateUserGoogleTokens(
          user.id, 
          tokens.access_token, 
          tokens.refresh_token || user.refreshToken
        );
      }
    });

    return oauth2Client;
  }

  private async refreshUserTokens(user: DriveUser): Promise<void> {
    if (!user.refreshToken) {
      throw new DriveClientError('No refresh token available', 'NO_REFRESH_TOKEN');
    }

    const oauth2Client = new OAuth2Client(this.clientId, this.clientSecret);
    oauth2Client.setCredentials({
      refresh_token: user.refreshToken,
    });

    const { credentials } = await oauth2Client.refreshAccessToken();
    
    if (credentials.access_token) {
      await this.tokenStore.updateUserGoogleTokens(
        user.id,
        credentials.access_token,
        credentials.refresh_token || user.refreshToken
      );
    }
  }

  // SECURITY FIX: Proper sharing permissions
  private async applySharePermissions(drive: any, documentId: string, options?: DriveShareOptions): Promise<void> {
    const shareLevel = options?.shareLevel || 'private';

    try {
      switch (shareLevel) {
        case 'private':
          // No additional permissions - only creator can access
          break;
          
        case 'organization':
          // Share with organization domain - requires explicit configuration
          const workspaceDomain = process.env.GOOGLE_WORKSPACE_DOMAIN;
          if (!workspaceDomain) {
            throw new DriveClientError('GOOGLE_WORKSPACE_DOMAIN must be set for organization sharing', 'MISSING_WORKSPACE_DOMAIN');
          }
          await drive.permissions.create({
            fileId: documentId,
            requestBody: {
              role: 'writer',
              type: 'domain',
              domain: workspaceDomain,
            },
          });
          break;
          
        case 'public-read':
          // Public read-only access
          await drive.permissions.create({
            fileId: documentId,
            requestBody: {
              role: 'reader',
              type: 'anyone',
            },
          });
          break;
          
        case 'public-write':
          // Public write access - requires explicit feature flag
          if (process.env.ALLOW_PUBLIC_WRITE !== 'true') {
            throw new DriveClientError('Public write access is disabled. Set ALLOW_PUBLIC_WRITE=true to enable.', 'PUBLIC_WRITE_DISABLED');
          }
          logger.warn(`[DriveClient] Creating document with public write access: ${documentId}`);
          await drive.permissions.create({
            fileId: documentId,
            requestBody: {
              role: 'writer',
              type: 'anyone',
            },
          });
          break;
          
        default:
          throw new DriveClientError(`Invalid share level: ${shareLevel}`, 'INVALID_SHARE_LEVEL');
      }
    } catch (error) {
      logger.error('Failed to apply share permissions:', error);
      // Don't fail document creation for permission errors
      logger.warn('Document created but sharing permissions may not be applied');
    }
  }


  private async findOrCreateFolder(drive: any, folderName: string): Promise<string> {
    try {
      const searchResponse = await drive.files.list({
        q: `name='${folderName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
        fields: 'files(id, name)',
      });

      if (searchResponse.data.files && searchResponse.data.files.length > 0) {
        return searchResponse.data.files[0].id;
      }

      const folderResponse = await drive.files.create({
        requestBody: {
          name: folderName,
          mimeType: 'application/vnd.google-apps.folder',
        },
        fields: 'id',
      });

      return folderResponse.data.id;

    } catch (error) {
      logger.error('Folder operation error:', error);
      throw new DriveClientError('Failed to create or find folder', 'FOLDER_ERROR');
    }
  }

  private formatContentForGoogleDocs(content: string): string {
    try {
      let formatted = content
        .replace(/\n{3,}/g, '\n\n')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n');

      // Remove markdown headers syntax but keep the text
      formatted = formatted.replace(/^#{1,6}\s+/gm, '');
      
      // Remove markdown bold/italic syntax
      formatted = formatted.replace(/\*\*(.*?)\*\*/g, '$1');
      formatted = formatted.replace(/\*(.*?)\*/g, '$1');
      
      // Remove markdown links but keep text
      formatted = formatted.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
      
      // Clean up list formatting
      formatted = formatted.replace(/^[\*\-\+]\s+/gm, '• ');
      formatted = formatted.replace(/^\d+\.\s+/gm, '1. ');

      return formatted.trim();

    } catch (error) {
      logger.error('Content formatting error:', error);
      return content; // Return original if formatting fails
    }
  }
}