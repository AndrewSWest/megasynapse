import { Router } from "express";
import { passport } from "../services/googleAuth";
import { storage } from "../storage";
import { logger } from "../utils/logger";
import { buildOAuthOptions } from "../utils/oauthHelpers";
import { getUserFriendlyErrorMessage, calculateNextRetryTime } from "../utils/syncHelpers";
import { isAuthError } from "../utils/errorClassification";
import type { RouteDependencies } from "../routes";
import * as authController from "../controllers/authController";

export default function createAuthRoutes(
  isAuthenticated: any,
  authProvider: string,
  deps?: RouteDependencies
) {
  const router = Router();

  // Public config endpoint (no auth required)
  router.get("/config/auth-provider", (req, res) => {
    res.json({ authProvider });
  });

  // Google OAuth login (primary authentication)
  router.get("/auth/google/login", (req: any, res, next) => {
    // If user is already authenticated, skip OAuth and redirect
    if (req.isAuthenticated()) {
      logger.info("[Auth] User already authenticated, skipping OAuth flow");
      
      // Check for returnTo and redirect there, otherwise go to landing
      let returnTo = req.query.returnTo as string | undefined;
      if (returnTo) {
        try {
          returnTo = decodeURIComponent(returnTo);
        } catch (e) {
          // If decoding fails, use as-is
        }
      }
      
      if (returnTo && returnTo.startsWith('/')) {
        return res.redirect(returnTo);
      }
      return res.redirect("/");
    }

    // Store returnTo in session for post-login redirect
    if (req.query.returnTo) {
      req.session.returnTo = req.query.returnTo as string;
    }

    const baseOptions = {
      accessType: "offline",
      prompt: "select_account",
      include_granted_scopes: true,
    };

    const authOptions = buildOAuthOptions(baseOptions, req.query);
    passport.authenticate("google-login", authOptions)(req, res, next);
  });

  // Get current user
  router.get("/auth/user", isAuthenticated, authController.getCurrentUser);

  // Logout
  router.get("/logout", (req: any, res) => {
    req.logout((err: any) => {
      if (err) {
        logger.error("Logout error:", err);
        return res.status(500).json({ message: "Logout failed" });
      }
      req.session.destroy((err: any) => {
        if (err) {
          logger.error("Session destroy error:", err);
        }
        res.redirect("/");
      });
    });
  });

  // Google Drive OAuth routes (incremental authorization)
  router.get("/auth/google", isAuthenticated, (req: any, res, next) => {
    try {
      const userId = req.user.claims.sub;

      // Log OAuth initiation for debugging
      logger.info("Google OAuth initiated:", {
        userId: userId,
        sessionID: req.sessionID,
        isPopup: req.query.popup === "true",
        userAgent: req.get("User-Agent"),
        timestamp: new Date().toISOString(),
      });

      // Store user ID in session for the OAuth callback
      req.session.pendingUserId = userId;
      // Add popup mode parameter
      req.session.isPopupMode = req.query.popup === "true";

      // Force session save to ensure data persists
      req.session.save((err: any) => {
        if (err) {
          logger.error("Session save error during OAuth initiation:", err);
          return res.status(500).json({ message: "Session error occurred" });
        }

        const baseOptions = {
          accessType: "offline",
          prompt: "consent select_account",
          include_granted_scopes: true,
        };

        const authOptions = buildOAuthOptions(baseOptions, req.query);
        passport.authenticate("google-drive", authOptions)(req, res, next);
      });
    } catch (error) {
      logger.error("Error initiating Google OAuth:", error);
      res.status(500).json({ message: "Failed to initiate OAuth" });
    }
  });

  // Unified Google OAuth callback - handles both login and Drive flows
  router.get("/auth/google/callback", async (req: any, res, next) => {
    // Determine which flow this is by checking session
    const isDriveFlow = !!req.session.pendingUserId;
    const strategy = isDriveFlow ? "google-drive" : "google-login";

    // Authenticate with the appropriate strategy
    passport.authenticate(
      strategy,
      {
        session: false,
        failureRedirect: isDriveFlow
          ? "/api/auth/google/error"
          : "/?login_error=true",
      },
      async (err: any, user: any, info: any) => {
        if (err || !user) {
          logger.error("OAuth authentication failed:", err || info);

          // Clean up session state on failure
          if (isDriveFlow) {
            delete req.session.pendingUserId;
            delete req.session.isPopupMode;
          }

          return isDriveFlow
            ? res.redirect("/api/auth/google/error")
            : res.redirect("/?login_error=true");
        }

        try {
          const { accessToken, refreshToken, profile } = user;
          const googleEmail = profile?.emails?.[0]?.value || profile?.email;
          const providerUserId = profile?.id || profile?.sub;

          if (isDriveFlow) {
            // DRIVE FLOW: Update Drive tokens for existing authenticated user
            logger.info("Drive OAuth callback received:", {
              user: "present",
              session: "present",
              sessionID: req.sessionID,
              accessToken: accessToken ? "present" : "missing",
              refreshToken: refreshToken ? "present" : "missing",
              timestamp: new Date().toISOString(),
            });

            const userId = req.session.pendingUserId;
            const isPopupMode = req.session.isPopupMode;

            if (!userId) {
              logger.error(
                "No pending user ID in session - session data may have been lost:",
                {
                  sessionID: req.sessionID,
                  sessionKeys: Object.keys(req.session || {}),
                  userAgent: req.get("User-Agent"),
                  timestamp: new Date().toISOString(),
                },
              );

              if (isPopupMode) {
                res.send(`
                <script>
                  window.opener.postMessage({ 
                    type: 'GOOGLE_AUTH_ERROR', 
                    error: 'Session expired during authentication. Please try again.' 
                  }, '*');
                  window.close();
                </script>
              `);
              } else {
                res.redirect("/?google_error=session_expired");
              }
              return;
            }

            // Clean up session state immediately to prevent stuck sessions
            delete req.session.pendingUserId;
            delete req.session.isPopupMode;

            // Upsert auth provider record for Google Drive
            await storage.upsertAuthProvider({
              userId,
              provider: "google",
              providerUserId,
              accessToken,
              refreshToken,
              scope: "https://www.googleapis.com/auth/drive.file",
            });

            // Return success immediately, then sync in background
            if (isPopupMode) {
              res.send(`
            <script>
              window.opener.postMessage({ type: 'GOOGLE_AUTH_SUCCESS' }, '*');
              window.close();
            </script>
          `);
            } else {
              res.redirect("/?google_connected=true");
            }

            // Sync Drive in background
            (async () => {
              let syncResults = {
                success: false,
                documentsUpdated: 0,
                error: null as string | null,
              };

              try {
                const {
                  initializeDriveSync,
                  registerDriveWatch,
                  syncDriveChanges,
                  processChanges,
                } = await import("../services/driveChanges");

                const authProvider = await storage.getAuthProvider(
                  userId,
                  "google",
                );
                if (authProvider?.driveStartPageToken) {
                  try {
                    logger.info(
                      `[OAuth] Syncing changes for reconnected user ${userId}`,
                    );
                    const result = await syncDriveChanges(
                      userId,
                      accessToken,
                      refreshToken,
                    );

                    if (result.changes.length > 0) {
                      const contentSyncService = deps?.getContentSyncService();
                      if (!contentSyncService) {
                        throw new Error("ContentSyncService not initialized");
                      }
                      await processChanges(
                        userId,
                        result.changes,
                        contentSyncService,
                      );
                      syncResults.documentsUpdated = result.changes.length;
                      logger.info(
                        `[OAuth] Processed ${result.changes.length} changes for user ${userId}`,
                      );
                    }

                    await storage.updateAuthProvider(userId, "google", {
                      driveStartPageToken: result.newStartPageToken,
                      lastDriveSyncAt: new Date(),
                      lastSyncError: null,
                      lastSyncErrorAt: null,
                      consecutiveSyncFailures: 0,
                    });

                    syncResults.success = true;
                  } catch (error: any) {
                    const hasAuthFailure =
                      isAuthError(error) ||
                      !authProvider.driveStartPageToken;

                    if (hasAuthFailure) {
                      logger.info(
                        `[OAuth] Initializing fresh Drive sync for user ${userId}`,
                      );
                      await initializeDriveSync(
                        userId,
                        accessToken,
                        refreshToken,
                      );
                      syncResults.success = true;

                      await storage.updateAuthProvider(userId, "google", {
                        lastSyncError: null,
                        lastSyncErrorAt: null,
                        consecutiveSyncFailures: 0,
                      });
                    } else {
                      throw error;
                    }
                  }
                } else {
                  logger.info(
                    `[OAuth] Initializing Drive sync for new user ${userId}`,
                  );
                  await initializeDriveSync(userId, accessToken, refreshToken);
                  syncResults.success = true;

                  await storage.updateAuthProvider(userId, "google", {
                    lastSyncError: null,
                    lastSyncErrorAt: null,
                    consecutiveSyncFailures: 0,
                  });
                }

                try {
                  await registerDriveWatch(userId, accessToken, refreshToken);
                  logger.info(
                    `[OAuth] Watch channel registered for user ${userId}`,
                  );
                } catch (error) {
                  logger.warn(
                    `[OAuth] Failed to register watch channel for user ${userId}:`,
                    error,
                  );
                }
              } catch (error: any) {
                logger.error(
                  `[OAuth] Error during Drive sync for user ${userId}:`,
                  error,
                );
                syncResults.error = error.message || "Failed to sync Drive";

                const authProvider = await storage.getAuthProvider(
                  userId,
                  "google",
                );
                const consecutiveFailures =
                  (authProvider?.consecutiveSyncFailures || 0) + 1;

                await storage.updateAuthProvider(userId, "google", {
                  lastSyncError: syncResults.error,
                  lastSyncErrorAt: new Date(),
                  consecutiveSyncFailures: consecutiveFailures,
                });
              }

              logger.info(
                `[OAuth] Sync completed for user ${userId}:`,
                syncResults,
              );
            })();
          } else {
            // LOGIN FLOW: Create/update user and establish session
            logger.info("Login OAuth callback received:", {
              googleEmail,
              providerUserId,
              timestamp: new Date().toISOString(),
            });

            if (!googleEmail) {
              logger.error("No email in Google profile");
              return res.redirect("/?login_error=no_email");
            }

            const existingAuth = await storage.getAuthProviderByProviderUserId(
              "google",
              providerUserId,
            );

            let userId: string;
            if (existingAuth) {
              userId = existingAuth.userId;
              await storage.updateAuthProvider(userId, "google", {
                accessToken,
                refreshToken,
                scope: "profile email",
              });
            } else {
              const existingUser = await storage.getUserByEmail(googleEmail);

              if (existingUser) {
                userId = existingUser.id;
                await storage.upsertAuthProvider({
                  userId,
                  provider: "google",
                  providerUserId,
                  accessToken,
                  refreshToken,
                  scope: "profile email",
                });
              } else {
                const newUser = await storage.upsertUser({
                  email: googleEmail,
                  firstName: profile.name?.givenName,
                  lastName: profile.name?.familyName,
                  profileImageUrl: profile.photos?.[0]?.value,
                });
                userId = newUser.id;

                await storage.upsertAuthProvider({
                  userId,
                  provider: "google",
                  providerUserId,
                  accessToken,
                  refreshToken,
                  scope: "profile email",
                });
              }
            }

            req.login({ userId }, (loginErr: any) => {
              if (loginErr) {
                logger.error("Login error:", loginErr);
                return res.redirect("/?login_error=true");
              }
              
              // Check for returnTo in session and redirect there
              let returnTo = req.session.returnTo;
              delete req.session.returnTo;
              
              // Decode the returnTo URL if it was encoded
              if (returnTo) {
                try {
                  returnTo = decodeURIComponent(returnTo);
                } catch (e) {
                  // If decoding fails, use as-is
                }
              }
              
              if (returnTo && returnTo.startsWith('/')) {
                res.redirect(returnTo);
              } else {
                res.redirect("/");
              }
            });
          }
        } catch (error) {
          logger.error("Google OAuth callback error:", error);

          if (isDriveFlow) {
            const isPopupMode = req.query.popup === "true";

            if (isPopupMode) {
              res.send(`
              <script>
                window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: 'Authentication failed' }, '*');
                window.close();
              </script>
            `);
            } else {
              res.redirect("/?google_error=true");
            }
          } else {
            res.redirect("/?login_error=true");
          }
        }
      },
    )(req, res, next);
  });

  // OAuth error handler
  router.get("/auth/google/error", (req, res) => {
    logger.error("Google OAuth authentication failed");
    res.send(`
      <script>
        window.opener.postMessage({ 
          type: 'GOOGLE_AUTH_ERROR', 
          error: 'Google OAuth authentication failed. Please check your Google Cloud Console configuration.' 
        }, '*');
        window.close();
      </script>
    `);
  });

  // Get sync status
  router.get(
    "/auth/google/sync-status",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        const authProvider = await storage.getAuthProvider(userId, "google");

        if (!authProvider) {
          return res
            .status(404)
            .json({ message: "Google Drive not connected" });
        }

        const consecutiveFailures = authProvider.consecutiveSyncFailures || 0;
        const hasPersistentError = consecutiveFailures >= 3;

        const errorInfo = getUserFriendlyErrorMessage(
          hasPersistentError ? authProvider.lastSyncError : null,
        );

        const nextRetryAt = calculateNextRetryTime(
          authProvider.lastDriveSyncAt,
          authProvider.lastSyncErrorAt,
          consecutiveFailures,
          errorInfo.retryable,
        );

        res.json({
          lastSyncAt: authProvider.lastDriveSyncAt,
          lastError: hasPersistentError ? authProvider.lastSyncError : null,
          lastErrorAt: hasPersistentError ? authProvider.lastSyncErrorAt : null,
          consecutiveFailures,
          hasPersistentError,
          errorType: hasPersistentError ? errorInfo.type : null,
          errorMessage: hasPersistentError ? errorInfo.message : null,
          retryable: errorInfo.retryable,
          nextRetryAt,
        });
      } catch (error) {
        logger.error("Error getting sync status:", error);
        res.status(500).json({ message: "Failed to get sync status" });
      }
    },
  );

  // Disconnect Google Drive
  router.post(
    "/auth/google/disconnect",
    isAuthenticated,
    async (req: any, res) => {
      try {
        const userId = req.user.claims.sub;
        await storage.updateAuthProvider(userId, "google", {
          accessToken: null,
          refreshToken: null,
          scope: null,
          driveStartPageToken: null,
          driveWatchChannelId: null,
          driveWatchExpiration: null,
          lastDriveSyncAt: null,
          lastSyncError: null,
          lastSyncErrorAt: null,
          consecutiveSyncFailures: 0,
        });
        res.json({ message: "Google Drive disconnected" });
      } catch (error) {
        logger.error("Error disconnecting Google Drive:", error);
        res.status(500).json({ message: "Failed to disconnect Google Drive" });
      }
    },
  );

  return router;
}
