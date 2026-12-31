import { connectedAppRoutes } from "./connectors/app-routes";
import { appTools } from "./connectors/app-tools";
import { LOCAL_IDENTITY } from "./local/door";
import { createKits } from "./tasks/work-tools";
import type { ConnectedApps } from "./connectors/apps";
import { connectorRoutes } from "./connectors/routes";
import { type GlancePort, glanceRoutes } from "./workspace/glance";
import type { LinearHub } from "./linear/connection";
import type { LinearPort } from "./linear/port";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { AddProviderRequest, ConnectProviderRequest, EditProviderRequest, JobGroupOrderRequest, Profile, SpendCaps, type AliasesResponse, type ApiError, type HealthResponse, type MeResponse, type ProvidersResponse, type ScanResponse, type Session } from "@warpcore/contracts";
import { requireAccess, devIdentity, type AccessVariables, type AccessVerifier } from "./access";
import { brainRoutes } from "./brain/routes";
import { recentRoutes } from "./recent";
import type { Brains } from "./brain/service";
import { docRoutes } from "./docs/routes";
import type { DocStore } from "./docs/store";
import type { Gateway } from "./gateway";
import { thisComputerRoutes, type ThisComputerParts } from "./local/routes";
import type { Push } from "./push/push";
import { pushRoutes } from "./push/routes";
import { notificationRoutes } from "./notifications/routes";
import type { Tray } from "./notifications/tray";
import { ProviderError, type ProviderList, type Providers } from "./providers";
import { createReplies } from "./sessions/replies";
import { SpendCapsError, type SpendCapsClient } from "./spend-caps";
import { checklistTool } from "./sessions/checklist-tool";
import { askFormTool } from "./sessions/ask-form-tool";
import { askPersonTool } from "./sessions/ask-person-tool";
import { bringInTool } from "./sessions/bring-in-tool";
import { sessionRoutes } from "./sessions/routes";
import { expertRoutes } from "./sessions/expert-routes";
import { factoryRoutes } from "./sessions/factory-routes";
import { goalRoutes } from "./sessions/goal-routes";
import { projectAskRoutes } from "./sessions/project-ask-routes";
import type { Threads } from "./sessions/threads";
import { chatCopyRoutes, type ChatCopying } from "./sessions/copy-routes";
import { projectRoutes } from "./projects/routes";
import type { ContextFolders } from "./projects/context-folder";
import { importRoutes } from "./imports/routes";
import type { Imports } from "./imports/service";
import { automationRoutes } from "./automations/routes";
import { setReminderTool } from "./automations/chat-tool";
import type { AutomationStore } from "./automations/store";
import { CHECKIN_ALIAS, checkinRunner } from "./automations/checkin";
import { scheduledFactoryRunner } from "./automations/factory-runner";
import { githubName, scheduledTaskRunner } from "./automations/task-runner";
import type { AutomationRuntime } from "./automations/scheduler";
import type { ProjectStore } from "./projects/store";
import type { Continue } from "./projects/continue";
import { continueRoutes } from "./projects/continue-routes";
import { sourceRoutes } from "./sources/routes";
import { connectionRules } from "./integrations/connections";
import { integrationSkills, integrationsInChat, nearMissAnswers, notHere } from "./integrations/in-chat";
import { IntegrationsPort } from "./integrations/integrations";
import type { Checks } from "./integrations/checks";
import { integrationRoutes } from "./integrations/routes";
import type { Lessons } from "./learning/lessons";
import { lessonRoutes } from "./learning/routes";
import type { SourcesEngine } from "./skill-sources/engine";
import { skillSourceRoutes } from "./skill-sources/routes";
import type { SourceStore } from "./sources/store";
import { commentRoutes, type CommentStore } from "./sessions/comments";
import type { SessionStore } from "./sessions/store";
import { monitorRoutes } from "./monitor/routes";
import type { Ledger } from "./monitor/ledger";
import type { Pauser } from "./monitor/pause";
import type { Monitor } from "./monitor/service";
import type { WeeklyStore } from "./monitor/weekly";
import { startTaskTool } from "./tasks/chat-tool";
import { createChatWork } from "./tasks/chat-work";
import type { PullReviews } from "./tasks/pull-review";
import type { PullReader } from "./tasks/pulls";
import type { RepoReader } from "./tasks/repo-reader";
import { taskRoutes } from "./tasks/routes";
import type { WorkspaceRepoSync } from "./workspace-repo/repo";
import { workspaceRepoRoutes } from "./workspace-repo/routes";
import type { TaskRunner } from "./tasks/runner";
import type { TaskStore } from "./tasks/store";
import type { WorkspaceContext } from "./workspace/context";
import { budgetRoutes } from "./budgets/routes";
import type { BudgetService } from "./budgets/service";
import type { UsageService } from "./usage/service";
import { updateRoutes } from "./updates/routes";
import type { Updates } from "./updates/service";
import type { Identity } from "@warpcore/contracts";
import { agentRoutes } from "./devices/agent-routes";
import type { AskProvider } from "./devices/one-provider";
import { connectRoutes } from "./devices/connect";
import type { ProfileStore } from "./profiles";
import { choiceRoutes } from "./choices/routes";
import type { ChoiceStore } from "./choices/store";

