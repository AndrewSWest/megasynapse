// Shared configuration constants

// Available AI models for chat responses
export const AVAILABLE_MODELS = [
  "gpt-5",
  "gpt-4o",
  "gpt-4o-mini", 
  "gpt-4-turbo",
  "gpt-3.5-turbo"
] as const;

export type AvailableModel = typeof AVAILABLE_MODELS[number];

// Default to gpt-5 for all environments
export const DEFAULT_MODEL: AvailableModel = "gpt-5";

// Check if a model string is valid
export function isValidModel(model: any): model is AvailableModel {
  return typeof model === "string" && AVAILABLE_MODELS.includes(model as AvailableModel);
}

// Environment configuration
// Single source of truth: backend detects environment and shares with frontend
export const AUTH_PROVIDERS = ["google", "local"] as const;
export type AuthProvider = typeof AUTH_PROVIDERS[number];

// Detect which auth provider to use based on environment
// This runs on the backend and is exposed to frontend via /api/config/auth-provider endpoint
export function detectAuthProvider(): AuthProvider {
  // Use Google OAuth when running on Replit (development or deployed)
  // Use local auto-login only when running on actual localhost
  return process.env.REPLIT_DOMAINS ? "google" : "local";
}