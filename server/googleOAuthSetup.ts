import passport from "passport";
import session from "express-session";
import type { Express } from "express";
import connectPg from "connect-pg-simple";
import { storage } from "./storage";
import { logger } from "./utils/logger";
import { TEST_USERS, seedTestUsers, resetTestUsers, isDevEnvironment, getTestUserById } from "./testUsers";

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week

  if (!process.env.SESSION_SECRET) {
    throw new Error("SESSION_SECRET environment variable is required");
  }

  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });
  return session({
    secret: process.env.SESSION_SECRET,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      maxAge: sessionTtl,
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    },
  });
}

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());
  app.use(passport.initialize());
  app.use(passport.session());

  // Serialize user to session
  passport.serializeUser((user: any, done) => {
    // Store just the userId in the session
    done(null, user.userId || user.id);
  });

  // Deserialize user from session
  passport.deserializeUser(async (userId: string, done) => {
    try {
      // Look up user in database by userId
      const user = await storage.getUser(userId);
      if (!user) {
        return done(null, false);
      }
      // Return user object with claims structure for compatibility with existing code
      done(null, {
        claims: {
          sub: user.id,
          email: user.email,
          first_name: user.firstName,
          last_name: user.lastName,
          profile_image_url: user.profileImageUrl,
        },
      });
    } catch (error) {
      done(error);
    }
  });

  // Dev-only: Seed test users and add dev login endpoints
  if (isDevEnvironment()) {
    logger.info("[GoogleOAuth] Dev mode detected, seeding test users...");
    await seedTestUsers();

    // List available test users
    app.get("/api/dev/test-users", (req, res) => {
      if (!isDevEnvironment()) {
        return res.status(404).send("Not found");
      }

      const users = TEST_USERS.map((u) => ({
        id: u.id,
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        description: u.description,
        subscriptionStatus: u.subscription?.status || "none",
        planTier: u.subscription?.planTier || null,
      }));

      res.json({ users });
    });

    // Login as a specific test user
    app.post("/api/dev/login/:userId", async (req, res) => {
      if (!isDevEnvironment()) {
        return res.status(404).send("Not found");
      }

      const { userId } = req.params;
      const testUser = getTestUserById(userId);

      if (!testUser) {
        return res.status(400).json({ message: "Invalid test user ID" });
      }

      // Pass an object with id field so serializeUser can extract it correctly
      req.login({ id: testUser.id, userId: testUser.id }, (err) => {
        if (err) {
          logger.error("[DevLogin] Login error:", err);
          return res.status(500).json({ message: "Login failed" });
        }
        
        logger.info(`[DevLogin] Logged in as test user: ${testUser.id}`);
        res.json({ success: true, user: { id: testUser.id, email: testUser.email } });
      });
    });

    // Reset test users to original state (including Stripe cleanup)
    app.post("/api/dev/reset-test-users", async (req, res) => {
      if (!isDevEnvironment()) {
        return res.status(404).send("Not found");
      }

      try {
        const result = await resetTestUsers();
        res.json({ 
          success: result.success, 
          message: result.message,
          errors: result.errors,
          stripeCleanup: result.stripeCleanup,
          seedResult: result.seedResult,
        });
      } catch (error) {
        logger.error("[DevLogin] Reset test users error:", error);
        res.status(500).json({ success: false, message: "Failed to reset test users", errors: [] });
      }
    });

    logger.info("[GoogleOAuth] Dev login endpoints registered");
  }
}

// Middleware to check if user is authenticated
export function isAuthenticated(req: any, res: any, next: any) {
  if (req.isAuthenticated()) {
    return next();
  }
  res.status(401).json({ message: "Unauthorized" });
}
