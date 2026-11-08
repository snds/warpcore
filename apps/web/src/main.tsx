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
        // Everything the page loads, lazy files and fonts included, whenever it loads them: some arrive
        // before the worker is in charge, and those it can't see for itself.
        const keep = (entries: PerformanceEntryList) => {
          const paths = entries.map((entry) => new URL(entry.name).pathname).filter((path) => path.startsWith("/assets/"));
          if (paths.length) registration.active?.postMessage({ type: "keep-assets", paths });
        };
        new PerformanceObserver((list) => keep(list.getEntries())).observe({ type: "resource", buffered: true });
      })
      .catch(() => {
        // Refused, as in a private window. The app works as before, online only.
      });
  });
}
