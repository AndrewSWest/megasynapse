// Drive Client Adapter Interface
// Pure interface definitions with no SDK dependencies

export interface DriveDocument {
  id: string;
  url: string;
}

export interface DriveDocumentListItem {
  id: string;
  name: string;
  url: string;
  modifiedTime?: string;
}

export interface DriveUser {
  id: string;
  accessToken: string;
  refreshToken?: string;
}

export interface DriveShareOptions {
  shareLevel: 'private' | 'organization' | 'public-read' | 'public-write';
}

// Drive Client Adapter Interface
export interface DriveClient {
  createDocument(title: string, content: string, user: DriveUser, shareOptions?: DriveShareOptions): Promise<DriveDocument>;
  updateDocument(documentId: string, content: string, user: DriveUser): Promise<void>;
  getDocumentContent(documentId: string, user: DriveUser): Promise<string>;
  validateDocumentLink(url: string): { isValid: boolean; documentId?: string };
  listDocuments(user: DriveUser): Promise<DriveDocumentListItem[]>;
}

// Domain errors (no SDK error leakage)
export class DriveClientError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'DriveClientError';
  }
}