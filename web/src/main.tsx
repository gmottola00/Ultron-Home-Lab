import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Shipped with the app: no flash of another face, and nothing to fetch from outside the tailnet.
import "@fontsource/rajdhani/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import App from "./App";
import "./index.css";
import { syncPush } from "./lib/push";
import { registerServiceWorker } from "./lib/pwa";

registerServiceWorker();
void syncPush();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
