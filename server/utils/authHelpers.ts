import { storage } from "../storage";

export interface GoogleAuthResult {
  accessToken: string;
  refreshToken: string | null;
  hasFullAccess: boolean;
}

/**
 * Get Google Drive auth for a user, ensuring proper Drive access
 * @param userId - The user ID to check auth for
 * @returns GoogleAuthResult with tokens and access info
 * @throws Error with code GOOGLE_AUTH_REQUIRED if auth is missing or insufficient
 */
export async function requireGoogleDriveAuth(userId: string): Promise<GoogleAuthResult> {
  const googleAuth = await storage.getAuthProvider(userId, "google");

  if (
    !googleAuth ||
    !googleAuth.accessToken ||
    !googleAuth.scope?.includes("drive.file")
  ) {
    const error = new Error("Google Drive not connected. Please connect your Google account first.");
    (error as any).code = "GOOGLE_AUTH_REQUIRED";
    throw error;
  }

  return {
    accessToken: googleAuth.accessToken,
    refreshToken: googleAuth.refreshToken || null,
    hasFullAccess: true,
  };
}

/**
 * Check if user has Google Drive connected (non-throwing version)
 * @param userId - The user ID to check
 * @returns true if user has valid Drive access, false otherwise
 */
export async function hasGoogleDriveAuth(userId: string): Promise<boolean> {
  const googleAuth = await storage.getAuthProvider(userId, "google");
  return !!(
    googleAuth?.accessToken && 
    googleAuth.scope?.includes("drive.file")
  );
}
