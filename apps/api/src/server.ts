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
import { createSpendCaps } from "./spend-caps";
import { createSealer } from "./sources/seal";
import { createSourceStore } from "./sources/store";
import { createClaudeCodeAdapter } from "./engines/claude-code";
import { createSandboxClient } from "./engines/sandbox-client";
import { createTaskKeys } from "./engines/task-keys";
import { createApplier, createGitHub } from "./tasks/apply";
import { createTaskRunner } from "./tasks/runner";
import { createTaskStore } from "./tasks/store";
import { createCollector } from "./monitor/collect";
import { createLedger } from "./monitor/ledger";
import { createAlerts, homeAssistant } from "./monitor/alerts";
import { createPauser } from "./monitor/pause";
import { createMonitor } from "./monitor/service";

const config = loadConfig();
// Beside dist/ in the image, and beside src/ in development.
const db = await connect(config.databaseUrl, fileURLToPath(new URL("../drizzle", import.meta.url)));
const auth = "devNoAuth" in config.access ? ({ devNoAuth: true } as const) : { verify: createAccessVerifier(config.access) };
const docs = createDocStore(db);
const sync = createSync(docs, auth);
await docs.backfillText();
const sources = createSourceStore(db, config.sourcesKey ? createSealer(config.sourcesKey) : null);
const taskStore = createTaskStore(db);
// Tasks need both a sandbox manager and the key service. Without them they can be planned, not run.
const taskParts =
  config.sandbox && config.providerAdmin
    ? { adapter: createClaudeCodeAdapter(), sandboxes: createSandboxClient(config.sandbox), keys: createTaskKeys(config.providerAdmin) }
    : null;
// Accept applies approved changes through GitHub, with a token only the server holds, never the VM.
const applier = createApplier({ github: config.github ? createGitHub({ token: config.github.token }) : null, personalOwners: config.github?.personalOwners ?? [] });
const runner = createTaskRunner({ store: taskStore, parts: taskParts, sources, applier });
await runner.recover();
const stopSweeping = runner.startSweeping();
// The session monitor: reads personal sessions into its ledger, reviews each one that ends, and builds a digest each day.
const ledger = createLedger(db);
const pauser = createPauser({ db, tasks: taskStore, ledger, runner, appUrl: config.monitor.appUrl });
const alerts = createAlerts({ send: config.monitor.haWebhookUrl ? homeAssistant(config.monitor.haWebhookUrl) : null, appUrl: config.monitor.appUrl });
const monitor = createMonitor({
  db,
  collector: createCollector(db),
  ledger,
  digestHourUtc: config.monitor.digestHourUtc,
  // M3: urgent findings pause their tasks, and new issues above batch notify.
  onFindings: async (trace, findings, issues, changed) => {
    if (config.monitor.pause) await pauser.apply(trace, findings, issues);
    await alerts.handle(trace.sessionId, changed);
  },
});
const stopMonitor = monitor.startSweeping();
const stopPausing = pauser.startTicking();
const app = createApp(
  auth,
  createSessionStore(db),
  config.gateway && createGateway(config.gateway),
  config.providerAdmin && createProviders(config.providerAdmin),
  docs,
  sync.close,
  sources,
  { store: taskStore, runner },
  { service: monitor, ledger, pauser, appUrl: config.monitor.appUrl },
  config.providerAdmin && createSpendCaps(config.providerAdmin),
);

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  const mode = "devNoAuth" in config.access ? "DEV, no Access check" : `Access team ${config.access.team}`;
  console.log(`warpcore-api listening on ${info.address}:${info.port} (${mode})`);
});

sync.attach(server as never);

// `docker stop` sends this. Node would otherwise exit with edits still waiting to be saved.
process.on("SIGTERM", () => {
  sync.shutDown();
  stopSweeping();
  stopMonitor();
  stopPausing();
  setTimeout(() => process.exit(0), 500);
});
