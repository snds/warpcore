import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { createAccessVerifier } from "./access";
import { loadConfig } from "./config";

const config = loadConfig();
const app = createApp("devNoAuth" in config.access ? { devNoAuth: true } : { verify: createAccessVerifier(config.access) });

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  const mode = "devNoAuth" in config.access ? "DEV, no Access check" : `Access team ${config.access.team}`;
  console.log(`warpcore-api listening on ${info.address}:${info.port} (${mode})`);
});
