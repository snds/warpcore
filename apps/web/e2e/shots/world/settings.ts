import { AppNotification } from "@warpcore/contracts/notifications";
import { HealthResponse, MeResponse, ProvidersResponse, SourcesResponse, UpdateStatus } from "@warpcore/contracts";
import { JoinChoicesRequest } from "@warpcore/contracts/sync";
import { WorkspaceRepo } from "@warpcore/contracts/workspace-repo";
import { ago, answer, DAY, HOUR, id, MINUTE, type Area } from "./kit";

/**
 * Settings' part of the stand-in: who's signed in, the server, its updates, the model providers and the download
 * sources. Where the browser tests already had a fake (the viewer, providers, sources), it's that one.
 */

const ME = MeResponse.parse({ identity: { email: "viewer@example.com", sub: "u1" } });
const HEALTH = HealthResponse.parse({ status: "ok", service: "warpcore-api", version: "0.1.0" });

const PROVIDERS = ProvidersResponse.parse({
  providers: [
    {
      id: "openrouter",
      label: "OpenRouter",
      keysUrl: "https://openrouter.ai/keys",
      connected: true,
      plan: "free",
      plans: ["free", "paid"],
      signIn: "openrouter",
      aliases: [
        { alias: "general", model: "openrouter/qwen/qwen3.6-35b-a3b" },
        { alias: "coding", model: "openrouter/qwen/qwen3-coder-30b-a3b-instruct" },
      ],
    },
    {
      id: "gemini",
      label: "Google AI Studio",
      keysUrl: "https://aistudio.google.com/apikey",
      connected: true,
      plan: "free",
      plans: ["free"],
      trains: true,
      rateLimited: true,
      aliases: [{ alias: "general", model: "gemini/gemini-3.8-flash" }],
    },
    {
      id: "groq",
      label: "Groq",
      keysUrl: "https://console.groq.com/keys",
      connected: false,
      plan: "free",
      plans: ["free"],
      aliases: [
        { alias: "general", model: "groq/openai/gpt-oss-120b" },
        { alias: "coding", model: "groq/openai/gpt-oss-120b" },
      ],
    },
    {
      id: "cloudflare",
      label: "Cloudflare Workers AI",
      keysUrl: "https://dash.cloudflare.com/profile/api-tokens",
      connected: false,
      plan: "free",
      plans: ["free"],
      needsAccountId: true,
      aliases: [{ alias: "general", model: "openai/@cf/openai/gpt-oss-120b" }],
    },
    { id: "deepinfra", label: "DeepInfra", keysUrl: "https://deepinfra.com/dash/api_keys", connected: false, aliases: [{ alias: "general", model: "deepinfra/Qwen/Qwen3.6-35B-A3B" }] },
  ],
  hidden: [{ id: "mistral", label: "Mistral" }],
  canEdit: true,
});

/** As someone who isn't an owner sees the providers: the same list, nothing to change. */
export const PROVIDERS_READ_ONLY = ProvidersResponse.parse({ ...PROVIDERS, hidden: [], canEdit: false });

/** OpenRouter not connected yet: its detail offers the sign-in first. */
export const PROVIDERS_SIGN_IN = ProvidersResponse.parse({ ...PROVIDERS, providers: PROVIDERS.providers.map((p) => (p.id === "openrouter" ? { ...p, connected: false } : p)) });

const SOURCES = SourcesResponse.parse({
  sources: [
    { id: id(5, 1), name: "Work GitLab", url: "https://gitlab.example.com/", projects: [], keyHeader: "PRIVATE-TOKEN", createdAt: ago(9 * DAY) },
    { id: id(5, 2), name: "Unicron releases", url: "https://github.com/snds/unicron/releases/", projects: ["unicron"], keyHeader: null, createdAt: ago(4 * DAY) },
  ],
  keysAllowed: true,
});

/** As an owner sees Settings → Updates. */
const UPDATES = UpdateStatus.parse({
  version: "0.1.0-main.20261112010203",
  enabled: true,
  off: null,
  autoCheck: true,
  state: "up_to_date",
  step: null,
  offered: null,
  byHand: false,
  error: null,
  checkedAt: ago(86 * MINUTE),
  link: "https://github.com/snds/releases/releases/tag/warpcore-main",
  install: null,
  canReload: false,
  blockers: [],
  history: [],
});

/** The server has a newer build on offer. */
export const UPDATE_OFFERED = UpdateStatus.parse({ ...UPDATES, state: "available", offered: "0.1.0-main.20261112140000" });

