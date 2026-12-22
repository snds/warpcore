import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { MiddlewareHandler } from "hono";

const TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const EMPTY_ORIGIN = '<meta name="warpcore-artifact-origin" content="">';

/** The web app's files, by the same rules as deploy/nginx.conf, which serves them on a server. */
export function webFiles(root: string, artifactOrigin: () => string): MiddlewareHandler {
  return async (c) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return c.text("", 405);
    let path: string;
    try {
      path = normalize(decodeURIComponent(c.req.path));
    } catch {
      return c.text("", 400);
    }
    const file = join(root, path);
    // `normalize` has already folded away any `..`; this is the check that it did.
    const inside = file.startsWith(root + sep) && !path.includes("\0");
    const type = TYPES[extname(path)];
    const body = inside && type && path !== `${sep}index.html` ? await readFile(file).catch(() => null) : null;
    if (body) {
      // Hashed names never change what they hold. Everything else is asked for again.
      const forever = path.startsWith(`${sep}assets${sep}`);
      return c.body(new Uint8Array(body), 200, {
        "Content-Type": type!,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": forever ? "public, max-age=31536000, immutable" : "no-cache",
      });
    }
    // A missing file must not read as a page; anything else is a place in the app.
    if (type && path !== `${sep}index.html`) return c.text("", 404);
    const page = await readFile(join(root, "index.html"), "utf8");
    return c.html(page.replace(EMPTY_ORIGIN, `<meta name="warpcore-artifact-origin" content="${artifactOrigin()}">`), 200, {
      "Cache-Control": "no-cache",
      // The app is never framed by another page.
      "Content-Security-Policy": "frame-ancestors 'none'",
    });
  };
}