/** The version this build runs: the image's WARPCORE_VERSION (deploy/version.sh), or 0.0.0 for one built without it. */
export const VERSION = process.env.WARPCORE_VERSION?.trim() || "0.0.0";

const PROVIDER_FAILURE: Record<ProviderError["code"], { status: 400 | 404 | 409 | 422 | 502 | 503; code: ApiError["error"]["code"]; message: string }> = {
  key_rejected: { status: 422, code: "key_rejected", message: "The provider refused that key. Check it and try again." },
  provider_unreachable: { status: 502, code: "provider_unreachable", message: "The provider couldn't be reached, so the key hasn't been checked or saved. Try again." },
  not_found: { status: 404, code: "not_found", message: "No such provider." },
  invalid: { status: 400, code: "invalid_request", message: "Check what you entered." },
  local_address: { status: 400, code: "invalid_request", message: "That's a local address. Allow the local network to use it." },
  unresolvable: { status: 400, code: "invalid_request", message: "That address can't be found." },
  needs_key: { status: 409, code: "conflict", message: "Connect again with the key to add that alias." },
  unavailable: { status: 503, code: "gateway_unavailable", message: "Providers can't be changed right now. Try again in a moment." },
};

export function createApp(
  auth: { verify: AccessVerifier } | { devNoAuth: true },
  store: SessionStore,
  gateway: Gateway | null = null,
  providers: Providers | null = null,
  docs: DocStore | null = null,
  onDocDeleted?: (docId: string) => void,
  sources: SourceStore | null = null,
  tasks: { store: TaskStore; runner: TaskRunner; workspace?: WorkspaceContext | null; files?: RepoReader | null; pulls?: PullReader | null; pullReviews?: PullReviews | null } | null = null,
  monitor: { service: Monitor; ledger: Ledger; pauser?: Pauser; appUrl?: string; workLedger?: Ledger | null; weekly?: WeeklyStore | null } | null = null,
  caps: SpendCapsClient | null = null,
  /** D12: the server's own updates, for its owners. */
  updates: { service: Updates; isOwner: (identity: Identity) => boolean } | null = null,
  /** inf-14: who may change providers (owners only), and where OpenRouter's sign-in comes back to. */
  providerAccess: { isOwner: (identity: Identity) => boolean; appUrl: string } | null = null,
  /** T1.3 (D17): a person's projects. */
  projects: ProjectStore | null = null,
  /** T1.6 (B.3): Continue in project. */
  continuing: Continue | null = null,
  /** T2.3 (D19): each person's notes. */
  brains: Brains | null = null,
  /** TH.6: each person's automations. */
  automations: AutomationStore | null = null,
  /** TH.6: what runs check-ins. Filled in here, once the chat's replies exist; the scheduler shares it. */
  automationRuntime: AutomationRuntime | null = null,
  /** Features still being tried, off unless the server turns them on. */
  trying: { askForms?: boolean } = {},
  /** Audit G1: what the server's connectors answer about their sign-ins. */
  linear: LinearPort | LinearHub | null = null,
  /** Import canvas, decisions 4 and 19: each project's context folder. */
  contexts: ContextFolders | null = null,
  /** Import canvas: bringing in work from other apps, Claude first. */
  importer: Imports | null = null,
  /** Settings, Profile: each person's name and photo. */
  profiles: ProfileStore | null = null,
  /** Synapse tray design G13: Synapse's glance at the workspace, for the phone app's Workspace section. */
  glance: GlancePort | null = null,
  /** Skill sources: the sources engine, Synapse's service or the standalone sy-sources. */
  skillSources: SourcesEngine | null = null,
  /** The desktop app's own server: the programs on this computer that can answer chats. */
  thisComputer: ThisComputerParts | null = null,
  /** Notifications on the person's devices. Not in the desktop app: its server is only there while it is. */
  push: Push | null = null,
  /** The notifications tray. */
  tray: Tray | null = null,
  /** Whole chats, for the person's desktop app to keep the same ones. */
  chatCopies: ChatCopying | null = null,
  /** The server has a GitHub token, for Settings › Connectors to say so. */
  gitHub = false,
  /** Settings › Connectors: other apps each person's chats can use. */
  connectedApps: ConnectedApps | null = null,
  /** What each agent has used, and what's left. */
  usage: UsageService | null = null,
  /** How far work may go on each agent. Not on a server, whose gateway has caps. */
  budgets: BudgetService | null = null,
  /** A project's chat works through threads. Null: it answers and works in its own chat. */
  threads: Threads | null = null,
  /** The server's own copy of the person's workspace repo. */
  workspaceRepo: WorkspaceRepoSync | null = null,
  /** Settings › Integrations: the check each source gets after the first look. */
  integrationChecks: Checks | null = null,
  /** What Warpcore keeps from the person's corrections. */
  lessons: Lessons | null = null,
  /** One of a server's providers, asked by name for the person's desktop app. */
  askProvider: AskProvider | null = null,
  /** What the person says on places in what a chat makes. */
  comments: CommentStore | null = null,
  /** What the person chose, the same on each of their devices. */
  choices: ChoiceStore | null = null,
) {
  const app = new Hono<{ Variables: AccessVariables }>().basePath("/api");

  // Liveness stays open so the container's health check works without a token.
  // It reports nothing about the caller or the data.
  app.get("/health", (c) => c.json<HealthResponse>({ status: "ok", service: "warpcore-api", version: VERSION }));

  // Everything registered after this line requires a verified viewer.
  app.use("*", "verify" in auth ? requireAccess(auth.verify) : devIdentity());

  /** T0.8 (TS2): who may change server-wide things (providers, spend caps) or push a task's changes
   * with the server's GitHub token. The server's owners; local development's fake viewer is one. */
  const isOwner = providerAccess?.isOwner ?? updates?.isOwner ?? ("devNoAuth" in auth ? () => true : () => false);

  app.get("/me", async (c) => {
    const identity = c.get("identity");
    const signedInAs = thisComputer?.server.email();
    return c.json<MeResponse>({ identity, ...(profiles ? { profile: await profiles.get(identity.sub) } : {}), ...(signedInAs ? { signedInAs } : {}) });
  });
  app.put("/me/profile", async (c) => {
    if (!profiles) return c.json<ApiError>({ error: { code: "not_found", message: "Profiles aren't kept on this server." } }, 404);
    const body = Profile.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "A name up to 80 characters, and a PNG, JPEG or WebP photo." } }, 400);
    return c.json({ profile: await profiles.put(c.get("identity").sub, body.data) });
  });
  if (choices) app.route("/sync/choices", choiceRoutes(choices, thisComputer && thisComputer.server));
  app.route("/connect", connectRoutes({ off: thisComputer !== null }));
  // Before the sessions routes, which would otherwise answer `/sessions/:id/docs` as not found.
  if (docs) app.route("/", docRoutes(docs, onDocDeleted));
  // Before the sessions routes too, for `/sessions/:id/tasks`.
  if (tasks) app.route("/", taskRoutes(tasks.store, tasks.runner, caps ? async () => (await caps.get().catch(() => null))?.taskUsd ?? null : undefined, tasks.workspace ?? null, isOwner, tasks.files ? { reader: tasks.files, repoOf: async (sub, id) => (await store.get(sub, id))?.repo ?? null } : null, tasks.pulls ?? null, tasks.pullReviews ?? null));
  if (comments) app.route("/", commentRoutes(comments));
  // Before the sessions routes, for `/sessions/:id/suggestions` and `/sessions/:id/continue`.
  if (continuing) app.route("/", continueRoutes(continuing));
  // Chat's tools: it can start a task (Sean, 2026-11-26), through the same checks as New task.
  const chatTools = [
    ...(tasks ? [startTaskTool({ store: tasks.store, runner: tasks.runner, taskCap: caps ? async () => (await caps.get().catch(() => null))?.taskUsd ?? null : undefined, workspace: tasks.workspace ?? null })] : []),
    // TH.7: a reminder is a Reminder automation, never a task.
    ...(automations ? [setReminderTool({ store: automations })] : []),
    // pi-desktop's agent checklist: the model keeps its plan above the composer.
    checklistTool(store),
    askPersonTool(),
    bringInTool(store, threads?.experts),
    ...(threads?.tools ?? []),
    // The ask form (docs/a2ui-catalog.md): a few details at once, drawn from Unicron parts. Off until tried.
    ...(trying.askForms ? [askFormTool()] : []),
  ];
  const work = tasks ? createChatWork({ sessions: store, tasks: tasks.store, runner: tasks.runner, gateway, taskCap: caps ? async () => (await caps.get().catch(() => null))?.taskUsd ?? null : undefined, workspace: tasks.workspace ?? null, budgets }) : null;
  const integrations = skillSources && new IntegrationsPort(skillSources);
  // An integration's own switches hold for the connections it brings.
  const connections = integrations && (async (session: Session) => connectionRules(await integrations.recent(), session.projectId, session.added));
  // They live in the server owner's workspace, so only the owner's chats use them.
  const fits = integrations && integrationsInChat(integrations, isOwner, store, connectedApps?.available ? async (sub) => new Set((await connectedApps.list(sub)).filter((it) => it.state === "connected").map((it) => it.url)) : null);
  if (integrations) threads?.skills?.also(integrationSkills(integrations));
  const replies = createReplies(store, gateway, brains, chatTools, connectedApps && ((ownerSub, session, attended, identity) => appTools(connectedApps, ownerSub, session, attended, connections, integrations && identity && isOwner(identity) ? notHere(integrations) : null)), budgets, work, threads, fits);
  if (tasks) {
    // The same apps and skills for an agent at work in a repo, under the same rules.
    const kitFor = createKits({
      load: (id) => tasks.store.load(id),
      session: (ownerSub, id) => store.get(ownerSub, id),
      apps: connectedApps?.available
        ? {
            abilities: (ownerSub, session) => appTools(connectedApps, ownerSub, session, true, connections),
            unused: async (ownerSub, session) => (await connectedApps.here(ownerSub, session)).filter((it) => it.off).map((it) => it.app),
          }
        : null,
      allowances: (ownerSub, projectTag) => tasks.store.allowances(ownerSub, projectTag),
      yes: (id) => tasks.store.lastYes(id),
      // Work has no request with an identity in it. On one computer there's one person, and it runs nowhere else yet.
      skills: async (ownerSub, session) => (thisComputer && ownerSub === LOCAL_IDENTITY.sub ? ((await threads?.skills?.forWork(ownerSub, LOCAL_IDENTITY, session)) ?? null) : null),
    });
    tasks.runner.equip(kitFor);
  }
  // Listening first: work goes on by itself after a restart, and may stop at once.
  void replies.catchUp().catch((error: unknown) => console.error(`telling chats about their threads failed: ${error instanceof Error ? error.name : "unknown"}`));
  if (threads) {
    let looking = false;
    setInterval(() => {
      if (looking) return;
      looking = true;
      void replies
        .checkAsks()
        .catch((error: unknown) => console.error(`checking on asks between projects failed: ${error instanceof Error ? error.name : "unknown"}`))
        .finally(() => (looking = false));
    }, 60_000).unref();
  }
  app.route("/sessions", sessionRoutes(store, replies, integrations && nearMissAnswers(integrations, isOwner, store), comments));
  if (threads) app.route("/", projectAskRoutes(threads.between)).route("/", goalRoutes(threads.goals)).route("/", factoryRoutes(threads.factories)).route("/", expertRoutes(threads.experts, threads.skills));
  if (chatCopies) {
    chatCopies.busy = (sub, id) => replies.active(sub, id) !== null;
    // The desktop app's own server asks, and is never asked.
    app.route("/sync/agents", agentRoutes(gateway, providers, usage && askProvider ? { usage, ask: askProvider } : null, { off: thisComputer !== null }));
    app.route("/sync", chatCopyRoutes(chatCopies, { off: thisComputer !== null }));
  }
  if (automationRuntime && gateway) {
    const alias = () => {
      const known = gateway.aliases().map((a) => a.alias);
      return known.includes(CHECKIN_ALIAS) ? CHECKIN_ALIAS : (known[0] ?? null);
    };
    automationRuntime.checkin = checkinRunner({ sessions: store, replies, alias });
    if (threads) automationRuntime.factory = scheduledFactoryRunner({ factories: threads.factories, alias });
  }
  if (automationRuntime && tasks) {
    // Its repo is kept without a branch, so the repo's own is found when it runs: from the person's projects, else this computer's copy.
    const branchOf = async (ownerSub: string, remote: string) => {
      const same = (it: string) => githubName(it) === githubName(remote);
      const named = (await projects?.list(ownerSub))?.flatMap((p) => p.repos).find((it) => same(it.remote))?.baseRef;
      return named ?? (await thisComputer?.tools.reposHere())?.repos.find((it) => same(`https://github.com/${it.repo}`))?.branch ?? null;
    };
    automationRuntime.task = scheduledTaskRunner({ note: (id) => budgets?.note(id, { use: "automations", picked: null }), branchOf, sessions: store, store: tasks.store, runner: tasks.runner, lastTaskId: automations ? (id) => automations.lastTaskId(id) : undefined, taskCap: caps ? async () => (await caps.get().catch(() => null))?.taskUsd ?? null : undefined });
  }
  if (projects) app.route("/projects", projectRoutes(projects, onDocDeleted, contexts ?? undefined));
  app.route("/connectors/apps", connectedAppRoutes(connectedApps, isOwner, linear && "signIn" in linear ? linear.signIn : null));
  app.route("/connectors", connectorRoutes(linear, isOwner, gitHub));
  if (push) app.route("/push", pushRoutes(push));
  if (tray) app.route("/notifications", notificationRoutes(tray, isOwner));
  if (thisComputer) app.route("/this-computer", thisComputerRoutes(thisComputer, isOwner));
  app.route("/workspace", glanceRoutes(glance, isOwner));
  if (importer) app.route("/imports", importRoutes(importer));
  if (automations) app.route("/automations", automationRoutes(automations, automationRuntime ?? {}));
  if (brains) app.route("/brain", brainRoutes(brains));
  if (docs) app.route("/recent", recentRoutes(docs, projects, brains));
  if (sources) app.route("/sources", sourceRoutes(sources));
  app.route("/skill-sources", skillSourceRoutes(skillSources, isOwner));
  if (lessons) app.route("/lessons", lessonRoutes(lessons, isOwner, async (id) => void (await integrationChecks?.forgot(id))));
  app.route("/integrations", integrationRoutes(integrations, isOwner, integrationChecks));
  app.route("/workspace-repo", workspaceRepoRoutes(workspaceRepo, isOwner));
  if (updates) app.route("/updates", updateRoutes(updates.service, updates.isOwner));
  if (monitor) app.route("/monitor", monitorRoutes(monitor.service, monitor.ledger, monitor.pauser ?? null, monitor.appUrl ?? "", { workLedger: monitor.workLedger ?? null, weekly: monitor.weekly ?? null }));

  app.get("/aliases", async (c) => {
    const hosted = (await providers?.hostedByAlias()) ?? {};
    // Read before the list, so a look that ends in between is asked about once more instead of missed.
    const looking = gateway?.looking?.() ?? false;
    return c.json<AliasesResponse>({ aliases: (gateway?.aliases() ?? []).map((a) => (hosted[a.alias]?.length ? { ...a, hosted: hosted[a.alias] } : a)), ...(looking && { looking }) });
  });

  const providerFailure = (c: Context, err: unknown) => {
    if (!(err instanceof ProviderError)) throw err;
    const { status, code, message } = PROVIDER_FAILURE[err.code];
    return c.json<ApiError>({ error: { code, message } }, status);
  };
  const notSetUp = (c: Context) => c.json<ApiError>({ error: { code: "gateway_unavailable", message: PROVIDER_FAILURE.unavailable.message } }, 503);

  const canEditProviders = (c: Context<{ Variables: AccessVariables }>) => isOwner(c.get("identity"));
  const respond = async (c: Context<{ Variables: AccessVariables }>, work: () => Promise<ProviderList>) => {
    try {
      return c.json<ProvidersResponse>({ ...(await work()), canEdit: canEditProviders(c) });
    } catch (err) {
      return providerFailure(c, err);
    }
  };
  /** Changes are for owners. Zod's message can quote the value, which may be a key, so it never goes back. */
  const change = <T,>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } }, work: (c: Context<{ Variables: AccessVariables }>, body: T) => Promise<ProviderList>) =>
    async (c: Context<{ Variables: AccessVariables }>) => {
      if (!providers) return notSetUp(c);
      if (!canEditProviders(c)) return c.json<ApiError>({ error: { code: "forbidden", message: "Only an owner can change providers." } }, 403);
      const body = schema.safeParse(await c.req.json().catch(() => (c.req.method === "DELETE" ? {} : null)));
      if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: PROVIDER_FAILURE.invalid.message } }, 400);
      return respond(c, () => work(c, body.data));
    };
  const Nothing = z.object({}).passthrough();
  const Restore = z.object({ id: z.string().max(40).optional() }).strict();

  app.get("/providers", async (c) => (providers ? respond(c, () => providers.list()) : notSetUp(c)));
  app.post("/providers", change(AddProviderRequest, (_c, body) => providers!.add(body)));
  app.post("/providers/restore", change(Restore, (_c, body) => providers!.restore(body.id)));
  /** Look for computers: an owner's, like every change, since it opens the way to adding one. */
  app.post("/providers/scan", async (c) => {
    if (!providers) return notSetUp(c);
    if (!canEditProviders(c)) return c.json<ApiError>({ error: { code: "forbidden", message: "Only an owner can change providers." } }, 403);
    try {
      return c.json<ScanResponse>(await providers.scan());
    } catch (err) {
      return providerFailure(c, err);
    }
  });
  app.put("/job-groups/:alias/order", change(JobGroupOrderRequest, (c, body) => providers!.reorder(c.req.param("alias") ?? "", body.providers)));
  app.put("/providers/:id", change(ConnectProviderRequest, (c, body) => providers!.connect(c.req.param("id") ?? "", body)));
  app.patch("/providers/:id", change(EditProviderRequest, (c, body) => providers!.edit(c.req.param("id") ?? "", body)));
  app.delete("/providers/:id", change(Nothing, (c) => providers!.remove(c.req.param("id") ?? "")));
  app.delete("/providers/:id/key", change(Nothing, (c) => providers!.disconnect(c.req.param("id") ?? "")));

  /** Sign in with OpenRouter. The browser goes there and comes back to the callback below, which finishes on the server. */
  const callbackUrl = () => `${(providerAccess?.appUrl ?? "").replace(/\/$/, "")}/api/providers/openrouter/callback`;
  app.post("/providers/openrouter/sign-in", async (c) => {
    if (!providers || !providerAccess) return notSetUp(c);
    if (!canEditProviders(c)) return c.json<ApiError>({ error: { code: "forbidden", message: "Only an owner can change providers." } }, 403);
    try {
      return c.json({ url: await providers.startSignIn(callbackUrl()) });
    } catch (err) {
      return providerFailure(c, err);
    }
  });
  app.get("/providers/openrouter/callback", async (c) => {
    const back = (outcome: "connected" | "failed") => c.redirect(`/?settings=providers&signin=${outcome}`, 302);
    if (!providers || !providerAccess || !canEditProviders(c)) return back("failed");
    const state = c.req.query("state") ?? "";
    const code = c.req.query("code") ?? "";
    if (!/^[0-9a-f]{32}$/.test(state) || !/^[!-~]{1,512}$/.test(code)) return back("failed");
    try {
      await providers.finishSignIn(state, code);
      return back("connected");
    } catch {
      return back("failed");
    }
  });

  app.route("/budgets", budgetRoutes(budgets));

  app.get("/usage", async (c) =>
    usage ? c.json(await usage.read()) : c.json<ApiError>({ error: { code: "not_found", message: "No agents are connected here." } }, 404),
  );

  /** Not a fault, so not a 503: the page says it isn't counted instead of offering to try again. */
  const untracked = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "Spending isn't tracked on this computer." } }, 404);

  app.get("/spend", async (c) => {
    if (gateway?.untracked) return untracked(c);
    const spend = (await gateway?.spend()) ?? null;
    if (spend) return c.json({ spend });
    return c.json<ApiError>({ error: { code: "gateway_unavailable", message: "The model gateway can't say right now." } }, 503);
  });

  const capsUnavailable = (c: Context) =>
    c.json<ApiError>({ error: { code: "gateway_unavailable", message: "Caps can't be changed right now. Try again in a moment." } }, 503);

  app.get("/spend/caps", async (c) => {
    if (gateway?.untracked) return untracked(c);
    if (!caps) return capsUnavailable(c);
    try {
      return c.json({ caps: await caps.get() });
    } catch (err) {
      if (err instanceof SpendCapsError) return capsUnavailable(c);
      throw err;
    }
  });

  app.put("/spend/caps", async (c) => {
    if (!isOwner(c.get("identity"))) return c.json<ApiError>({ error: { code: "forbidden", message: "Only an owner can change spend caps." } }, 403);
    if (!caps) return capsUnavailable(c);
    const body = SpendCaps.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Daily $0–$50, each piece of work $0–$10, in cents." } }, 400);
    try {
      return c.json({ caps: await caps.set(body.data) });
    } catch (err) {
      if (!(err instanceof SpendCapsError)) throw err;
      if (err.code === "invalid") return c.json<ApiError>({ error: { code: "invalid_request", message: "Daily $0–$50, each piece of work $0–$10, in cents." } }, 400);
      return capsUnavailable(c);
    }
  });

  app.notFound((c) => c.json({ error: { code: "not_found", message: "No such route." } }, 404));
  app.onError((err, c) => {
    // Name and code only: a database error's message can quote the query's parameters, which are
    // people's messages.
    console.error(`request failed: ${err.name}${"code" in err ? ` (${String(err.code)})` : ""}`);
    return c.json({ error: { code: "internal", message: "Something went wrong on the server." } }, 500);
  });

  return app;
}
