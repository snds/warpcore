import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { SkillProposal, type SkillChangeResponse, type SkillItem, type SkillSourcesResponse, type SkillState } from "@warpcore/contracts";
import { syCall } from "../workspace/sy-service";

/**
 * The sources engine (Synapse's skill sources design, 2026-12-21): what the workspace adopted from its skill sources,
 * and every change to it. Two ways to reach it, the same methods either way (D15: Warpcore works on its own):
 *
 * - **Synapse's service**, when it's beside this server (`find-synapse.ts`): its local API, which answers the
 *   `sources_*` and `adopt_*` methods. Its proposals show in Synapse's review.
 * - **The standalone `sy-sources`**, when Synapse isn't there: `sy-sources call <workspace> <method> <json> --json`,
 *   on Warpcore's own workspace (the lite brain's). Found from `SY_SOURCES_BIN`, or on the PATH.
 *
 * Warpcore never writes workspace files itself. Each change comes back as a proposal, which the person applies.
 * Both run as the user, with the device's own git and its sign-ins: no new tokens.
 */
export type SourcesEngine = {
  kind: "synapse" | "standalone";
  call: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
};

/** The system's own error, or a path on this machine: for the log, not for the person. */
const RAW = /\(os error \d+\)|(^|[\s'"(])(\/(app|home|private|root|tmp|Users|usr|var)\/|[A-Za-z]:\\)/;

/** Runs a call. The engine's own sentences pass through; a raw one is logged, and the person gets a plain one. */
async function inWords<T>(method: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof Error) || !RAW.test(error.message)) throw error;
    console.error(`sources engine: ${method}: ${error.message}`);
    throw new Error("Warpcore couldn't open its files.");
  }
}

export function synapseEngine(socketPath: string, call = syCall): SourcesEngine {
  return { kind: "synapse", call: (method, params = {}) => inWords(method, () => call(socketPath, method, params)) };
}

type Run = (bin: string, args: string[], env?: Record<string, string | undefined>, timeout?: number) => Promise<string>;

/** Downloading an integration's packages takes minutes; everything else is quick. */
const TIMEOUT = 120_000;
const SLOW: Record<string, number> = { integrations_copies: 20 * 60_000 };

const runFile: Run = (bin, args, env, timeout = TIMEOUT) =>
  new Promise((resolve, reject) =>
    execFile(bin, args, { maxBuffer: 16 * 1024 * 1024, timeout, windowsHide: true, env: env ?? process.env }, (error, stdout, stderr) => {
      // sy-sources says what went wrong on stderr, in a person's words.
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    }),
  );

/**
 * `dataDir`, on Linux: where sy-sources keeps its proposals and its cache, instead of the user's own data folder. The
 * server passes a folder on its notes volume, so proposals outlive a new container.
 *
 * The workspace folder is made on first use: nothing else on a new server makes it, and sy-sources needs it there.
 */
export function standaloneEngine(bin: string, workspace: string, run: Run = runFile, dataDir: string | null = null, make: (dir: string) => Promise<unknown> = (dir) => mkdir(dir, { recursive: true })): SourcesEngine {
  const env = dataDir ? { ...process.env, XDG_DATA_HOME: join(dataDir, "data"), XDG_CACHE_HOME: join(dataDir, "cache") } : undefined;
  return {
    kind: "standalone",
    call: (method, params = {}) =>
      inWords(method, async () => {
        await make(workspace);
        return JSON.parse(await run(bin, ["call", workspace, method, JSON.stringify(params), "--json"], env, SLOW[method])) as unknown;
      }),
  };
}

/** `sy-sources` on this server: the setting (`off` turns it off), or the first on the PATH. */
export function findSySources(setting: string | undefined, env: Record<string, string | undefined> = process.env, exists: (path: string) => boolean = existsSync, platform: NodeJS.Platform = process.platform): string | null {
  if (setting === "off") return null;
  if (setting) return setting;
  const name = platform === "win32" ? "sy-sources.exe" : "sy-sources";
  for (const dir of (env.PATH ?? env.Path ?? "").split(delimiter)) {
    if (dir && exists(join(dir, name))) return join(dir, name);
  }
  return null;
}

