import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createAccessVerifier } from "./access";
import { loadConfig } from "./config";
import { connect } from "./db/client";
import { createGateway } from "./gateway";
import { createProviders } from "./providers";
import { createSessionStore } from "./sessions/store";

const config = loadConfig();
// Beside dist/ in the image, and beside src/ in development.
const db = await connect(config.databaseUrl, fileURLToPath(new URL("../drizzle", import.meta.url)));
const app = createApp(
  "devNoAuth" in config.access ? { devNoAuth: true } : { verify: createAccessVerifier(config.access) },
  createSessionStore(db),
  config.gateway && createGateway(config.gateway),
  config.providerAdmin && createProviders(config.providerAdmin),
);

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  const mode = "devNoAuth" in config.access ? "DEV, no Access check" : `Access team ${config.access.team}`;
  console.log(`warpcore-api listening on ${info.address}:${info.port} (${mode})`);
});
