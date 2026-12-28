import type { ProviderInfo } from "@warpcore/contracts";
import type { ThisComputer, ToolsHere, YourServer } from "@warpcore/contracts/this-computer";
import type { CreatedWorkspace, FoundWorkspace, LogPart, ServerCheck, SetupHost, SetupStatus } from "./host";

export const FOUND: FoundWorkspace[] = [
  { path: "/Users/ana/Documents/workspace", label: ["Documents", "workspace"], projects: 14, skills: 9, changed: 1_790_000_000, synapse: true },
  { path: "/Users/ana/Library/Mobile Documents/com~apple~CloudDocs/workspace-old", label: ["iCloud Drive", "workspace-old"], projects: 3, skills: 0, changed: 1_790_900_000, synapse: false },
];

const missing: ThisComputer["apps"] = [
  { id: "ollama", state: "missing", models: 0 },
  { id: "lmstudio", state: "missing", models: 0 },
];
export const NOTHING: Partial<ThisComputer> = { claudeCode: { state: "missing", signInUrl: null, failed: null }, apps: missing, answers: false };
export const helperAt = (state: ThisComputer["helper"]["state"], got = 0, short = 0): Partial<ThisComputer> => ({ helper: { state, got, size: 1_298_465_391, short } });
export const FAILED: Partial<ThisComputer> = { claudeCode: { state: "signed-out", signInUrl: null, failed: "sign-in" }, apps: [{ id: "ollama", state: "off", models: 0 }], answers: false };

const github: ToolsHere["github"] = { state: "ready", accounts: [{ login: "ana", kind: null, repos: 14, folder: "~/Projects" }], unmatched: [], code: null, canSignIn: true, failed: false };
export const TOOLS: ToolsHere = { github, synapse: "on" };
export const TWO_ACCOUNTS: ToolsHere = {
  github: {
    ...github,
    accounts: [
      { login: "ana", kind: "personal", repos: 14, folder: "~/Projects" },
      { login: "ana-acme", kind: "work", repos: 6, folder: "~/Work" },
    ],
    unmatched: [{ repo: "lost/old-prototype", folder: "~/Projects/old-prototype" }],
  },
  synapse: "on",
};
export const NO_TOOLS: ToolsHere = { github: { ...github, state: "signed-out", accounts: [] }, synapse: "missing" };

