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

export type CreatedWorkspace = { ok: true; found: FoundWorkspace } | { ok: false; why: "name" | "not-empty" | "no-place" | "not-allowed" | "failed" };

/** `not-warpcore`: something answered there, and it isn't Warpcore. `insecure`: http to a public address. */
export type ServerCheck = { ok: true; url: string } | { ok: false; why: "address" | "insecure" | "unreachable" | "not-warpcore" };

/** The log as it would be sent. `removed` parts stand for a home folder, a name or a key. */
export type LogPart = { text: string; removed: boolean };

export interface SetupHost {
  status(): Promise<SetupStatus>;
  checkServer(address: string): Promise<ServerCheck>;
  /** Keeps the choice, so a setup that was closed part way opens where it was. */
  save(choice: { home: Home; serverUrl: string | null }): Promise<void>;
  /** On a Mac, the system's own request to read the person's folders. False: they closed it. */
  allowFolders(): Promise<boolean>;
  /** The likeliest first. */
  findWorkspaces(): Promise<FoundWorkspace[]>;
  /** Where a new one would go. */
  suggestWorkspace(): Promise<{ parent: string; name: string }>;
  /** The system's folder dialog. Null: it was closed. `found` is null for a folder that isn't a workspace. */
  chooseFolder(): Promise<{ path: string; found: FoundWorkspace | null } | null>;
  createWorkspace(at: { parent: string; name: string }): Promise<CreatedWorkspace>;
  saveWorkspace(path: string): Promise<void>;
  /** Setup is over: Warpcore's own window opens and this one closes. */
  finish(): Promise<void>;
  log(): Promise<LogPart[]>;
  /** Opens a filled-in issue in the browser, with what `log` returned. */
  report(note: string): Promise<void>;
}

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/** The desktop app's side. Null anywhere else. */
export function desktopHost(): SetupHost | null {
  const invoke = (window as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__?.invoke;
  if (!invoke) return null;
  return {
    status: () => invoke("setup_status"),
    checkServer: (address) => invoke("setup_check_server", { address }),
    save: (choice) => invoke("setup_save", choice),
    allowFolders: () => invoke("setup_allow_folders"),
    findWorkspaces: () => invoke("setup_find_workspaces"),
    suggestWorkspace: () => invoke("setup_suggest_workspace"),
    chooseFolder: () => invoke("setup_choose_folder"),
    createWorkspace: (at) => invoke("setup_create_workspace", at),
    saveWorkspace: (path) => invoke("setup_save_workspace", { path }),
    finish: () => invoke("setup_finish"),
    log: () => invoke("setup_log"),
    report: (note) => invoke("setup_report", { note }),
  };
}
