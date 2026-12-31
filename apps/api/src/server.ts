import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp, VERSION } from "./app";
import { createAccessVerifier } from "./access";
import { loadConfig } from "./config";
import { connect } from "./db/client";
import { createChatCopies } from "./sessions/copies";
import type { ChatCopying } from "./sessions/copy-routes";
import { dbProfiles } from "./profiles";
import { createChoiceStore } from "./choices/store";
import { createDocStore } from "./docs/store";
import { createSync } from "./docs/sync";
import { createGateway, tracedGateway, type Gateway } from "./gateway";
import { tracer, tracerFromEnv, useTracer } from "./telemetry";
import { LOCAL_IDENTITY } from "./local/door";
import { APP_SIGNED_IN, createLocal, SIGNED_IN } from "./local/local";
import { createProviders } from "./providers";
import { CHATGPT, createChatGpt } from "./local/models/chatgpt";
import { COPILOT, createCopilot } from "./local/models/copilot";
import { createGrok, GROK } from "./local/models/grok";
import { createClaudeCode } from "./local/models/claude-code";
import { createChecks } from "./integrations/checks";
import { createClaude } from "./integrations/claude";
import { createLessons } from "./learning/lessons";
import { createCarry } from "./local/editor/carry";
import { createCopies } from "./local/editor/copies";
import { createEditor } from "./local/editor/editor";
import { createFinish } from "./local/editor/finish";
import { createSetups } from "./local/editor/setups";
import { createLook } from "./local/editor/look";
import { createHelper, noHelper } from "./local/models/helper";
import { createLocalModels, OPENROUTER } from "./local/models/models";
import type { AgentsThere } from "./local/models/server-agents";
import { TaskRepo } from "@warpcore/contracts";
import { createTools } from "./local/tools/tools";
import { createPastWork } from "./local/past-work/past-work";
import { nameThePerson, picturePerson } from "./local/person";
import { createWorkspaceProjects } from "./local/workspace-projects";
import { createUpkeep } from "./local/upkeep";
import { createShell } from "./local/shell";
import { createComputer, tasksFolder } from "./local/tasks/computer";
import { createYourServer } from "./local/your-server";
import { createCommentStore } from "./sessions/comments";
import { createSessionStore } from "./sessions/store";
import { skillsForWork } from "./sessions/expert-skills";
import { createThreads } from "./sessions/threads";
import { createSpendCaps } from "./spend-caps";
import { createPush } from "./push/push";
import { automationSource, importSource, modelsSource, monitorSource, signinSource, spendingSource, taskSource, updateSource, synapseSource, yourServerSource } from "./notifications/sources";
import { createTray } from "./notifications/tray";
import { createSealer } from "./sources/seal";
import { createSourceStore } from "./sources/store";
import { createClaudeCodeAdapter } from "./engines/claude-code";
import { gatewaySpend } from "./engines/run-task";
import { createSandboxClient } from "./engines/sandbox-client";
import { createTaskKeys } from "./engines/task-keys";
import { createPullReviews } from "./tasks/pull-review";
import { createPullReader } from "./tasks/pulls";
import { createRepoReader } from "./tasks/repo-reader";
import { createApplier, createGitHub, GitHubError, heldBriefly, NO_SIGN_IN } from "./tasks/apply";
import { homeAssistantSignal, lanesFrom } from "./tasks/gaming";
import { createTaskRunner } from "./tasks/runner";
import { createTaskStore } from "./tasks/store";
import { createWorkspaceContext } from "./workspace/context";
import { createFolderContext } from "./workspace/context-search";
import { syRemoteSource } from "./workspace/sy-remote";
import { createSkills, folderShelf, synapseShelf } from "./workspace/skills";
import { syServiceSource } from "./workspace/sy-service";
import { findEngine } from "./skill-sources/engine";
import { glanceLocal, glanceRemote } from "./workspace/glance";
import { createGitHubAccounts, MustWait } from "./local/tools/accounts";
import { createConnectedApps } from "./connectors/apps";
import { createServerGitHub, WARPCORE_AT_GITHUB } from "./connectors/github-server";
import { outsideFetch } from "./connectors/reach";
import { createLinearMirror } from "./linear/mirror";
import { createLinearHub } from "./linear/connection";
import { syLinearLocal, syLinearRemote } from "./linear/sy-linear";
import { customerScrubber } from "@warpcore/monitor";
import { createCollector, createWorkCollector } from "./monitor/collect";
import { createLedger, workStore } from "./monitor/ledger";
import { createAlerts, homeAssistant } from "./monitor/alerts";
import { createPauser } from "./monitor/pause";
import { createMonitor } from "./monitor/service";
import { createWeekly } from "./monitor/weekly";
import { ownersFrom } from "./updates/routes";
import { createWorkspaceForServer } from "./workspace-repo/from-computer";
import { createWorkspaceRepo, dbRepoMemory } from "./workspace-repo/repo";
import { createHelperClient } from "./updates/helper";
import { backupsIn, createUpdates, dbMemory } from "./updates/service";
import { createHostUpdates, hostUpdaterIn } from "./updates/host";
import { createServiceAppClient, createServiceAppUpdates, internalUpdateRoutes } from "./updates/service-app";
import { createProjectStore } from "./projects/store";
import { createContextFolders } from "./projects/context-folder";
import { syTranscriptsRemote } from "./imports/agent-apps";
import { createImports } from "./imports/service";
import { createAutomationStore } from "./automations/store";
import { type AutomationRuntime, createScheduler } from "./automations/scheduler";
import { createBrains } from "./brain/service";
import { CLAUDE_CODE } from "./local/models/claude-code";
import { JOBS } from "./local/models/catalog";
import { createCodexAdapter } from "./engines/codex";
import { copilotReader } from "./engines/copilot";
import type { ModelUse } from "./engines/claude-code-stream";
import { createModelDoor } from "./local/tasks/model-door";
import { createWorkers, NO_AGENT, TRAINS } from "./local/tasks/agents";
import { agentsForWork } from "./budgets/for-work";
import { createBudgets } from "./budgets/service";
import { countedGateway, createUsageCounts } from "./usage/counts";
import { createUsage, serverAgents } from "./usage/service";
import { createServerLeft } from "./usage/server-left";
import { createAskProvider, type AskProvider } from "./devices/one-provider";
import { createContinue } from "./projects/continue";

