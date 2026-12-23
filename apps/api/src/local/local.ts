import { mkdir } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Hono, type Handler } from "hono";
import { CONNECTED } from "../devices/connect";
import { createDoor } from "./door";
import { holdFolder } from "./lock";
import { webFiles } from "./web";

/** From src/local/ in development, and from dist/, where everything is one file: the folder that holds `api`. */
const apps = import.meta.url.endsWith("/local.ts") ? new URL("../../../", import.meta.url) : new URL("../../", import.meta.url);
const WEB = fileURLToPath(new URL("web/dist", apps));
const ARTIFACT_HOST = fileURLToPath(new URL("artifacts/server.mjs", apps));

/** Where OpenRouter sends the person's browser back to, in the desktop app. */
export const SIGNED_IN = "/signed-in/openrouter";
const page = (title: string, line: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${title}</title><body style="font: 16px/1.5 system-ui; display: grid; place-content: center; min-height: 90vh; text-align: center"><h1 style="font-size: 22px; margin: 0">${title}</h1><p>${line}</p></body></html>`;

type ArtifactHost = { createHost: (opts: { appOrigins: string[] }) => Server };
/** What a browser brings back from a sign-in: the state this server gave it, and what it came for. */
type Finish = (state: string, brought: string) => Promise<unknown>;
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
    /** Where this computer's own files go, beside the database. */
    folder: folder ? dirname(folder) : null,
    /** Before the database opens: its folder, made if it's new, and held by this server alone. */
    claim: async () => {
      if (!folder) return;
      await mkdir(folder, { recursive: true });
      held = await holdFolder(folder);
    },
    /** The app and its API on one address, behind the door. */
    serving: async (api: Api, finishSignIn: Finish | null = null, server: { finish: Finish; changed: () => void } | null = null) => {
      const artifacts = await startArtifactHost(`http://127.0.0.1:${port}`);
      artifacts.server.unref();
      const app = new Hono();
      // A provider's sign-in ends in the person's own browser, which doesn't hold the key. What lets it in is the state
      // this server made for that one sign-in, which works once. It learns only whether it worked.
      const back = (finish: Finish | null, field: string): Handler => async (c) => {
        c.header("Cache-Control", "no-store");
        c.header("Referrer-Policy", "no-referrer");
        if (c.req.header("host") !== `127.0.0.1:${port}`) return c.text("Not here.", 403);
        const { state, [field]: brought } = c.req.query();
        const done = finish && state && brought ? await finish(state, brought).then(() => true, () => false) : false;
        return c.html(page(done ? "You're signed in" : "That sign-in didn't finish", done ? "You can go back to Warpcore." : "Go back to Warpcore and try again."), done ? 200 : 400);
      };
      app.get(SIGNED_IN, back(finishSignIn, "code"));
      app.get(CONNECTED, back(server?.finish ?? null, "sealed"));
      app.use("*", door.guard);
      app.get("/open", door.open);
      app.all("/api/*", async (c) => {
        const answer = await api.fetch(c.req.raw, c.env);
        // What the person's own server also keeps, changed here.
        if (c.req.method !== "GET" && answer.ok && /^\/api\/(me|projects|sessions|this-computer\/projects)(\/|$)/.test(c.req.path)) server?.changed();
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
