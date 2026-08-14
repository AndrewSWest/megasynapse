import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import { storage } from '../storage';
import { logger } from '../utils/logger';

export interface GoogleDocListItem {
  id: string;
  name: string;
  url: string;
  modifiedTime?: string;
  isFolder: boolean;
  mimeType?: string;
}

async function getAuthClient(userId: string, accessToken?: string, refreshToken?: string) {
  if (!accessToken) {
    throw new Error('User access token required for Google Drive access');
  }

  const oauth2Client = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );
  
  oauth2Client.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken
  });

  // Set up automatic token refresh
  oauth2Client.on('tokens', async (tokens) => {
    if (tokens.access_token) {
      // Update the stored tokens
      await storage.updateUserGoogleTokens(
        userId, 
        tokens.access_token, 
        tokens.refresh_token || refreshToken
      );
    }
  });

  return oauth2Client;
}

export async function createGoogleDoc(title: string, content: string, userId: string, userAccessToken: string, userRefreshToken?: string): Promise<{ id: string; url: string }> {
  try {
    const auth = await getAuthClient(userId, userAccessToken, userRefreshToken);
    const drive = google.drive({ version: 'v3', auth });
    const docs = google.docs({ version: 'v1', auth });

    // Create or find the MegaSynapse folder
    const folderName = 'Megasynapse-Documents';
    let folderId = await findOrCreateFolder(drive, folderName);

    // Create the document in the folder
    const createResponse = await drive.files.create({
      requestBody: {
        name: title,
        mimeType: 'application/vnd.google-apps.document',
        parents: [folderId],
      },
      supportsAllDrives: true,
    });

    const documentId = createResponse.data.id!;

    // Format content for Google Docs
    const formattedContent = formatContentForGoogleDocs(content);

    // Check if content is empty after formatting
    if (formattedContent.trim().length === 0) {
      throw new Error('Document content generation failed - no content was generated. Please try again.');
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

    // Make the document shareable
    await drive.permissions.create({
      fileId: documentId,
      requestBody: {
        role: 'writer',
        type: 'anyone',
      },
      supportsAllDrives: true,
    });

    const url = `https://docs.google.com/document/d/${documentId}/edit`;

    return { id: documentId, url };
  } catch (error: any) {
    logger.error('Google Drive API error:', error);
    
    // Check if it's an authentication error
    if (error.code === 401 || error.status === 401) {
      // Clear invalid tokens
      await storage.updateUserGoogleTokens(userId, '', '');
      throw new Error('GOOGLE_AUTH_EXPIRED');
    }
    
    throw new Error('Failed to create Google Doc');
  }
}

export async function updateGoogleDoc(documentId: string, content: string, userId: string, userAccessToken: string, userRefreshToken?: string): Promise<void> {
  try {
    const auth = await getAuthClient(userId, userAccessToken, userRefreshToken);
    const docs = google.docs({ version: 'v1', auth });

    // Get current document content
    const doc = await docs.documents.get({ documentId });
    const currentContent = doc.data.body?.content || [];

    // Clear existing content
    const requests = [];
    
    // Delete all existing content except the first element (which is usually empty)
    if (currentContent.length > 1) {
      const lastElement = currentContent[currentContent.length - 1];
      const endIndex = lastElement?.endIndex || 1;
      
      requests.push({
        deleteContentRange: {
          range: {
            startIndex: 1,
            // Subtract 1 to avoid including the final newline character that Google Docs adds
            endIndex: Math.max(1, endIndex - 1),
          },
        },
      });
    }

    // Insert new content
    const formattedContent = formatContentForGoogleDocs(content);
    if (formattedContent.trim().length === 0) {
      throw new Error('Document content generation failed - no content was generated. Please try again.');
    }
    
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
    
    // Check if it's an authentication error
    if (error.code === 401 || error.status === 401) {
      // Clear invalid tokens
      await storage.updateUserGoogleTokens(userId, '', '');
      throw new Error('GOOGLE_AUTH_EXPIRED');
    }
    
    throw new Error('Failed to update Google Doc');
  }
}

export async function getGoogleDocContent(documentId: string, userId: string, userAccessToken: string, userRefreshToken?: string): Promise<string> {
  try {
    const auth = await getAuthClient(userId, userAccessToken, userRefreshToken);
    const docs = google.docs({ version: 'v1', auth });

    const doc = await docs.documents.get({ documentId });
    
    // Extract text content from the document
    let content = '';
    const body = doc.data.body?.content || [];
    
    for (const element of body) {
      if (element.paragraph) {
        const paragraph = element.paragraph;
        for (const textElement of paragraph.elements || []) {
          if (textElement.textRun) {
            content += textElement.textRun.content || '';
          }
        }
      }
    }

    return content;
  } catch (error: any) {
    logger.error('Google Drive read error:', error);
    
    // Check if it's an authentication error
    if (error.code === 401 || error.status === 401) {
      // Clear invalid tokens
      await storage.updateUserGoogleTokens(userId, '', '');
      throw new Error('GOOGLE_AUTH_EXPIRED');
    }
    
    throw new Error('Failed to read Google Doc');
  }
}

export async function getGoogleDocContentAndTitle(documentId: string, userId: string, userAccessToken: string, userRefreshToken?: string): Promise<{ title: string; content: string; revisionId?: string }> {
  try {
    const auth = await getAuthClient(userId, userAccessToken, userRefreshToken);
    const docs = google.docs({ version: 'v1', auth });
    const drive = google.drive({ version: 'v3', auth });

    const doc = await docs.documents.get({ documentId });
    
    // Get the title
    const title = doc.data.title || 'Untitled';
    
    // Get revision ID from Drive API for change tracking
    let revisionId: string | undefined;
    try {
      const fileMetadata = await drive.files.get({
        fileId: documentId,
        fields: 'headRevisionId',
        supportsAllDrives: true,
      });
      revisionId = fileMetadata.data.headRevisionId || undefined;
    } catch (err) {
      logger.warn('[GoogleDrive] Failed to get revision ID:', err);
    }
    
    // Extract text content from the document
    let content = '';
    const body = doc.data.body?.content || [];
    
    for (const element of body) {
      if (element.paragraph) {
        const paragraph = element.paragraph;
        for (const textElement of paragraph.elements || []) {
          if (textElement.textRun) {
            content += textElement.textRun.content || '';
          }
        }
      }
    }

    return { title, content, revisionId };
  } catch (error: any) {
    logger.error('Google Drive read error:', error);
    
    // Check if it's an authentication error
    if (error.code === 401 || error.status === 401) {
      // Clear invalid tokens
      await storage.updateUserGoogleTokens(userId, '', '');
      throw new Error('GOOGLE_AUTH_EXPIRED');
    }
    
    throw new Error('Failed to read Google Doc');
  }
}

async function findOrCreateFolder(drive: any, folderName: string): Promise<string> {
  // Search for existing folder
  const folderQuery = `name='${folderName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const existingFolders = await drive.files.list({
    q: folderQuery,
    fields: 'files(id, name)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  if (existingFolders.data.files && existingFolders.data.files.length > 0) {
    return existingFolders.data.files[0].id;
  }

  // Create folder if it doesn't exist
  const folderResponse = await drive.files.create({
    requestBody: {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    },
    supportsAllDrives: true,
  });

  return folderResponse.data.id;
}

function formatContentForGoogleDocs(content: string): string {
  // Convert markdown-style formatting to plain text suitable for Google Docs
  // This is a simplified conversion - Google Docs API has more sophisticated formatting options
  const formatted = content
    .replace(/#{1,6}\s+/g, '') // Remove markdown headers
    .replace(/\*\*(.*?)\*\*/g, '$1') // Remove bold formatting
    .replace(/\*(.*?)\*/g, '$1') // Remove italic formatting
    .replace(/`(.*?)`/g, '$1') // Remove inline code formatting
    .replace(/```[\s\S]*?```/g, '') // Remove code blocks
    .trim();

  return formatted;
}

export async function validateGoogleDocLink(url: string, userId: string, userAccessToken: string, userRefreshToken?: string, userEmail?: string): Promise<{ isValid: boolean; documentId?: string; errorMessage?: string }> {
  try {
    // Extract document ID from Google Docs URL
    const match = url.match(/\/document\/d\/([a-zA-Z0-9-_]+)/);
    if (!match) {
      return { 
        isValid: false, 
        errorMessage: 'Invalid Google Docs URL format. Please use a URL like: https://docs.google.com/document/d/...' 
      };
    }

    const documentId = match[1];
    
    // Try to access the document to verify it exists and is accessible
    const auth = await getAuthClient(userId, userAccessToken, userRefreshToken);
    const drive = google.drive({ version: 'v3', auth });

    await drive.files.get({ 
      fileId: documentId,
      supportsAllDrives: true,
    });

    return { isValid: true, documentId };
  } catch (error: any) {
    logger.error('Google Doc validation error:', error);
    
    // Check if it's an authentication error
    if (error.code === 401 || error.status === 401) {
      // Clear invalid tokens
      await storage.updateUserGoogleTokens(userId, '', '');
      throw new Error('GOOGLE_AUTH_EXPIRED');
    }
    
    // Check if it's a 404 error - this could indicate insufficient OAuth scope
    // The old drive.file scope can only see files created by the app
    // If we get 404 on a valid-looking Google Docs URL, it's likely a scope issue
    if (error.code === 404 || error.status === 404) {
      // Clear old tokens and throw scope error
      await storage.updateUserGoogleTokens(userId, '', '');
      throw new Error('GOOGLE_INSUFFICIENT_SCOPE');
    }
    
    if (error.code === 403 || error.status === 403) {
      return { 
        isValid: false, 
        errorMessage: `Cannot access this document. Please open the Google Doc, click "Share" and add ${userEmail || 'your connected Google account'} as an editor.` 
      };
    }
    
    return { 
      isValid: false, 
      errorMessage: `Cannot access this document. Please open the Google Doc, click "Share" and add ${userEmail || 'your connected Google account'} as an editor.` 
    };
  }
}

export async function deleteGoogleDoc(documentId: string, userId: string, userAccessToken: string, userRefreshToken?: string): Promise<void> {
  try {
    const auth = await getAuthClient(userId, userAccessToken, userRefreshToken);
    const drive = google.drive({ version: 'v3', auth });

    await drive.files.delete({
      fileId: documentId,
      supportsAllDrives: true,
    });
    
    logger.info(`Successfully deleted Google Doc ${documentId} for user ${userId}`);
  } catch (error: any) {
    logger.error('Google Drive delete error:', error);
    
    // Check if it's an authentication error
    if (error.code === 401 || error.status === 401) {
      await storage.updateUserGoogleTokens(userId, '', '');
      throw new Error('GOOGLE_AUTH_EXPIRED');
    }
    
    // If file is already deleted (404), don't throw error - just log it
    if (error.code === 404 || error.status === 404) {
      logger.warn(`Google Doc ${documentId} already deleted or not found`);
      return;
    }
    
    throw new Error('Failed to delete Google Doc');
  }
}

export async function listGoogleDocs(userId: string, userAccessToken: string, userRefreshToken?: string, folderId?: string): Promise<GoogleDocListItem[]> {
  try {
    const auth = await getAuthClient(userId, userAccessToken, userRefreshToken);
    const drive = google.drive({ version: 'v3', auth });

    // Build query based on whether we're in a folder or root
    let query = "trashed=false";
    if (folderId) {
      query += ` and '${folderId}' in parents`;
    } else {
      // Root level - only show items not in any folder or in "My Drive"
      query += " and 'root' in parents";
    }

    // Get folders first
    const foldersResponse = await drive.files.list({
      q: `${query} and mimeType='application/vnd.google-apps.folder'`,
      fields: 'files(id, name, modifiedTime, mimeType)',
      pageSize: 100,
      orderBy: 'name',
      supportsAllDrives: true,
    });

    // Get documents
    const docsResponse = await drive.files.list({
      q: `${query} and mimeType='application/vnd.google-apps.document'`,
      fields: 'files(id, name, modifiedTime, mimeType)',
      pageSize: 100,
      orderBy: 'modifiedTime desc',
      supportsAllDrives: true,
    });

    const folders = (foldersResponse.data.files || []).map(file => ({
      id: file.id!,
      name: file.name!,
      url: '', // Folders don't have URLs
      modifiedTime: file.modifiedTime || undefined,
      isFolder: true,
      mimeType: file.mimeType || undefined,
    }));

    const documents = (docsResponse.data.files || []).map(file => ({
      id: file.id!,
      name: file.name!,
      url: `https://docs.google.com/document/d/${file.id}/edit`,
      modifiedTime: file.modifiedTime || undefined,
      isFolder: false,
      mimeType: file.mimeType || undefined,
    }));

    // Return folders first, then documents
    return [...folders, ...documents];

  } catch (error: any) {
    logger.error('Google Drive list error:', error);
    
    // Check if it's an authentication error
    if (error.code === 401 || error.status === 401) {
      await storage.updateUserGoogleTokens(userId, '', '');
      throw new Error('GOOGLE_AUTH_EXPIRED');
    }
    
    throw new Error('Failed to list Google Docs');
  }
}