const config = loadConfig();
// In the desktop app this server is the app's own: one key, one window, one computer.
const local = "localKey" in config.access ? createLocal({ key: config.access.localKey, port: config.port, databaseUrl: config.databaseUrl }) : null;
await local?.claim();
// Beside dist/ in the image, and beside src/ in development.
const { db, close } = await connect(config.databaseUrl, fileURLToPath(new URL("../drizzle", import.meta.url)));
const auth = "devNoAuth" in config.access ? ({ devNoAuth: true } as const) : "localKey" in config.access ? { verify: local!.door.verify } : { verify: createAccessVerifier(config.access) };
const docs = createDocStore(db);
const sync = createSync(docs, auth);
await docs.backfillText();
const sources = createSourceStore(db, config.sourcesKey ? createSealer(config.sourcesKey) : null);
const taskStore = createTaskStore(db);
const kept = local?.folder ?? config.brainDir;
const lessons = createLessons({ file: kept ? join(kept, "lessons.json") : null });
const sessionStore = createSessionStore(db, lessons);
// Tasks need both a sandbox manager and the key service. Without them they can be planned, not run.
const serverTasks =
  config.sandbox && config.providerAdmin
    ? {
        adapter: createClaudeCodeAdapter(),
        sandboxes: createSandboxClient(config.sandbox),
        keys: createTaskKeys(config.providerAdmin),
        // Lets a run stop itself on runaway spend, before the gateway's cap refuses it mid-step.
        ...(config.gateway ? { spendOf: gatewaySpend(config.gateway.url) } : {}),
      }
    : null;