/** A computer that answers from memory: for the tests, and for looking at setup in a browser (`pnpm dev:setup`). */
export function standInHost(over: Partial<SetupStatus> = {}, answers: { server?: ServerCheck; log?: LogPart[]; found?: FoundWorkspace[]; closed?: string[]; away?: number; created?: CreatedWorkspace; computer?: Partial<ThisComputer>; tools?: ToolsHere; key?: string } = {}): SetupHost {
  let away = answers.away ?? 0;
  const status: SetupStatus = { platform: "mac", versions: "Warpcore 0.0.0 · macOS 26.2", canRunHere: false, home: null, serverUrl: null, workspace: null, openAtLogin: true, ...over };
  const computer: ThisComputer = {
    claudeCode: { state: "ready", signInUrl: null, failed: null },
    chatGpt: { state: "signed-out", signInUrl: null, failed: null, progress: null },
    copilot: { state: "signed-out", signInUrl: null, failed: null, progress: null },
    grok: { state: "signed-out", signInUrl: null, failed: null, progress: null },
    apps: [
      { id: "ollama", state: "ready", models: 3 },
      { id: "lmstudio", state: "missing", models: 0 },
    ],
    helper: { state: "ready", got: 1_300_000_000, size: 1_300_000_000, short: 0 },
    answers: true,
    canKeepKeys: true,
    ...answers.computer,
  };
  let tools = structuredClone(answers.tools ?? TOOLS);
  const nowHas = async (change: Partial<ToolsHere["github"]>) => (tools = { ...tools, github: { ...tools.github, ...change } });
  let server: YourServer = { state: "off", url: null, email: null, code: null, signInUrl: null, reached: true, failed: null };
  const off = server;
  const connected = new Set<string>();
  const provider = (id: string, label: string, more: Partial<ProviderInfo> = {}) => ({ id, label, connected: connected.has(id), aliases: [], keysUrl: `https://${id}.example/keys`, plan: "free", plans: ["free"], trains: false, rateLimited: false, signIn: null, needsAccountId: false, custom: false, ...more }) satisfies ProviderInfo;
  const claude = (state: ThisComputer["claudeCode"]["state"], signInUrl: string | null = null) => {
    computer.claudeCode = { state, signInUrl, failed: null };
    return structuredClone(computer);
  };
  return {
    status: async () => ({ ...status }),
    checkServer: async (address) => answers.server ?? { ok: true, url: `https://${address.replace(/^https?:\/\//, "")}` },
    save: async (choice) => void Object.assign(status, choice),
    allowFolders: async () => true,
    findWorkspaces: async () => ({ found: answers.found ?? FOUND, closed: answers.closed ?? [] }),
    synced: async () => ({ files: 860, away }),
    fetch: async () => {
      while (away > 0) {
        await new Promise((done) => setTimeout(done, 400));
        away = Math.max(0, away - 60);
      }
      return { files: 860, away };
    },
    suggestWorkspace: async () => ({ parent: "/Users/ana/Documents", name: "workspace" }),
    chooseFolder: async () => null,
    createWorkspace: async ({ parent, name }) =>
      answers.created ?? { ok: true, found: { path: `${parent}/${name}`, label: ["Documents", name], projects: 0, skills: 6, changed: null, synapse: false } },
    saveWorkspace: async (path) => void Object.assign(status, { workspace: path }),
    models: {
      status: async () => structuredClone(computer),
      look: async () => structuredClone(computer),
      signIn: async () => claude("signing-in", "https://claude.ai/oauth/authorize"),
      openSignIn: async () => {},
      install: async () => claude("installing"),
      chatGpt: async () => {
        computer.chatGpt = { state: "signing-in", signInUrl: "https://auth.openai.com/oauth/authorize", failed: null, progress: null };
        return structuredClone(computer);
      },
      openChatGpt: async () => {},
      copilot: async () => {
        computer.copilot = { state: "signing-in", signInUrl: "https://github.com/login/oauth/authorize", failed: null, progress: null };
        return structuredClone(computer);
      },
      openCopilot: async () => {},
      grok: async () => {
        computer.grok = { state: "signing-in", signInUrl: "https://auth.x.ai/oauth2/authorize", failed: null, progress: null };
        return structuredClone(computer);
      },
      openGrok: async () => {},
      helper: async () => {
        computer.helper = { ...computer.helper, state: "getting", short: 0 };
        return structuredClone(computer);
      },
      providers: async () => ({ providers: [provider("anthropic", "Claude", { plan: "paid" }), provider("groq", "Groq"), provider("cloudflare", "Cloudflare Workers AI", { needsAccountId: true }), provider("openrouter", "OpenRouter"), provider("gemini", "Google AI Studio", { trains: true }), provider("deepinfra", "DeepInfra", { plan: "paid" })], hidden: [], canEdit: true }),
      connect: async (id) => {
        if (answers.key) throw answers.key;
        connected.add(id);
        computer.answers = true;
      },
      openKeys: async () => {},
      openRouter: async () => {},
      startApp: async () => {},
      getApp: async () => {},
    },
    tools: {
      status: async () => tools,
      look: async () => tools,
      gitHubSignIn: () => nowHas({ state: "waiting", code: "AB12-34CD" }),
      linkRepo: (repo) => nowHas({ unmatched: tools.github.unmatched.filter((it) => it.repo !== repo) }),
      kinds: (kinds) => nowHas({ accounts: tools.github.accounts.map((it) => ({ ...it, kind: kinds[it.login] ?? it.kind })) }),
      useSynapse: async (on) => (tools = { ...tools, synapse: on ? "on" : "off" }),
    },
    server: {
      // The browser's part takes one look.
      status: async () => (server = server.state === "waiting" ? { ...off, state: "on", url: server.url, email: "ana@example.com" } : server),
      signIn: async (address) => (server = { ...off, state: "waiting", url: `https://${address.replace(/^https?:\/\//, "")}`, code: "A1B2" }),
      cancel: async () => (server = off),
      signOut: async () => (server = off),
    },
    finish: async () => {},
    log: async () =>
      answers.log ?? [
        { text: "12:04:11 opening ", removed: false },
        { text: "~", removed: true },
        { text: "/Library/Warpcore\n12:04:12 key ", removed: false },
        { text: "[key removed]", removed: true },
      ],
    report: async () => {},
  };
}
