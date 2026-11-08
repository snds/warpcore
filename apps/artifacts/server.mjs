// The artifact host: the one page agent-made artifacts run in, on an origin of its own.
//
// It stores nothing. The app, which is behind Cloudflare Access, frames this page in a sandboxed
// iframe and posts it the artifact's HTML and the app's theme; this page puts them on screen. So the
// host has no artifacts to leak, no sign-in, sets no cookies and has no route to the API.
//
// The boundary is the browser's, stacked three deep:
//   1. Its own origin, so the app's storage and non-cookie state are out of reach.
//   2. `sandbox allow-scripts`, on the iframe and again in the CSP, so the page's origin is opaque even
//      when opened directly: no cookies, no storage, nothing that counts as this host or the app.
//   3. A CSP that fetches nothing: no connect, no remote images, fonts or scripts, no forms, no frames.
//      Requests to /api can't leave the page, with or without cookies.
//
// No dependencies, and no logging of what's posted. Runs in deploy/compose.yaml as `artifacts`.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const ORIGIN_SHAPE = /^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?$/;

/** Origins allowed to frame the page and post to it. Exact origins only: no wildcards, no paths. */
export function parseOrigins(value) {
  const origins = String(value ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (origins.length === 0) throw new Error("ARTIFACT_APP_ORIGINS needs at least one origin, such as https://warpcore.example.com");
  for (const origin of origins) {
    if (!ORIGIN_SHAPE.test(origin)) throw new Error(`Not an origin: ${origin}`);
  }
  return origins;
}

export function contentSecurityPolicy(appOrigins) {
  return [
    "default-src 'none'",
    // Artifacts are single files, so their scripts and styles are inline. Nothing loads from anywhere.
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "media-src data: blob:",
    "font-src data:",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "worker-src 'none'",
    "manifest-src 'none'",
    "object-src 'none'",
    `frame-ancestors ${appOrigins.join(" ")}`,
    "sandbox allow-scripts",
  ].join("; ");
}

const PERMISSIONS = [
  "accelerometer", "autoplay", "camera", "clipboard-read", "clipboard-write", "display-capture", "encrypted-media",
  "fullscreen", "geolocation", "gyroscope", "hid", "magnetometer", "microphone", "midi", "payment", "publickey-credentials-get",
  "screen-wake-lock", "serial", "usb", "xr-spatial-tracking",
].map((feature) => `${feature}=()`).join(", ");

export function headersFor(appOrigins) {
  return {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": contentSecurityPolicy(appOrigins),
    "permissions-policy": PERMISSIONS,
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "cross-origin-opener-policy": "same-origin",
    "cache-control": "no-cache",
  };
}

/**
 * The page. Its script keeps to itself: one message from the parent with the HTML, any number with
 * the theme. It answers with `ready` and the content's height, so the app can size the frame.
 * Everything posted is data: the HTML is the artifact, and runs here because here is where it can't
 * hurt; tokens are only ever set as CSS custom properties.
 */
export function runnerPage(appOrigins) {
  const allowed = JSON.stringify(appOrigins).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Artifact</title>
<style>
html { color-scheme: light; }
html.dark { color-scheme: dark; }
body { margin: 0; display: flow-root; overflow-wrap: anywhere; background: var(--background, Canvas); color: var(--foreground, CanvasText); font-family: var(--font-sans, system-ui, sans-serif); line-height: 1.5; }
img, svg, video, canvas { max-width: 100%; height: auto; }
</style>
<script>
(() => {
  const ALLOWED = ${allowed};
  const TOKEN = /^--[A-Za-z0-9_-]{1,80}$/;
  const MAX_TOKENS = 4000;
  let loaded = false;

  const post = (message) => parent.postMessage(message, "*");

  function applyTheme(theme, tokens) {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    if (!tokens || typeof tokens !== "object") return;
    let count = 0;
    for (const [name, value] of Object.entries(tokens)) {
      if (++count > MAX_TOKENS) break;
      if (TOKEN.test(name) && typeof value === "string" && value.length < 2000) root.style.setProperty(name, value);
    }
  }

  async function applyFonts(fonts) {
    if (!Array.isArray(fonts)) return;
    for (const font of fonts.slice(0, 8)) {
      if (!font || typeof font.family !== "string" || !(font.data instanceof ArrayBuffer)) continue;
      try {
        const face = new FontFace(font.family, font.data, typeof font.descriptors === "object" ? font.descriptors : {});
        document.fonts.add(await face.load());
      } catch {
        // The fallback in --font-sans stands in.
      }
    }
  }

  function load(html) {
    loaded = true;
    // Scripts in a contextual fragment run when they're added, in order.
    const fragment = document.createRange().createContextualFragment(String(html));
    document.body.replaceChildren(fragment);
    reportHeight();
  }

  let lastHeight = -1;
  function reportHeight() {
    const height = Math.ceil(document.body.scrollHeight);
    if (height === lastHeight) return;
    lastHeight = height;
    post({ type: "warpcore:artifact-height", height });
  }

  addEventListener("message", (event) => {
    if (event.source !== parent || !ALLOWED.includes(event.origin)) return;
    const data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "warpcore:artifact-theme") {
      applyTheme(data.theme, data.tokens);
      applyFonts(data.fonts);
    } else if (data.type === "warpcore:artifact-load" && !loaded) {
      applyTheme(data.theme, data.tokens);
      applyFonts(data.fonts);
      load(data.html);
    }
  });

  addEventListener("DOMContentLoaded", () => {
    new ResizeObserver(reportHeight).observe(document.body);
    post({ type: "warpcore:artifact-ready" });
  });
})();
</script>
</head>
<body></body>
</html>
`;
}

export function createHost({ appOrigins }) {
  const page = runnerPage(appOrigins);
  const headers = headersFor(appOrigins);
  return createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://host").pathname;
    const send = (status, body, extra = {}) => {
      res.writeHead(status, { "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    if (req.method !== "GET" && req.method !== "HEAD") return send(405, "", { allow: "GET, HEAD" });
    if (path === "/health") return send(200, "ok", { "content-type": "text/plain" });
    if (path === "/" || path === "/frame") return send(200, page, headers);
    return send(404, "", { "content-type": "text/plain" });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const appOrigins = parseOrigins(process.env.ARTIFACT_APP_ORIGINS);
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? "0.0.0.0";
  createHost({ appOrigins }).listen(port, host, () => {
    console.log(`artifact host on ${host}:${port}, framed by ${appOrigins.join(", ")}`);
  });
}
