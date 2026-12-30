import { mkdir } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Hono, type Handler } from "hono";
import { CONNECTED } from "../devices/connect";
import { signedInPage } from "../connectors/signed-in-page";
import { SignInFailed } from "../linear/sign-in";
import { createDoor } from "./door";
import { holdFolder } from "./lock";
import { webFiles } from "./web";

/** From src/local/ in development, and from dist/, where everything is one file: the folder that holds `api`. */
const apps = import.meta.url.endsWith("/local.ts") ? new URL("../../../", import.meta.url) : new URL("../../", import.meta.url);
const WEB = fileURLToPath(new URL("web/dist", apps));
const ARTIFACT_HOST = fileURLToPath(new URL("artifacts/server.mjs", apps));

/** Where OpenRouter sends the person's browser back to, in the desktop app. */
export const SIGNED_IN = "/signed-in/openrouter";
/** Where an app added in Settings › Connectors sends it back to. */
export const APP_SIGNED_IN = "/signed-in/app";

type ArtifactHost = { createHost: (opts: { appOrigins: string[] }) => Server };
/** What a browser brings back from a sign-in: the state this server gave it, and what it came for. */
type Finish = (state: string, brought: string) => Promise<unknown>;
type FinishApp = (back: URLSearchParams) => Promise<unknown>;
type Api = { fetch: (request: Request, env?: unknown) => Response | Promise<Response> };

/** Where artifacts run: an origin of its own (a second port), so they can't reach the app. */
async function startArtifactHost(appOrigin: string): Promise<{ origin: string; server: Server }> {
  // By path, not bundled: run as its own program, the file starts a server by itself.
  const { createHost } = (await import(pathToFileURL(ARTIFACT_HOST).href)) as ArtifactHost;
  const server = createHost({ appOrigins: [appOrigin] });
  await new Promise<void>((done, failed) => server.once("error", failed).listen(0, "127.0.0.1", done));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}

/** What the desktop app's own server does that nginx, Postgres and Cloudflare Access do on a server. */
export function createLocal({ key, port, databaseUrl, web = WEB }: { key: string; port: number; databaseUrl: string; web?: string }) {
  const door = createDoor({ key, port });
  const folder = databaseUrl.startsWith("pglite:") ? databaseUrl.slice("pglite:".length) : null;
  let held: { release: () => void } | null = null;

  return {
    door,
    /** The app's built files. */
    web,
    /** Where this computer's own files go, beside the database. */
    folder: folder ? dirname(folder) : null,
    /** Before the database opens: its folder, made if it's new, and held by this server alone. */
    claim: async () => {
      if (!folder) return;
      await mkdir(folder, { recursive: true });
      held = await holdFolder(folder);
    },
    /** The app and its API on one address, behind the door. */
    serving: async (api: Api, finishSignIn: Finish | null = null, server: { finish: Finish; changed: () => void } | null = null, finishApp: FinishApp | null = null) => {
      const artifacts = await startArtifactHost(`http://127.0.0.1:${port}`);
      artifacts.server.unref();
      const app = new Hono();
      // A provider's sign-in ends in the person's own browser, which doesn't hold the key. What lets it in is the state
      // this server made for that one sign-in, which works once. It learns only whether it worked, and why not.
      const back = (finish: FinishApp | null): Handler => async (c) => {
        c.header("Cache-Control", "no-store");
        c.header("Referrer-Policy", "no-referrer");
        if (c.req.header("host") !== `127.0.0.1:${port}`) return c.text("Not here.", 403);
        const query = new URL(c.req.url).searchParams;
        let why: string | undefined;
        const failed = (err: unknown) => {
          if (err instanceof SignInFailed) why = err.message;
          return false;
        };
        const done = finish && query.get("state") ? await finish(query).then(() => true, failed) : false;
        // Only the app's own window holds the key. It has no Back button, so there the page has a way out.
        const inApp = door.keyFrom({ host: c.req.header("host"), cookie: c.req.header("cookie") }) === key;
        return c.html(signedInPage(done, inApp ? "/settings/connectors" : undefined, why), done ? 200 : 400);
      };
      const bringing = (finish: Finish | null, field: string): FinishApp | null =>
        finish && (async (query) => {
          const brought = query.get(field);
          if (!brought) throw new Error(`no ${field}`);
          await finish(query.get("state")!, brought);
        });
      app.get(SIGNED_IN, back(bringing(finishSignIn, "code")));
      app.get(CONNECTED, back(bringing(server?.finish ?? null, "sealed")));
      app.get(APP_SIGNED_IN, back(finishApp));
      app.use("*", door.guard);
      app.get("/open", door.open);
      app.all("/api/*", async (c) => {
        const answer = await api.fetch(c.req.raw, c.env);
        // What the person's own server also keeps, changed here.
        if (c.req.method !== "GET" && answer.ok && /^\/api\/(me|projects|sessions|sync\/choices|this-computer\/projects)(\/|$)/.test(c.req.path)) server?.changed();
        return answer;
      });
      app.all("*", webFiles(web, () => artifacts.origin));
      return app.fetch;
    },
    /** Closes the database before the folder is let go, so the next start finds it whole. */
    release: async (close: () => Promise<void>) => {
      await close().finally(() => held?.release());
    },
  };
}
