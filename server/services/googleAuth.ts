import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { logger } from '../utils/logger';

if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
  throw new Error('Google OAuth credentials not configured');
}

// Debug logging for credentials (safely show first/last 4 chars only)
logger.info('Google OAuth setup:');
logger.info('Client ID:', process.env.GOOGLE_CLIENT_ID?.substring(0, 4) + '...' + process.env.GOOGLE_CLIENT_ID?.slice(-4));
logger.info('Client Secret configured:', process.env.GOOGLE_CLIENT_SECRET ? 'Yes' : 'No');

// Create a function to get the callback URL dynamically
function getCallbackURL() {
  // Multiple ways to detect production environment
  const isProduction = process.env.REPLIT_DEPLOYMENT === '1' || 
                      process.env.NODE_ENV === 'production' ||
                      // Also check if we have production domains (they end with .replit.app)
                      (process.env.REPLIT_DOMAINS && process.env.REPLIT_DOMAINS.includes('.replit.app'));
  
  // Always prefer REPLIT_DOMAINS if available and looks like production
  const domains = process.env.REPLIT_DOMAINS;
  if (domains && domains.includes('.replit.app')) {
    // Find the .replit.app domain specifically (not just the first domain)
    const domainList = domains.split(',').map(d => d.trim());
    const appDomain = domainList.find(d => d.endsWith('.replit.app')) || domainList[0];
    const callbackURL = `https://${appDomain}/api/auth/google/callback`;
    logger.info('Google OAuth callback URL (PRODUCTION):', callbackURL);
    logger.info('Environment check:', {
      REPLIT_DEPLOYMENT: process.env.REPLIT_DEPLOYMENT,
      NODE_ENV: process.env.NODE_ENV,
      REPLIT_DOMAINS: process.env.REPLIT_DOMAINS,
      domainList: domainList,
      selectedDomain: appDomain,
      detectedAsProduction: isProduction
    });
    logger.info('Make sure this URL is added to your Google Cloud Console OAuth app under "Authorized redirect URIs"');
    return callbackURL;
  }
  
  // In development, use REPLIT_DEV_DOMAIN
  const devDomain = process.env.REPLIT_DEV_DOMAIN;
  if (devDomain) {
    const callbackURL = `https://${devDomain}/api/auth/google/callback`;
    logger.info('Google OAuth callback URL (DEVELOPMENT):', callbackURL);
    logger.info('Environment check:', {
      REPLIT_DEPLOYMENT: process.env.REPLIT_DEPLOYMENT,
      NODE_ENV: process.env.NODE_ENV,
      REPLIT_DOMAINS: process.env.REPLIT_DOMAINS,
      REPLIT_DEV_DOMAIN: process.env.REPLIT_DEV_DOMAIN,
      detectedAsProduction: isProduction
    });
    logger.info('Make sure this URL is added to your Google Cloud Console OAuth app under "Authorized redirect URIs"');
    return callbackURL;
  }
  
  // Final fallback for local development
  logger.info('Google OAuth callback URL (LOCAL):', 'http://localhost:5000/api/auth/google/callback');
  return 'http://localhost:5000/api/auth/google/callback';
}

// PRIMARY STRATEGY: Basic login (profile + email only)
// This is used for initial user authentication
// Uses unified callback at /api/auth/google/callback
passport.use('google-login', new GoogleStrategy({
  clientID: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  callbackURL: getCallbackURL(),
  scope: ['profile', 'email'],
  // Include granted scopes parameter for incremental authorization compliance
  authorizationParams: {
    include_granted_scopes: 'true',
    access_type: 'offline'
  }
}, async (accessToken: any, refreshToken: any, profile: any, done: any) => {
  try {
    // Return user profile for session creation
    return done(null, { accessToken, refreshToken, profile, flow: 'login' });
  } catch (error) {
    return done(error);
  }
}));

// INCREMENTAL STRATEGY: Drive access
// This adds drive.file scope to existing login using incremental authorization
// Uses unified callback at /api/auth/google/callback
passport.use('google-drive', new GoogleStrategy({
  clientID: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  callbackURL: getCallbackURL(),
  scope: ['profile', 'email', 'https://www.googleapis.com/auth/drive.file'],
  // Include previously granted scopes for incremental authorization
  authorizationParams: {
    include_granted_scopes: 'true',
    access_type: 'offline',
    prompt: 'consent'
  }
}, async (accessToken: any, refreshToken: any, profile: any, done: any) => {
  try {
    return done(null, { accessToken, refreshToken, profile, flow: 'drive' });
  } catch (error) {
    return done(error);
  }
}));

export { passport };