// w6-01: each task's workspace context, from Synapse: its local service beside this server, or its remote
// context on another machine, scrubbed for customer data on arrival. Neither: no context, and no chip.
const workspaceSource = config.syServiceSocket
  ? syServiceSource(config.syServiceSocket)
  : config.syRemote
    ? syRemoteSource({ ...config.syRemote, clean: customerScrubber(config.monitor.customerTerms) })
    : null;
// The person's skills, for the experts: from Synapse beside this server, or the workspace folder Warpcore keeps.
const skillsFolder = config.workspaceDir ?? (config.brainDir ? join(config.brainDir, "workspace") : null);
const workspaceSkills = config.syServiceSocket ? createSkills(synapseShelf(config.syServiceSocket)) : skillsFolder ? createSkills(folderShelf(skillsFolder)) : null;
const synapseContext = workspaceSource ? createWorkspaceContext(workspaceSource) : null;
// inf-10: gamewatch's sensor says when the desktop games. Read once first, so a restart mid-game keeps holding.
const gamingSignal = config.gaming ? homeAssistantSignal({ url: config.gaming.haUrl, token: () => config.gaming?.haToken, sensor: config.gaming.sensor }) : null;
await gamingSignal?.poll();
const gaming = gamingSignal && config.gateway ? { signal: gamingSignal, lanes: lanesFrom(config.gateway.aliases, config.gaming!.migrateAliases) } : null;
// Pick 1: traces go to OTEL_EXPORTER_OTLP_ENDPOINT (Phoenix) when it is set, and nowhere when it isn't.
useTracer(tracerFromEnv(process.env, VERSION));
// On one computer, its own programs and the person's keys answer. A server has its gateway.
const helper = local?.folder ? createHelper({ folder: join(local.folder, "helper") }) : noHelper();
/** Filled in below: the link to the person's server needs the chats, and those need the models. */
let serverLink: AgentsThere | null = null;
const localModels = local?.folder
  ? createLocalModels({
      file: join(local.folder, "models.json"),
      sealer: config.sourcesKey ? createSealer(config.sourcesKey) : null,
      claudeCode: createClaudeCode({ folder: join(local.folder, "claude-code") }),
      chatGpt: createChatGpt({ folder: join(local.folder, "chatgpt") }),
      copilot: createCopilot({ folder: join(local.folder, "copilot") }),
      grok: createGrok({ folder: join(local.folder, "grok") }),
      helper,
      signedInUrl: `http://127.0.0.1:${config.port}${SIGNED_IN}`,
      server: () => serverLink,
    })
  : null;
const tools = local?.folder ? createTools({ file: join(local.folder, "tools.json"), synapseOff: process.env.SY_SERVICE_SOCKET === "off" }) : null;
void localModels?.start().catch((err: unknown) => console.error("looking for models on this computer failed:", err instanceof Error ? err.name : "unknown"));
const serverProviders = config.providerAdmin ? createProviders(config.providerAdmin) : null;
// What every agent uses is counted here, and what's left is asked of the ones that say.
const serverGateway: Gateway | null = config.gateway && !localModels ? createGateway(config.gateway, fetch, (model, headers) => left?.heard(model, headers)) : null;
const left = serverGateway && serverProviders ? createServerLeft({ openRouter: serverProviders.openRouterLeft, spend: serverGateway.spend }) : undefined;
const usage = createUsage({ counts: createUsageCounts(db), agents: localModels ? localModels.agents : serverAgents(serverProviders, left) });
const counted = (gateway: Gateway) => tracedGateway(countedGateway(gateway, usage.add));
const chatGateway = localModels ? counted(localModels.gateway) : serverGateway && counted(serverGateway);
const askOne = config.gateway && serverGateway && serverProviders ? createAskProvider({ url: config.gateway.url, providers: serverProviders, heard: left?.heard }) : null;
const askProvider: AskProvider | null = askOne && ((id, ...ask) => counted({ ...serverGateway!, stream: (...it) => askOne(id, ...it) }).stream(...ask));
const door = localModels ? createModelDoor({ route: (alias) => localModels.keyRoute(OPENROUTER, alias), onUsed: usage.add }) : null;
const copiesIn = local?.folder ? process.env.WARPCORE_TASKS_DIR || tasksFolder(local.folder) : null;
// On one computer there's no VM and no key service: the person's own agents work in a copy of the repo.
const computer =
  local?.folder && localModels && tools && door
    ? createComputer(copiesIn!, { claude: localModels.claudeProgram, chatGpt: localModels.codexProgram, copilot: localModels.copilotProgram, grok: localModels.grokProgram, openRouter: { codex: localModels.codex, url: door.url, blocked: () => (localModels.trains(OPENROUTER) ? TRAINS : null) }, repoDir: tools.folderOf, signIn: tools.signInFor, withApps: true })
    : null;
