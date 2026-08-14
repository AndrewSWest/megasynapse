import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { initConfig } from "./config";

// Initialize config from backend before rendering the app
// This ensures frontend and backend agree on auth provider
// Errors are handled in initConfig() with a safe default fallback to 'google'
initConfig().then(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
