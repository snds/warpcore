import { mkdir } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Hono } from "hono";
import { createDoor } from "./door";
import { holdFolder } from "./lock";
import { webFiles } from "./web";

/** From src/local/ in development, and from dist/, where everything is one file: the folder that holds `api`. */
const apps = import.meta.url.endsWith("/local.ts") ? new URL("../../../", import.meta.url) : new URL("../../", import.meta.url);
const WEB = fileURLToPath(new URL("web/dist", apps));
const ARTIFACT_HOST = fileURLToPath(new URL("artifacts/server.mjs", apps));

type ArtifactHost = { createHost: (opts: { appOrigins: string[] }) => Server };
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
    /** Before the database opens: its folder, made if it's new, and held by this server alone. */
    claim: async () => {
      if (!folder) return;
      await mkdir(folder, { recursive: true });
      held = await holdFolder(folder);
    },
    /** The app and its API on one address, behind the door. */
    serving: async (api: Api) => {
      const artifacts = await startArtifactHost(`http://127.0.0.1:${port}`);
      artifacts.server.unref();
      const app = new Hono();
      app.use("*", door.guard);
      app.get("/open", door.open);
      app.all("/api/*", (c) => api.fetch(c.req.raw, c.env));
      app.all("*", webFiles(web, () => artifacts.origin));
      return app.fetch;
    },
    /** Closes the database before the folder is let go, so the next start finds it whole. */
    release: async (close: () => Promise<void>) => {
      await close().finally(() => held?.release());
    },
  };
}