const usedBy = (provider: string) => (used: ModelUse[]) => used.forEach((it) => usage.add({ provider, ...it, model: it.model === "auto" ? `${provider}/auto` : it.model }));
const REPO_AGENTS = [CLAUDE_CODE, CHATGPT, COPILOT, GROK, OPENROUTER];
const budgets = localModels ? createBudgets({ db, usage: usage.read, can: (id, alias, repo) => localModels.can(id, alias) && (!repo || REPO_AGENTS.includes(id)), agents: localModels.asked, order: localModels.order, aliases: JOBS.map((it) => it.alias), reorder: (alias, ids) => localModels.providers.reorder(alias, ids) }) : null;
/** Whether anyone who can work in a repo is signed in here, for any job. */
const worksInRepos = () => REPO_AGENTS.some((id) => JOBS.some(({ alias }) => localModels?.can(id, alias)));
const taskParts =
  computer && localModels && door && budgets
    ? {
        adapter: createWorkers(
          {
            [CLAUDE_CODE]: { adapter: createClaudeCodeAdapter({ place: computer.claude.place, onUsed: usedBy(CLAUDE_CODE), mayPay: (taskId) => budgets.mayPay(taskId, CLAUDE_CODE) }), blocked: computer.claude.blocked },
            [CHATGPT]: { adapter: createCodexAdapter({ place: computer.chatGpt.place, onUsed: usedBy(CHATGPT) }), blocked: computer.chatGpt.blocked },
            [COPILOT]: { adapter: createCodexAdapter({ place: computer.copilot.place, reader: copilotReader, onUsed: usedBy(COPILOT) }), blocked: computer.copilot.blocked },
            // It writes Claude Code's lines.
            [GROK]: { adapter: createClaudeCodeAdapter({ place: computer.grok.place, onUsed: usedBy(GROK) }), blocked: computer.grok.blocked },
            // The door counts what this one uses, with what it cost.
            [OPENROUTER]: { adapter: createCodexAdapter({ place: computer.openRouter.place }), blocked: computer.openRouter.blocked, pays: true },
          },
          agentsForWork({ budgets, tasks: taskStore, sessions: sessionStore, order: localModels.order }),
        ),
        sandboxes: computer.sandboxes,
        equip: computer.equip,
        // A plan pays for its own agent. OpenRouter's models are asked through the door, which holds the task to its cap.
        keys: door.keys,
        spendOf: door.spendOf,
        blocked: () => (worksInRepos() ? null : NO_AGENT),
      }
    : serverTasks;
