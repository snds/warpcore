import { createHash } from "node:crypto";
import { Hono } from "hono";
import { html } from "hono/html";
import { z } from "zod";
import { ACCESS_HEADER, type AccessVariables } from "../access";
import { sealFor } from "./envelope";

/** Where the desktop app's own server takes the sign-in back. */
export const CONNECTED = "/signed-in/server";

const Ask = z.object({
  state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  key: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  port: z.coerce.number().int().min(1024).max(65535),
  name: z.string().trim().min(1).max(60).catch("this computer"),
});
type Ask = z.infer<typeof Ask>;

/** Four characters both sides show, so the person can see the page is for the app in front of them. */
export const codeFor = (state: string, key: string) => createHash("sha256").update(`${state}.${key}`).digest("hex").slice(0, 4).toUpperCase();

const page = (title: string, body: unknown) =>
  html`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${title}</title><body style="font: 16px/1.5 system-ui; display: grid; place-content: center; min-height: 90vh; margin: 0; padding: 0 24px; text-align: center"><main style="max-width: 26rem"><h1 style="font-size: 22px; margin: 0">${title}</h1>${body}</main></body></html>`;

/**
 * Signing the desktop app in to this server. The person's own browser opens this page, already through Cloudflare
 * Access, and they press Connect; their sign-in then goes to the app on that same computer (127.0.0.1), sealed for it.
 * The app has no more than they do, for no longer than Access said.
 *
 * `off` in the desktop app's own server, which has no sign-in of this kind to give.
 */
export function connectRoutes({ off }: { off: boolean }) {
  return new Hono<{ Variables: AccessVariables }>()
    .use("*", async (c, next) => {
      if (off) return c.text("Not here.", 404);
      c.header("Cache-Control", "no-store");
      c.header("Referrer-Policy", "no-referrer");
      // No script runs here, and no page can frame it to steal the press.
      c.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'");
      await next();
    })
    .get("/", (c) => {
      const ask = Ask.safeParse(c.req.query());
      if (!ask.success) return c.html(page("This link isn't complete", html`<p>Go back to Warpcore on your computer and try again.</p>`), 400);
      const { name, ...sent } = ask.data;
      return c.html(
        page(
          "Connect Warpcore on your computer?",
          html`<p>${name} will use Warpcore as <b>${c.get("identity").email}</b>.</p>
            <p>Check that the app shows <b style="font-family: ui-monospace, monospace">${codeFor(sent.state, sent.key)}</b></p>
            <form method="post">
              ${Object.entries(sent).map(([field, value]) => html`<input type="hidden" name="${field}" value="${String(value)}">`)}
              <button style="font: inherit; padding: 8px 20px">Connect</button>
            </form>`,
        ),
      );
    })
    .post("/", async (c) => {
      // Only this page's own button: another site's form would say `cross-site`.
      const token = c.req.header(ACCESS_HEADER);
      if (!token || c.req.header("sec-fetch-site") !== "same-origin") return c.text("Not from here.", 403);
      const ask = Ask.safeParse(await c.req.parseBody().catch(() => null));
      if (!ask.success) return c.text("Not complete.", 400);
      const { state, key, port }: Ask = ask.data;
      let sealed: string;
      try {
        sealed = sealFor(key, state, token);
      } catch {
        return c.text("Not complete.", 400);
      }
      return c.redirect(`http://127.0.0.1:${port}${CONNECTED}?${new URLSearchParams({ state, sealed })}`, 303);
    });
}
