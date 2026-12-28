import type { ProvidersResponse } from "@warpcore/contracts";
import type { ServerHost } from "../settings/your-server";
import type { AccountKind, ThisComputer, ToolsHere } from "@warpcore/contracts/this-computer";

/**
 * What the setup window asks the computer it runs on. In the desktop app that is the Rust side
 * (apps/desktop/src-tauri/src/setup.rs), which answers only this window. Tests and `pnpm dev:setup`
 * pass a stand-in.
 */
export type Platform = "mac" | "windows" | "linux";

/** Where Warpcore runs: on this computer, or on a server the person already has. */
export type Home = "here" | "server";

export type SetupStatus = {
  platform: Platform;
  /** Warpcore's version and the system's, as the report shows them ("Warpcore 0.2.0 · macOS 26.2"). */
  versions: string;
  /** This build carries Warpcore's own server, so it can run with nothing else. */
  canRunHere: boolean;
  home: Home | null;
  serverUrl: string | null;
  /** The workspace folder picked before, when setup is run again. */
  workspace: string | null;
  /** What the switch on Ready starts at: the person's last word, or on unless Synapse is here to open instead. */
  openAtLogin: boolean;
};

/** A workspace on this computer (apps/desktop/src-tauri/src/workspace.rs). */
export type FoundWorkspace = {
  path: string;
  /** Where it is, in names people know: ["Documents", "workspace"]. */
  label: string[];
  projects: number;
  skills: number;
  /** Seconds since 1970. */
  changed: number | null;
  /** Synapse works on this one. */
  synapse: boolean;
};

/** `closed`: the usual places the search wasn't let into, by the names people know. */
export type Search = { found: FoundWorkspace[]; closed: string[] };
/** A workspace's files, and how many of them iCloud Drive or another sync app hasn't brought here. */
export type Synced = { files: number; away: number };

export type CreatedWorkspace = { ok: true; found: FoundWorkspace } | { ok: false; why: "name" | "not-empty" | "no-place" | "not-allowed" | "failed" };

/** `not-warpcore`: something answered there, and it isn't Warpcore. `insecure`: http to a public address. */
export type ServerCheck = { ok: true; url: string } | { ok: false; why: "address" | "insecure" | "unreachable" | "not-warpcore" };

/** The log as it would be sent. `removed` parts stand for a home folder, a name or a key. */
export type LogPart = { text: string; removed: boolean };

/** What can answer chats, asked of Warpcore's own server on this computer. A refusal rejects with the server's code (`key_rejected`). */
export interface ModelsHost {
  status(): Promise<ThisComputer>;
  look(): Promise<ThisComputer>;
  /** Starts Claude Code's own sign-in, which opens the browser. */
  signIn(): Promise<ThisComputer>;
  openSignIn(): Promise<void>;
  install(): Promise<ThisComputer>;
  /** Starts OpenAI's sign-in for a ChatGPT plan. Its page is ready once `chatGpt.signInUrl` is there; `openChatGpt` opens it. */
  chatGpt(): Promise<ThisComputer>;
  openChatGpt(): Promise<void>;
  /** Starts GitHub's sign-in for a Copilot plan. Copilot opens its page itself; `openCopilot` opens it again. */
  copilot(): Promise<ThisComputer>;
  openCopilot(): Promise<void>;
  /** The same for a Grok Build plan. */
  grok(): Promise<ThisComputer>;
  openGrok(): Promise<void>;
  /** Tries the helper model's download again now. It also does by itself. */
  helper(): Promise<ThisComputer>;
  providers(): Promise<ProvidersResponse>;
  connect(id: string, key: string, accountId?: string): Promise<void>;
  /** Opens the page where a provider hands out its keys. */
  openKeys(id: string): Promise<void>;
  /** Opens OpenRouter's sign-in in the browser. It comes back to the server by itself. */
  openRouter(): Promise<void>;
  startApp(id: "ollama" | "lmstudio"): Promise<void>;
  getApp(id: "ollama" | "lmstudio"): Promise<void>;
}

/** The GitHub accounts and the Synapse on this computer. Each answer is the whole picture after the change. */
export interface ToolsHost {
  status(): Promise<ToolsHere>;
  look(): Promise<ToolsHere>;
  /** gh's own sign-in, or Git Credential Manager's. Opens the browser. */
  gitHubSignIn(): Promise<ToolsHere>;
  linkRepo(repo: string, login: string): Promise<ToolsHere>;
  kinds(kinds: Record<string, AccountKind>): Promise<ToolsHere>;
  useSynapse(on: boolean): Promise<ToolsHere>;
}