// Accept applies approved changes through GitHub: with a token only the server holds, never the VM, or with the
// sign-in this computer has for the repo. From one computer it always opens a pull request, since no one said which owners are personal.
// A server's own accounts. Its one token stays for whoever has none here.
const serverGitHub = !local && config.sourcesKey ? createServerGitHub({ db, sealer: createSealer(config.sourcesKey), app: WARPCORE_AT_GITHUB }) : null;
const gitHubSignIn = tools ? tools.signInFor : async (repo: string) => config.github?.token ?? (await serverGitHub?.reads(repo)) ?? null;
const gitHub = tools || serverGitHub ? createGitHub({ token: heldBriefly(gitHubSignIn) }) : config.github ? createGitHub({ token: config.github.token }) : null;
const gitHubAccounts = local?.folder && tools ? createGitHubAccounts({ file: join(local.folder, "github-accounts.json"), tools }) : null;
const applier = createApplier({
  github: gitHub,
  // As the account the chat or its project works as. One that can't is said, never swapped for another.
  ...(gitHubAccounts && {
    as: async (task, { owner, repo }) => {
      const token = await gitHubAccounts.signInFor(`${owner}/${repo}`, { id: task.sessionId ?? "", projectId: task.projectId ?? null }).catch((err: unknown) => {
        throw err instanceof MustWait ? new GitHubError(0, err.message) : err;
      });
      if (!token) throw new GitHubError(0, NO_SIGN_IN);
      return createGitHub({ token });
    },
  }),
  ...(serverGitHub && {
    as: async (task, { owner, repo }) => {
      const sub = task.ownerSub;
      const own = sub ? await connectedApps.choices(sub).then((choices) => serverGitHub.signInFor(sub, `${owner}/${repo}`, { id: task.sessionId ?? "", projectId: task.projectId ?? null }, choices)).catch((err: unknown) => {
        throw err instanceof MustWait ? new GitHubError(0, err.message) : err;
      }) : null;
      const token = own ?? config.github?.token;
      if (!token) throw new GitHubError(0, NO_SIGN_IN);
      return createGitHub({ token });
    },
  }),
  personalOwners: tools ? [] : (config.github?.personalOwners ?? []),
});
// T1.8: queued tasks wait while the model gateway can't be reached.
const runner = createTaskRunner({ skillsOf: workspaceSkills && ((names, room) => skillsForWork(workspaceSkills, names, room)), store: taskStore, parts: taskParts, sources, applier, gaming, modelsUp: computer ? async () => worksInRepos() : (chatGateway?.reachable ?? null), ...(local && { cutOff: "Warpcore closed while this ran. Start it again to try once more." }) });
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
// T3, G3: Linear follows each task, through Warpcore's own sign-in (Settings › Connectors) or, without one,
// Synapse's Linear route. Neither: the mirror waits until one is connected.
// Where a sign-in that began in Settings › Connectors comes back to: the app's own address, or the server's.
const appSignedIn = local ? `http://127.0.0.1:${config.port}${APP_SIGNED_IN}` : new URL("/api/connectors/apps/signed-in", config.monitor.appUrl).href;
const synapseLinear = config.syServiceSocket ? syLinearLocal(config.syServiceSocket) : config.syRemote ? syLinearRemote(config.syRemote) : null;
const linearPort = createLinearHub({ db, synapse: synapseLinear, synapseAt: config.syServiceSocket ? "this-computer" : config.syRemote ? "another-computer" : null, sealer: config.sourcesKey ? createSealer(config.sourcesKey) : null, owners: config.linearMirrorOwners, signIn: config.linearClientId ? { clientId: config.linearClientId, redirectUrl: appSignedIn } : null });
const stopLinear = createLinearMirror({ db, port: linearPort, owners: () => linearPort.owners(), appUrl: config.monitor.appUrl, clean: customerScrubber(config.monitor.customerTerms) }).start();
const stopPausing = pauser.startTicking();
// D12: checks for a newer published build at start and every 6 hours (a switch), and when asked.
// Step 4: with the restart helper, Update and Reload in one click. They wait for tasks holding a VM, and hold new ones.
// With Warpcore's service app (warpcore-server), Settings → Updates goes through it instead: downloaded ahead of
// time, by hand or automatic, Roll back. It asks back, on a port of its own, which tasks hold a VM and to hold new ones.
const updateTasks = { holdingVms: () => taskStore.holdingVms(), hold: (on: boolean) => runner.hold(on) };
const serviceApp = config.updates.serviceApp;
const updates = serviceApp
  ? createServiceAppUpdates({ client: createServiceAppClient(serviceApp), srcDir: config.updates.srcDir, tasks: updateTasks })
  : hostUpdaterIn(config.updates.updaterDir)
    ? createHostUpdates({ dir: config.updates.updaterDir!, srcDir: config.updates.srcDir, tasks: updateTasks })
    : createUpdates({
      version: config.updates.version,
      srcDir: config.updates.srcDir,
      memory: dbMemory(db),
      helper: config.updates.helper && createHelperClient(config.updates.helper),
      tasks: updateTasks,
      backups: backupsIn(config.updates.backupsDir),
    });
