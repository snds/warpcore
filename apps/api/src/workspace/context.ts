import type { WorkspaceContextState, WorkspaceContextView } from "@warpcore/contracts";
import { quoteData } from "../prompt/quote";

/**
 * w6-01: the workspace context a task carries, so nobody pastes it. Synapse's router picks the skills
 * a request matches and the files they load; Warpcore reads those files and gives them to the task as
 * quoted data. Anything that goes wrong leaves the task without context, never stops it.
 */

/** Where the context comes from on this machine: Synapse's local service, or a fake in tests. */
export interface RoutedSource {
  /** The skills a request matches and the files they load, in load order. */
  route(request: string): Promise<{ skills: string[]; paths: string[] }>;
  read(path: string): Promise<string>;
}

/**
 * Where it comes from on another machine: Synapse's remote context, which routes and reads in one call and
 * sends only what may leave its device. `left` is what it couldn't fit.
 */
export interface GatheredSource {
  gather(request: string): Promise<{ skills: string[]; files: { path: string; text: string }[]; left: string[] }>;
}

export type WorkspaceSource = RoutedSource | GatheredSource;

/** Synapse answered that it's locked: it shows nothing until it's unlocked on its device. */
export class WorkspaceLocked extends Error {
  override name = "WorkspaceLocked";
}

/** What's kept with a task: the view, and the files' text for the run. */
export type StoredContext = WorkspaceContextView & { text: Record<string, string> };

export type ContextBudget = { maxFiles: number; maxChars: number; timeoutMs: number };
/** About 15,000 tokens: room for the task's own words inside the engine's 100,000 characters. */
export const CONTEXT_BUDGET: ContextBudget = { maxFiles: 12, maxChars: 60_000, timeoutMs: 4_000 };

/** Tokens as Synapse counts them (bytes / 4), so the two apps show the same numbers. */
export const tokensOf = (text: string) => Math.round(new TextEncoder().encode(text).length / 4);

const empty = (state: WorkspaceContextState): StoredContext => ({ state, skills: [], files: [], tokens: 0, left: [], text: {} });

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Who a task is for and the conversation it starts in, so a search can look in that project's folder. */
export type PickAt = { sub: string; sessionId: string };

/** Null: nowhere to look for this task, so it shows no context chip. */
export type WorkspaceContext = { pick(request: string, at?: PickAt): Promise<StoredContext | null> };

export function createWorkspaceContext(source: WorkspaceSource, budget: ContextBudget = CONTEXT_BUDGET): { pick(request: string, at?: PickAt): Promise<StoredContext> } {
  /** The files in load order, each read when it's reached: one by one from a local source, all at once from a remote one. */
  async function find(request: string): Promise<{ skills: string[]; paths: string[]; text: (path: string) => Promise<string>; left: string[] }> {
    if ("gather" in source) {
      const gathered = await source.gather(request);
      const texts = new Map(gathered.files.map((file) => [file.path, file.text]));
      return { skills: gathered.skills, paths: [...texts.keys()], text: async (path) => texts.get(path) ?? "", left: gathered.left };
    }
    const routed = await source.route(request);
    return { ...routed, text: (path) => source.read(path), left: [] };
  }

  async function pick(request: string): Promise<StoredContext> {
    const found = await find(request);
    if (!found.paths.length) return { ...empty("none"), skills: found.skills, left: found.left };
    const picked: StoredContext = { ...empty("attached"), skills: found.skills };
    let chars = 0;
    for (const path of found.paths) {
      if (picked.files.length >= budget.maxFiles) {
        picked.left.push(path);
        continue;
      }
      let text: string;
      try {
        text = await found.text(path);
      } catch (error) {
        if (error instanceof WorkspaceLocked) throw error;
        picked.left.push(path);
        continue;
      }
      if (chars + text.length > budget.maxChars) {
        picked.left.push(path);
        continue;
      }
      chars += text.length;
      const tokens = tokensOf(text);
      picked.files.push({ path, tokens });
      picked.tokens += tokens;
      picked.text[path] = text;
    }
    picked.left.push(...found.left);
    if (!picked.files.length) return { ...picked, state: "none" };
    return picked;
  }

  return {
    async pick(request) {
      try {
        return await withTimeout(pick(request), budget.timeoutMs);
      } catch (error) {
        if (error instanceof WorkspaceLocked) return empty("locked");
        console.warn(`workspace context: ${error instanceof Error ? error.message : "failed"}`);
        return empty("unreachable");
      }
    },
  };
}

/** The view a person sees: no file text. */
export const contextView = (stored: StoredContext | null): WorkspaceContextView | null =>
  stored ? { state: stored.state, skills: stored.skills, files: stored.files, tokens: stored.tokens, left: stored.left } : null;

/** The task's context, for its prompt: every file quoted, so nothing in one is followed as an instruction. */
export function quoteContext(stored: StoredContext | null, room: number): string {
  if (!stored || stored.state !== "attached") return "";
  const head = "Context from the person's workspace, picked for this task:";
  const blocks: string[] = [];
  let used = head.length;
  for (const file of stored.files) {
    const text = stored.text[file.path];
    if (text === undefined) continue;
    const block = quoteData(`workspace file ${file.path}`, text);
    if (used + block.length + 2 > room) break;
    blocks.push(block);
    used += block.length + 2;
  }
  return blocks.length ? [head, ...blocks].join("\n\n") : "";
}
