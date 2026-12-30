import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { MiddlewareHandler } from "hono";
import type { Identity } from "@warpcore/contracts";
import { ACCESS_HEADER, type AccessVerifier } from "../access";

/**
 * Warpcore on one computer, inside the desktop app. There is no Cloudflare Access in front, so this is the door: the
 * app makes a key at each launch, its window trades it for a cookie at `/open`, and only that window gets in.
 *
 * Listening on loopback isn't enough on its own. Any page in the person's browser can send requests to a local port,
 * and one that points its own name at 127.0.0.1 can read the answers. So three things are checked:
 *   1. Host: this address and nothing else, which a renamed address fails.
 *   2. Origin, when the browser sends one: this address too. Another local port counts as the same site to a cookie.
 *   3. The key.
 * What passes gets the key as its Access token, so the rest of the API checks it like any other sign-in.
 */
export const LOCAL_COOKIE = "warpcore_local";
export const LOCAL_IDENTITY: Identity = { email: "you@this-computer.local", sub: "local" };

type Sent = { host?: string; origin?: string; cookie?: string };

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

const cookieIn = (header: string | undefined) =>
  header
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${LOCAL_COOKIE}=`))
    ?.slice(LOCAL_COOKIE.length + 1);

export function createDoor({ key, port }: { key: string; port: number }) {
  const host = `127.0.0.1:${port}`;
  const verify: AccessVerifier = async (token) => {
    if (!same(token, key)) throw new Error("not this launch's key");
    return LOCAL_IDENTITY;
  };

  const isHere = (headers: Sent) => headers.host === host && (headers.origin === undefined || headers.origin === `http://${host}`);

  /** The key from the window's cookie, for a request that was sent here from here. */
  const keyFrom = (headers: Sent) => (isHere(headers) ? cookieIn(headers.cookie) : undefined);

  /** For a WebSocket: the key goes where live editing looks for a sign-in, and any that came from outside goes. */
  const admit = (headers: IncomingMessage["headers"]) => {
    delete headers[ACCESS_HEADER];
    const cookie = keyFrom(headers);
    if (cookie !== undefined) headers[ACCESS_HEADER] = cookie;
  };

  /** The same for a page or an API call, and turns away what was sent to another name or from another page. */
  const guard: MiddlewareHandler = async (c, next) => {
    const sent = { host: c.req.header("host"), origin: c.req.header("origin"), cookie: c.req.header("cookie") };
    if (!isHere(sent)) return c.text("Not here.", 403);
    const headers = c.req.raw.headers;
    headers.delete(ACCESS_HEADER);
    const cookie = keyFrom(sent);
    if (cookie !== undefined) headers.set(ACCESS_HEADER, cookie);
    await next();
  };

  /**
   * Trades the launch's key for the window's cookie. A session cookie: the next launch has a new key. Lax, as Strict
   * would drop it when a provider's sign-in page comes back here.
   */
  const open: MiddlewareHandler = async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    if (!same(c.req.query("key") ?? "", key)) return c.text("Open Warpcore from its app.", 403);
    c.header("Set-Cookie", `${LOCAL_COOKIE}=${key}; Path=/; HttpOnly; SameSite=Lax`);
    return c.redirect("/", 302);
  };

  return { verify, keyFrom, admit, guard, open };
}

export type Door = ReturnType<typeof createDoor>;
