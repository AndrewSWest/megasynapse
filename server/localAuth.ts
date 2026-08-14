import { logger } from "./utils/logger";
import passport from "passport";
import session from "express-session";
import type { Express, RequestHandler } from "express";
import connectPg from "connect-pg-simple";
import { storage } from "./storage";
import { TEST_USERS, seedTestUsers, resetTestUsers, isDevEnvironment, getTestUserById } from "./testUsers";

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 1 week
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });
  return session({
    secret: process.env.SESSION_SECRET || 'local-dev-secret-change-in-production',
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: false,
      maxAge: sessionTtl,
      sameSite: 'lax',
    },
  });
}

export async function setupAuth(app: Express) {
  logger.info('[LocalAuth] setupAuth function called');
  
  if (!isDevEnvironment()) {
    logger.warn('[LocalAuth] Not in dev environment, skipping local auth setup');
    return;
  }

  logger.info('[LocalAuth] Setting up local development authentication');

  app.set("trust proxy", 1);
  app.use(getSession());
  
  app.use(passport.initialize());
  app.use(passport.session());

  passport.serializeUser((user: Express.User, cb) => cb(null, user));
  passport.deserializeUser((user: Express.User, cb) => cb(null, user));

  await seedTestUsers();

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

  app.post("/api/dev/login/:userId", async (req, res) => {
    if (!isDevEnvironment()) {
      return res.status(404).send("Not found");
    }

    const { userId } = req.params;
    const testUser = getTestUserById(userId);

    if (!testUser) {
      return res.status(400).json({ message: "Invalid test user ID" });
    }

    const user = {
      claims: {
        sub: testUser.id,
        email: testUser.email,
        first_name: testUser.firstName,
        last_name: testUser.lastName,
      },
      expires_at: Math.floor(Date.now() / 1000) + (7 * 24 * 60 * 60),
    };

    req.login(user, (err) => {
      if (err) {
        logger.error('[LocalAuth] Login error:', err);
        return res.status(500).json({ message: "Login failed" });
      }
      
      logger.info(`[LocalAuth] Logged in as test user: ${testUser.id}`);
      res.json({ success: true, user: { id: testUser.id, email: testUser.email } });
    });
  });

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
      logger.error('[LocalAuth] Reset test users error:', error);
      res.status(500).json({ success: false, message: "Failed to reset test users", errors: [] });
    }
  });

  app.get("/api/logout", (req, res) => {
    logger.info('[LocalAuth] Logout requested');
    req.logout(() => {
      res.redirect("/");
    });
  });

  app.get("/api/callback", (req, res) => {
    res.redirect("/");
  });
}

export const isAuthenticated: RequestHandler = async (req, res, next) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const user = req.user as any;
  if (!user || !user.claims) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  return next();
};
