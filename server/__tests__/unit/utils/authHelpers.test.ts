import { requireGoogleDriveAuth, hasGoogleDriveAuth } from "../../../utils/authHelpers";
import { storage } from "../../../storage";

jest.mock("../../../storage", () => ({
  storage: {
    getAuthProvider: jest.fn(),
  },
}));

describe("authHelpers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("requireGoogleDriveAuth", () => {
    it("should return auth tokens when user has valid Google Drive access", async () => {
      const mockAuthProvider = {
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        scope: "https://www.googleapis.com/auth/drive.file",
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      const result = await requireGoogleDriveAuth("user-123");

      expect(result).toEqual({
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        hasFullAccess: true,
      });
      expect(storage.getAuthProvider).toHaveBeenCalledWith("user-123", "google");
    });

    it("should throw GOOGLE_AUTH_REQUIRED error when auth provider is null", async () => {
      (storage.getAuthProvider as jest.Mock).mockResolvedValue(null);

      await expect(requireGoogleDriveAuth("user-123")).rejects.toThrow(
        "Google Drive not connected"
      );

      try {
        await requireGoogleDriveAuth("user-123");
      } catch (error: any) {
        expect(error.code).toBe("GOOGLE_AUTH_REQUIRED");
      }
    });

    it("should throw GOOGLE_AUTH_REQUIRED error when accessToken is missing", async () => {
      const mockAuthProvider = {
        accessToken: null,
        refreshToken: "mock-refresh-token",
        scope: "https://www.googleapis.com/auth/drive.file",
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      await expect(requireGoogleDriveAuth("user-123")).rejects.toThrow(
        "Google Drive not connected"
      );
    });

    it("should throw GOOGLE_AUTH_REQUIRED error when drive.file scope is missing", async () => {
      const mockAuthProvider = {
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        scope: "https://www.googleapis.com/auth/userinfo.email",
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      await expect(requireGoogleDriveAuth("user-123")).rejects.toThrow(
        "Google Drive not connected"
      );
    });

    it("should handle null refreshToken", async () => {
      const mockAuthProvider = {
        accessToken: "mock-access-token",
        refreshToken: null,
        scope: "https://www.googleapis.com/auth/drive.file",
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      const result = await requireGoogleDriveAuth("user-123");

      expect(result).toEqual({
        accessToken: "mock-access-token",
        refreshToken: null,
        hasFullAccess: true,
      });
    });

    it("should work when scope includes drive.file among other scopes", async () => {
      const mockAuthProvider = {
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        scope: "https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/drive.file",
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      const result = await requireGoogleDriveAuth("user-123");

      expect(result).toEqual({
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        hasFullAccess: true,
      });
    });
  });

  describe("hasGoogleDriveAuth", () => {
    it("should return true when user has valid Google Drive access", async () => {
      const mockAuthProvider = {
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        scope: "https://www.googleapis.com/auth/drive.file",
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      const result = await hasGoogleDriveAuth("user-123");

      expect(result).toBe(true);
      expect(storage.getAuthProvider).toHaveBeenCalledWith("user-123", "google");
    });

    it("should return false when auth provider is null", async () => {
      (storage.getAuthProvider as jest.Mock).mockResolvedValue(null);

      const result = await hasGoogleDriveAuth("user-123");

      expect(result).toBe(false);
    });

    it("should return false when accessToken is missing", async () => {
      const mockAuthProvider = {
        accessToken: null,
        refreshToken: "mock-refresh-token",
        scope: "https://www.googleapis.com/auth/drive.file",
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      const result = await hasGoogleDriveAuth("user-123");

      expect(result).toBe(false);
    });

    it("should return false when drive.file scope is missing", async () => {
      const mockAuthProvider = {
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        scope: "https://www.googleapis.com/auth/userinfo.email",
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      const result = await hasGoogleDriveAuth("user-123");

      expect(result).toBe(false);
    });

    it("should return true when scope includes drive.file among other scopes", async () => {
      const mockAuthProvider = {
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        scope: "https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/drive.file",
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      const result = await hasGoogleDriveAuth("user-123");

      expect(result).toBe(true);
    });

    it("should return false when scope is undefined", async () => {
      const mockAuthProvider = {
        accessToken: "mock-access-token",
        refreshToken: "mock-refresh-token",
        scope: undefined,
      };

      (storage.getAuthProvider as jest.Mock).mockResolvedValue(mockAuthProvider);

      const result = await hasGoogleDriveAuth("user-123");

      expect(result).toBe(false);
    });
  });
});