// The desktop app updates itself, so its server neither checks nor shows them.
const stopUpdates = local ? () => undefined : await updates.start();
const internal = serviceApp
  ? serve({ fetch: internalUpdateRoutes({ token: serviceApp.token, tasks: updateTasks }).fetch, port: serviceApp.internalPort, hostname: config.host }, (info) =>
      console.log(`warpcore-api: the service app's calls on ${info.address}:${info.port}`),
    )
  : null;
const projectStore = createProjectStore(db);
const contextFolders = createContextFolders({ root: config.brainDir, workspaceDir: config.workspaceDir });
// G1: with no Synapse, a task's context comes from a words search of its project's Context folder.
const workspace =
  synapseContext ??
  createFolderContext(async ({ sub, sessionId }) => {
    const projectId = (await sessionStore.get(sub, sessionId))?.projectId;
    const project = projectId ? await projectStore.get(sub, projectId) : null;
    return project ? contextFolders.serverDir(project) : null;
  });
const automationStore = createAutomationStore(db);
const automationRuntime: AutomationRuntime = {};
// Pick 6: replies a restart cut off become interrupted messages, which Continue carries on.
const recovered = await sessionStore.recoverDrafts().catch(() => 0);
if (recovered) console.log(`kept ${recovered} reply${recovered === 1 ? "" : "s"} a restart cut off`);
const profiles = dbProfiles(db);
if (local) {
  await nameThePerson(profiles).catch(() => undefined);
  await picturePerson(db, profiles).catch(() => undefined);
}
const chatCopies: ChatCopying = { copies: createChatCopies(db), busy: () => false };
// The person's own server, when they sign in to one from the desktop app.
const choices = createChoiceStore(db);
const yourServer = local ? createYourServer({ db, profiles, choices, projects: projectStore, chats: { copies: chatCopies.copies, store: sessionStore, busy: (id) => chatCopies.busy(LOCAL_IDENTITY.sub, id) }, sealer: config.sourcesKey ? createSealer(config.sourcesKey) : null, port: config.port }) : null;
serverLink = yourServer;
await yourServer?.start().catch(() => undefined);
const glance = config.syServiceSocket ? glanceLocal(config.syServiceSocket) : config.syRemote ? glanceRemote(config.syRemote) : null;
const tray = createTray({
  db,
  sources: [
    signinSource(linearPort),
    ...(yourServer ? [yourServerSource(yourServer.status)] : []),
    // The desktop app has no gateway of its own to lose: with no model connected, setup says so.
    ...(chatGateway?.reachable && !local ? [modelsSource(chatGateway.reachable)] : []),
    ...(chatGateway && !local ? [spendingSource(chatGateway.spend)] : []),
    ...(local ? [] : [updateSource(updates.status)]),
    monitorSource((sub) => ledger.attention(sub, config.monitor.appUrl, workLedger !== null)),
    ...(glance ? [synapseSource(glance, async () => (await linearPort.source()) === "synapse")] : []),
    automationSource(db),
    taskSource(db),
    importSource(db),
  ],
});
const push = local ? null : createPush({ db, sealer: config.sourcesKey ? createSealer(config.sourcesKey) : null, tray });
const stopPush = push?.start();
const importer = config.brainDir ? createImports({ db, projects: projectStore, contexts: contextFolders, root: config.brainDir, workMarkers: config.workMarkers, gateway: chatGateway, agents: config.syRemote ? syTranscriptsRemote(config.syRemote) : null }) : null;
// What Claude Code, Codex, and Claude left on this computer. New chats come in on their own once an app is imported.
const pastWork =
  local?.folder && importer && tools
    ? createPastWork({ imports: importer, sub: LOCAL_IDENTITY.sub, file: join(local.folder, "past-work.json"), repos: tools.repos, logins: async () => (await tools.status()).github.accounts })
    : null;
