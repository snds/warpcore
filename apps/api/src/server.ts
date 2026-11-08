import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createAccessVerifier } from "./access";
import { loadConfig } from "./config";
import { connect } from "./db/client";
import { createDocStore } from "./docs/store";
import { createSync } from "./docs/sync";
import { createGateway } from "./gateway";
import { createProviders } from "./providers";
import { createSessionStore } from "./sessions/store";
import { createSealer } from "./sources/seal";
import { createSourceStore } from "./sources/store";

const config = loadConfig();
// Beside dist/ in the image, and beside src/ in development.
const db = await connect(config.databaseUrl, fileURLToPath(new URL("../drizzle", import.meta.url)));
const auth = "devNoAuth" in config.access ? ({ devNoAuth: true } as const) : { verify: createAccessVerifier(config.access) };
const docs = createDocStore(db);
const sync = createSync(docs, auth);
await docs.backfillText();
const app = createApp(
  auth,
  createSessionStore(db),
  config.gateway && createGateway(config.gateway),
  config.providerAdmin && createProviders(config.providerAdmin),
  docs,
  sync.close,
  createSourceStore(db, config.sourcesKey ? createSealer(config.sourcesKey) : null),
);

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  const mode = "devNoAuth" in config.access ? "DEV, no Access check" : `Access team ${config.access.team}`;
  console.log(`warpcore-api listening on ${info.address}:${info.port} (${mode})`);
});

sync.attach(server as never);

// `docker stop` sends this. Node would otherwise exit with edits still waiting to be saved.
process.on("SIGTERM", () => {
  sync.shutDown();
  setTimeout(() => process.exit(0), 500);
});
