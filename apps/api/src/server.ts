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
import { gatewaySpend } from "./engines/run-task";
import { createSandboxClient } from "./engines/sandbox-client";
import { createTaskKeys } from "./engines/task-keys";
import { createApplier, createGitHub } from "./tasks/apply";
import { homeAssistantSignal, lanesFrom } from "./tasks/gaming";
import { createTaskRunner } from "./tasks/runner";
import { createTaskStore } from "./tasks/store";
import { createWorkspaceContext } from "./workspace/context";
import { syRemoteSource } from "./workspace/sy-remote";
import { syServiceSource } from "./workspace/sy-service";
import { customerScrubber } from "@warpcore/monitor";
import { createCollector, createWorkCollector } from "./monitor/collect";
import { createLedger, workStore } from "./monitor/ledger";
import { createAlerts, homeAssistant } from "./monitor/alerts";
import { createPauser } from "./monitor/pause";
import { createMonitor } from "./monitor/service";
import { createWeekly } from "./monitor/weekly";
import { ownersFrom } from "./updates/routes";
import { createHelperClient } from "./updates/helper";
import { backupsIn, createUpdates, dbMemory } from "./updates/service";
import { createProjectStore } from "./projects/store";
import { createBrains } from "./brain/service";
import { createContinue } from "./projects/continue";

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
    ? {
        adapter: createClaudeCodeAdapter(),
        sandboxes: createSandboxClient(config.sandbox),
        keys: createTaskKeys(config.providerAdmin),
        // Lets a run stop itself on runaway spend, before the gateway's cap refuses it mid-step.
        ...(config.gateway ? { spendOf: gatewaySpend(config.gateway.url) } : {}),
      }
    : null;
// Accept applies approved changes through GitHub, with a token only the server holds, never the VM.
const applier = createApplier({ github: config.github ? createGitHub({ token: config.github.token }) : null, personalOwners: config.github?.personalOwners ?? [] });
// w6-01: each task's workspace context, from Synapse: its local service beside this server, or its remote
// context on another machine, scrubbed for customer data on arrival. Neither: no context, and no chip.
const workspaceSource = config.syServiceSocket
  ? syServiceSource(config.syServiceSocket)
  : config.syRemote
    ? syRemoteSource({ ...config.syRemote, clean: customerScrubber(config.monitor.customerTerms) })
    : null;
const workspace = workspaceSource ? createWorkspaceContext(workspaceSource) : null;
// inf-10: gamewatch's sensor says when the desktop games. Read once first, so a restart mid-game keeps holding.
const gamingSignal = config.gaming ? homeAssistantSignal({ url: config.gaming.haUrl, token: () => config.gaming?.haToken, sensor: config.gaming.sensor }) : null;
await gamingSignal?.poll();
const gaming = gamingSignal && config.gateway ? { signal: gamingSignal, lanes: lanesFrom(config.gateway.aliases, config.gaming!.migrateAliases) } : null;
const chatGateway = config.gateway ? createGateway(config.gateway) : null;
// T1.8: queued tasks wait while the model gateway can't be reached.
const runner = createTaskRunner({ store: taskStore, parts: taskParts, sources, applier, gaming, modelsUp: chatGateway?.reachable ?? null });
await runner.recover();
const stopFollowingGaming = runner.followGaming();
const stopGamingPoll = gamingSignal?.start() ?? (() => undefined);
const stopSweeping = runner.startSweeping();
// The session monitor: reads personal sessions into its ledger, reviews each one that ends, and builds a digest each day.
const ledger = createLedger(db);
// M4: the work store exists only with its key. No key: work sessions aren't collected at all.
const workLedger = config.monitor.workKey ? createLedger(db, undefined, workStore(createSealer(config.monitor.workKey))) : null;
const weekly = createWeekly(db, { personal: ledger, work: workLedger });
const pauser = createPauser({ db, tasks: taskStore, ledger, workLedger, runner, appUrl: config.monitor.appUrl });
const alerts = createAlerts({ send: config.monitor.haWebhookUrl ? homeAssistant(config.monitor.haWebhookUrl) : null, appUrl: config.monitor.appUrl });
const monitor = createMonitor({
  db,
  collector: createCollector(db),
  ledger,
  digestHourUtc: config.monitor.digestHourUtc,
  work: workLedger ? { collector: createWorkCollector(db), ledger: workLedger, clean: customerScrubber(config.monitor.customerTerms) } : null,
  weekly,
  // M4: the local model's pass and the Claude reviewer are Sean's to connect. Until then, rules only, and nothing is sent.
  reviewer: null,
  sender: null,
  // M3: urgent findings pause their tasks, and new issues above batch notify.
  onFindings: async (trace, findings, issues, changed) => {
    if (config.monitor.pause) await pauser.apply(trace, findings, issues);
    await alerts.handle(trace.sessionId, changed);
  },
});
const stopMonitor = monitor.startSweeping();
const stopPausing = pauser.startTicking();
// D12: checks for a newer published build at start and every 6 hours (a switch), and when asked.
// Step 4: with the restart helper, Update and Reload in one click. They wait for tasks holding a VM, and hold new ones.
const updates = createUpdates({
  version: config.updates.version,
  srcDir: config.updates.srcDir,
  memory: dbMemory(db),
  helper: config.updates.helper && createHelperClient(config.updates.helper),
  tasks: { holdingVms: () => taskStore.holdingVms(), hold: (on) => runner.hold(on) },
  backups: backupsIn(config.updates.backupsDir),
});
const stopUpdates = await updates.start();
const projectStore = createProjectStore(db);
const app = createApp(
  auth,
  createSessionStore(db),
  chatGateway,
  config.providerAdmin && createProviders(config.providerAdmin),
  docs,
  sync.close,
  sources,
  { store: taskStore, runner, workspace },
  { service: monitor, ledger, pauser, appUrl: config.monitor.appUrl, workLedger, weekly },
  config.providerAdmin && createSpendCaps(config.providerAdmin),
  { service: updates, isOwner: ownersFrom(config.updates.owners) },
  { isOwner: ownersFrom(config.updates.owners), appUrl: config.monitor.appUrl },
  projectStore,
  createContinue(db),
  config.brainDir ? createBrains(config.brainDir, projectStore) : null,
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
  stopFollowingGaming();
  stopGamingPoll();
  stopMonitor();
  stopPausing();
  stopUpdates();
  setTimeout(() => process.exit(0), 500);
});