/** One click through the restart helper, with what the last three updates did: the About screen with an update on offer. */
const HISTORY = [
  { version: "0.1.0-main.20261111020000", from: "0.1.0-main.20261110020000", at: ago(DAY + 12 * HOUR), ok: true, failedStep: null, error: null, backup: "2026-11-11T021500Z", selfTest: { ok: true, output: "" } },
  { version: "0.1.0-main.20261110020000", from: "0.1.0-main.20261109020000", at: ago(2 * DAY + 12 * HOUR), ok: false, failedStep: "before", error: "The disk was full.", backup: null, selfTest: null },
  { version: "0.1.0-main.20261109020000", from: "0.1.0-main.20261108020000", at: ago(3 * DAY + 12 * HOUR), ok: true, failedStep: null, error: null, backup: "2026-11-09T031500Z", selfTest: { ok: true, output: "" } },
];
export const UPDATE_READY = UpdateStatus.parse({ ...UPDATE_OFFERED, install: { kind: "helper" }, canReload: true, history: HISTORY });

/** The same offer while two tasks hold a VM: Update and Reload server wait for them, and say so. */
export const UPDATE_BLOCKED = UpdateStatus.parse({
  ...UPDATE_READY,
  blockers: [
    { id: "t1", title: "Migrate vault login" },
    { id: "t2", title: "Add drift check" },
  ],
});

/** Nobody signed in: who's asking is answered 401, as Cloudflare Access's server does once a sign-in runs out. */
export const SIGNED_OUT = null;

/** The tray with one of each weight in it. The times are the world's own clock's. */
const note = (n: number, it: Partial<AppNotification> & Pick<AppNotification, "kind" | "tone" | "title" | "body">): AppNotification =>
  AppNotification.parse({ id: id(3, 900 + n), at: ago(n * HOUR), dueAt: null, unread: true, fresh: true, snoozedUntil: null, canSnooze: true, action: null, ...it });
export const NOTIFICATIONS: AppNotification[] = [
  note(1, { kind: "models", tone: "stopped", title: "Claude can't be reached", body: "Chats use your other models until it's back.", action: { kind: "retry" } }),
  note(2, { kind: "signin", tone: "soon", title: "Linear signs out", body: "Then your work stops showing in Linear.", dueAt: ago(-3 * DAY), action: { kind: "reconnect", connector: "linear" } }),
  note(3, { kind: "automation", tone: "soon", title: "Morning brief didn't run", body: "The model stopped answering.", action: { kind: "run", automationId: id(3, 990) } }),
  note(5, { kind: "workspace", tone: "info", title: "1 harness has 4 changes to choose from", body: "They change the same file, so approve one at most", action: { kind: "synapse", item: "harness", link: "sy-app://harnesses?tab=review" } }),
  note(26, { kind: "import", tone: "info", title: "Import finished", body: "14 chats and 6 documents.", unread: false, fresh: false, canSnooze: false, action: { kind: "open", path: "/docs" } }),
];

export type SettingsWorld = { me: MeResponse | null; health: HealthResponse; updates: UpdateStatus; providers: ProvidersResponse; sources: SourcesResponse; notifications: AppNotification[] };

const WORKSPACE_REPO = WorkspaceRepo.parse({ state: "off", busy: false, repo: null, offer: null, publicKey: null, key: null, syncedAt: null, trouble: null });

export const settings: Area<SettingsWorld> = {
  world: { me: ME, health: HEALTH, updates: UPDATES, providers: PROVIDERS, sources: SOURCES, notifications: [] },
  handlers: {
    "GET /me": ({ world }) => world.me ?? answer(401, { error: { code: "unauthenticated", message: "Sign in through Cloudflare Access." } }),
    "GET /health": ({ world }) => world.health,
    "GET /updates": ({ world }) => ({ status: world.updates }),
    "GET /providers": ({ world }) => world.providers,
    "GET /sources": ({ world }) => world.sources,
    // The chat asks whether a connector it uses has stopped (shell/lapsed-connector.ts). None has.
    "GET /connectors": () => ({ connectors: [], apps: [] }),
    "GET /connectors/apps": () => ({ available: true, apps: [] }),
    "GET /connectors/apps/choices": () => ({ choices: [] }),
    // No engine for integrations beside this server, and no workspace repo connected.
    "GET /integrations": () => ({ available: false, integrations: [] }),
    "GET /workspace-repo": () => WORKSPACE_REPO,
    // Nobody else's device has said anything, so what this one has is what everyone has.
    "PUT /sync/choices": ({ body }) => ({ choices: JoinChoicesRequest.parse(body).mine }),
    // What Home asks beside its board: nothing new since last time, and no import made.
    "GET /recent": () => ({ items: [] }),
    "GET /imports": () => ({ imports: [] }),
    "GET /notifications": ({ world }) => ({ notifications: world.notifications }),
    "POST /notifications/opened": () => answer(204),
    // Synapse's workspace glance: none here, so the Workspace parts show nothing.
    "GET /workspace/glance": () => ({ glance: null }),
  },
};
