import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./app-icons";
import { buildWatch } from "./shell/build-watch";
import { startDesktopWindow } from "./shell/desktop-window";
import { Shell } from "./shell/shell";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

startDesktopWindow();

createRoot(root).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
);

// Learns when the server has a newer front end, and reloads for it in a quiet moment (shell/build-watch.ts).
buildWatch.start();

// A lazy file that fails to load. After a deploy that's expected: the old build's files are gone from
// the server, and the service worker lets go of them too. The watch reloads, or says to. Any other
// failure is left to throw as it always did.
window.addEventListener("vite:preloadError", () => void buildWatch.lazyFileFailed());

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