/** Synapse when it's here, else the standalone engine on Warpcore's own workspace, else none. */
export function findEngine(opts: { syServiceSocket: string | null; sySources: string | null; workspace: string | null; dataDir?: string | null }): SourcesEngine | null {
  if (opts.syServiceSocket) return synapseEngine(opts.syServiceSocket);
  if (opts.sySources && opts.workspace) return standaloneEngine(opts.sySources, opts.workspace, runFile, opts.dataDir ?? null);
  return null;
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const STATES = new Set<SkillState>(["parked", "archived", "deleted"]);

/** The last part of a key, as a name when the lock names none. */
const lastPart = (key: string) => key.split("/").filter(Boolean).at(-1) ?? key;

/** The engine's `sources_lock`, in the contract's shape. Every adopted item is listed; the web filters by kind. */
export async function listSkills(engine: SourcesEngine): Promise<SkillSourcesResponse> {
  const answer = obj(await engine.call("sources_lock"));
  const sources = (Array.isArray(answer.sources) ? answer.sources : []).map(obj).map((s) => ({
    id: str(s.id) ?? "",
    kind: str(s.kind) ?? "",
    location: str(s.location) ?? "",
    muted: s.muted === true,
  }));
  const items: SkillItem[] = (Array.isArray(answer.entries) ? answer.entries : []).map(obj).map((e) => {
    const ref = obj(e.item);
    const key = str(ref.path) ?? "";
    const state = str(e.state) as SkillState | null;
    return {
      source: str(ref.source) ?? "",
      item: key,
      name: str(ref.name) ?? lastPart(key),
      kind: str(e.kind) ?? "",
      state: state && STATES.has(state) ? state : "active",
      detached: typeof e.detached === "string",
      path: str(e.path),
    };
  });
  return { engine: engine.kind, sources, items };
}

const proposalOf = (v: unknown) => {
  const parsed = SkillProposal.safeParse(v);
  return parsed.success ? parsed.data : null;
};

/**
 * Adds one item from a source: the adopt gate first. When the gate asks the person about something (a hook, an MCP
 * server, a script) or stops, no proposal is made: the answer names what, for the ask card. Consent is the
 * person's, never Warpcore's, so it is never given here.
 */
export async function addSkill(engine: SourcesEngine, ask: { source: string; item: string }): Promise<SkillChangeResponse> {
  const gate = obj(obj(await engine.call("adopt_preview", ask)).gate);
  const blocked = (Array.isArray(gate.blocked) ? gate.blocked : []).filter((b): b is string => typeof b === "string");
  const consent = (Array.isArray(gate.tools) ? gate.tools : []).map(obj).map((t) => str(t.name) ?? str(t.id) ?? "");
  if (blocked.length || consent.length) return { proposal: null, consent, blocked };
  const hash = str(gate.hash);
  if (!hash) throw new Error("The sources engine showed no hash for that item.");
  const answer = obj(await engine.call("adopt_propose", { ...ask, hash }));
  return { proposal: proposalOf(answer.proposal), consent: [], blocked: [] };
}

/** Removes one item, which parks it: off, with no update checks, its files kept. Unpark brings it back. */
export async function removeSkill(engine: SourcesEngine, ask: { source: string; item: string }): Promise<SkillChangeResponse> {
  const answer = obj(await engine.call("sources_park", ask));
  return { proposal: proposalOf(answer.proposal), consent: [], blocked: [] };
}

/** Applies or undoes a saved proposal, once the person said yes on its ask card. */
export async function settle(engine: SourcesEngine, id: string, step: "apply" | "undo"): Promise<SkillChangeResponse> {
  const answer = obj(await engine.call(step, { id }));
  // sy-sources answers `{proposal}`; Synapse's service answers the proposal itself.
  return { proposal: proposalOf(answer.proposal ?? answer), consent: [], blocked: [] };
}
