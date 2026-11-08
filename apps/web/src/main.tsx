import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Shell } from "./shell/shell";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

createRoot(root).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
);

// Keeps the app's own files on the device, so it opens with no connection. Not on a dev server,
// whose files change with every save.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        // What loaded before the worker was in charge, lazy files included, so it opens offline too.
        const paths = performance
          .getEntriesByType("resource")
          .map((entry) => new URL(entry.name).pathname)
          .filter((path) => path.startsWith("/assets/"));
        registration.active?.postMessage({ type: "keep-assets", paths });
      })
      .catch(() => {
        // Refused, as in a private window. The app works as before, online only.
      });
  });
}