pastWork?.start();
// The person's other apps. A sign-in comes back to this address: the app's own on one computer, the server's otherwise.
const connectedApps = createConnectedApps({
  db,
  sealer: config.sourcesKey ? createSealer(config.sourcesKey) : null,
  redirectUrl: appSignedIn,
  fetchFn: outsideFetch(),
  gitHub: gitHubAccounts,
  serverGitHub,
});
/** Linear's comes back to the same place as the other apps'. */
const finishSignIn = async (back: URLSearchParams, sub: string) => (await linearPort.signIn?.finish(back, sub)) || (await connectedApps.finish(back, sub));
// Skill sources: Synapse's service when it's here, else sy-sources on Warpcore's own workspace (D15).
const ownWorkspace = config.brainDir ? join(config.brainDir, "workspace") : null;
const sourcesEngine = findEngine({ syServiceSocket: config.syServiceSocket, sySources: config.sySources, workspace: ownWorkspace, dataDir: config.brainDir && process.platform === "linux" ? join(config.brainDir, ".sy-sources") : null });
// A server's own workspace can be a copy of the person's repo. A computer has the repo itself, which its own tools keep.
const workspaceRepo = !local && ownWorkspace && config.sourcesKey && sourcesEngine?.kind === "standalone" ? createWorkspaceRepo({ dir: ownWorkspace, memory: dbRepoMemory(db), sealer: createSealer(config.sourcesKey) }) : null;
await workspaceRepo?.start().catch((error: unknown) => console.error(`workspace repo: ${error instanceof Error ? error.message : "unknown"}`));
const workspaceForServer = tools && yourServer ? createWorkspaceForServer({ dir: config.workspaceDir, tools, server: yourServer }) : null;
/** Where new skills are made: the repo the person's workspace is kept in. */
const skillsRepo = async () => {
  if (computer && !worksInRepos()) return null;
  const name = workspaceForServer ? await workspaceForServer.offer() : workspaceRepo?.view().repo;
  return name ? TaskRepo.parse({ remote: `https://github.com/${name}` }) : null;
};
const engineForChanges = sourcesEngine && (workspaceRepo?.around(sourcesEngine) ?? sourcesEngine);
/** VS Code, for code mode. */
const editor = local?.folder && "localKey" in config.access ? createEditor({ folder: join(local.folder, "editor"), key: config.access.localKey, appOrigin: `http://127.0.0.1:${config.port}`, look: createLook(local.web), copies: copiesIn }) : null;
const setups = editor && createSetups({ folder: join(local!.folder!, "editor"), program: editor.program });
const carry = editor && createCarry({ folder: join(local!.folder!, "editor"), program: editor.program, store: choices, sub: LOCAL_IDENTITY.sub, computer: yourServer!.computer, busy: setups!.busy, onChange: yourServer!.changed });
// No VS Code for this system: nothing to keep the same.
if (carry && (await editor.status()).state !== "missing") carry.start();
const copies = editor && createCopies({ runner, editor });
const app = createApp(
  auth,
  sessionStore,
  chatGateway,
  localModels?.providers ?? serverProviders,
  docs,
  sync.close,
  sources,
  { store: taskStore, runner, workspace, files: createRepoReader({ github: gitHub, here: tools ? { git: tools.git, dirOf: tools.folderOf } : null }), pulls: createPullReader({ token: gitHubSignIn }), pullReviews: createPullReviews({ token: gitHubSignIn }) },
  { service: monitor, ledger, pauser, appUrl: config.monitor.appUrl, workLedger, weekly },
  config.providerAdmin && createSpendCaps(config.providerAdmin),
  local ? null : { service: updates, isOwner: ownersFrom(config.updates.owners) },
  { isOwner: ownersFrom(config.updates.owners), appUrl: config.monitor.appUrl },
  projectStore,
  createContinue(db),
  config.brainDir || config.ownBrain ? createBrains(config.brainDir, projectStore, config.ownBrain) : null,
  automationStore,
  automationRuntime,
  { askForms: config.askForms },
  linearPort,
  contextFolders,
  importer,
  profiles,
  glance,
  engineForChanges,
  localModels && tools && yourServer ? { models: localModels.thisComputer, tools, projects: createWorkspaceProjects({ store: projectStore, contexts: contextFolders, workspaceDir: config.workspaceDir, repos: tools.repos }), server: yourServer, pastWork, shell: createShell({ input: process.stdin, output: process.stdout }), upkeep: createUpkeep(), editor, copies, finish: createFinish({ tools }), setups, carry, workspaceRepo: workspaceForServer ?? undefined } : null,
  push,
  tray,
  chatCopies,
  config.github !== null,
  connectedApps,
  usage,
  budgets,
  createThreads(db, sessionStore, async (ownerSub, projectId) => {
    const project = await projectStore.get(ownerSub, projectId);
    return project && createContinue(db).projectChat(ownerSub, project);
  }, workspaceSkills && { skills: workspaceSkills, mayUse: ownersFrom(config.updates.owners), repo: skillsRepo }),
  workspaceRepo,
  engineForChanges && createChecks({ engine: engineForChanges, helper, claude: createClaude(chatGateway, localModels && { asked: localModels.asked, can: localModels.can, budgets, owner: LOCAL_IDENTITY.sub }), lessons, file: kept ? join(kept, "integration-checks.json") : null }),
  lessons,
  askProvider,
  createCommentStore(db),
  choices,
);
// After createApp, which fills in what runs check-ins.
const stopAutomations = createScheduler({ store: automationStore, runtime: automationRuntime }).start();