export interface SetupHost {
  status(): Promise<SetupStatus>;
  checkServer(address: string): Promise<ServerCheck>;
  /** Keeps the choice, so a setup that was closed part way opens where it was. */
  save(choice: { home: Home; serverUrl: string | null }): Promise<void>;
  /** On a Mac, the system's own request to read the person's folders. False: they closed it. */
  allowFolders(): Promise<boolean>;
  /** The likeliest first. */
  findWorkspaces(): Promise<Search>;
  synced(path: string): Promise<Synced>;
  /** Brings its files here. Answers once they've all come, or couldn't. */
  fetch(path: string): Promise<Synced>;
  /** Where a new one would go. */
  suggestWorkspace(): Promise<{ parent: string; name: string }>;
  /** The system's folder dialog. Null: it was closed. `found` is null for a folder that isn't a workspace. */
  chooseFolder(): Promise<{ path: string; found: FoundWorkspace | null } | null>;
  createWorkspace(at: { parent: string; name: string }): Promise<CreatedWorkspace>;
  saveWorkspace(path: string): Promise<void>;
  models: ModelsHost;
  tools: ToolsHost;
  /** The person's own server, for the same projects and chats as on their phone. */
  server: ServerHost;
  /** Setup is over: Warpcore's own window opens and this one closes. */
  finish(openAtLogin: boolean): Promise<void>;
  log(): Promise<LogPart[]>;
  /** Opens a filled-in issue in the browser, with what `log` returned. */
  report(note: string): Promise<void>;
}

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/** The desktop app's side. Null anywhere else. */
export function desktopHost(): SetupHost | null {
  const invoke = (window as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__?.invoke;
  if (!invoke) return null;
  const ask = <T,>(what: string, more: Record<string, unknown> = {}) => invoke<T>("setup_ask", { ask: { do: what, ...more } });
  return {
    status: () => invoke("setup_status"),
    checkServer: (address) => invoke("setup_check_server", { address }),
    save: (choice) => invoke("setup_save", choice),
    allowFolders: () => invoke("setup_allow_folders"),
    findWorkspaces: () => invoke("setup_find_workspaces"),
    synced: (path) => invoke("setup_synced", { path }),
    fetch: (path) => invoke("setup_fetch", { path }),
    suggestWorkspace: () => invoke("setup_suggest_workspace"),
    chooseFolder: () => invoke("setup_choose_folder"),
    createWorkspace: (at) => invoke("setup_create_workspace", at),
    saveWorkspace: (path) => invoke("setup_save_workspace", { path }),
    models: {
      status: () => ask("status"),
      look: () => ask("look"),
      signIn: () => ask("sign-in"),
      openSignIn: () => ask("open-sign-in"),
      install: () => ask("install"),
      chatGpt: () => ask("chat-gpt"),
      openChatGpt: () => ask("open-chat-gpt"),
      copilot: () => ask("copilot"),
      openCopilot: () => ask("open-copilot"),
      grok: () => ask("grok"),
      openGrok: () => ask("open-grok"),
      helper: () => ask("helper"),
      providers: () => ask("providers"),
      connect: (id, key, accountId) => ask("connect", { id, key, accountId }),
      openKeys: (id) => ask("open-keys", { id }),
      openRouter: () => ask("open-router"),
      startApp: (id) => ask("start-app", { id }),
      getApp: (id) => ask("get-app", { id }),
    },
    tools: {
      status: () => ask("tools"),
      look: () => ask("look-tools"),
      gitHubSignIn: () => ask("github-sign-in"),
      linkRepo: (repo, login) => ask("link-repo", { repo, login }),
      kinds: (kinds) => ask("kinds", { kinds }),
      useSynapse: (on) => ask("use-synapse", { on }),
    },
    server: {
      status: () => ask("server"),
      signIn: (address) => ask("server-sign-in", { address }),
      cancel: () => ask("server-cancel"),
      signOut: () => ask("server-sign-out"),
    },
    finish: (atLogin) => invoke("setup_finish", { atLogin }),
    log: () => invoke("setup_log"),
    report: (note) => invoke("setup_report", { note }),
  };
}