const server = serve({ fetch: local ? await local.serving(app, localModels?.providers.finishSignIn, yourServer, (back) => finishSignIn(back, LOCAL_IDENTITY.sub)) : app.fetch, port: config.port, hostname: config.host }, (info) => {
  const mode = "devNoAuth" in config.access ? "DEV, no Access check" : "localKey" in config.access ? "this computer only" : `Access team ${config.access.team}`;
  // The desktop app waits for this line before it opens its window.
  console.log(`warpcore-api listening on ${info.address}:${info.port} (${mode})`);
});

// Before live editing's own check, which reads what this one leaves.
if (local) server.prependListener("upgrade", (request: IncomingMessage) => local.door.admit(request.headers));
sync.attach(server as never);

// `docker stop` sends SIGTERM. Node would otherwise exit with edits still waiting to be saved.
let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  sync.shutDown();
  stopSweeping();
  stopFollowingGaming();
  stopGamingPoll();
  stopMonitor();
  stopLinear();
  stopPausing();
  stopUpdates();
  stopAutomations();
  stopPush?.();
  computer?.stop();
  door?.stop();
  localModels?.stop();
  copies?.stop();
  carry?.stop();
  editor?.stop();
  yourServer?.stop();
  workspaceRepo?.stop();
  tools?.stop();
  pastWork?.stop();
  internal?.close();
  void tracer().flush();
  setTimeout(() => void (local?.release(close) ?? Promise.resolve()).finally(() => process.exit(0)), 500);
};
process.on("SIGTERM", stop);
// The desktop app holds the other end. It closes however the app ends, a crash included.
if (local) process.stdin.on("close", stop).on("error", stop).resume();
