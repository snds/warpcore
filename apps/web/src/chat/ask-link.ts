import type { Project } from "@warpcore/contracts";

/**
 * Ask from another app (Synapse tray design G9, approved 2026-11-28): Synapse keeps no chats, so its Ask opens
 * `/ask?q=…&project=…&from=Synapse` here. The question waits in a new chat's box, quoted, for the person to send
 * or change; nothing is sent on its own. `project` is the workspace folder (`07-projects/26-synapse`), a project's
 * folder or its name, and files the new chat there when one matches.
 */
export const ASK_PATH = "/ask";
/** Longest question taken from a link: the rest is left out, so an address can't fill the box without end. */
export const ASK_MAX = 8_000;
const PENDING = "warpcore.ask-project";

export type AskLink = { draft: string; project: string | null };

/** The draft and the project a link asks for, or null when it asks nothing. */
export function askLink(search: string): AskLink | null {
  const query = new URLSearchParams(search);
  const q = (query.get("q") ?? "").trim().slice(0, ASK_MAX);
  if (!q) return null;
  const from = (query.get("from") ?? "").trim().slice(0, 40);
  const quoted = q
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
  const project = (query.get("project") ?? "").trim() || null;
  return { draft: `${from ? `From ${from}:` : "From another app:"}\n\n${quoted}\n\n`, project };
}

/** The project a link names: its workspace folder first, then its folder, then its name, ignoring case. */
export function matchProject(projects: readonly Project[], key: string): Project | undefined {
  const k = key.toLowerCase().replace(/\/+$/, "");
  const live = projects.filter((p) => !p.archived && !p.unsorted);
  return (
    live.find((p) => p.context?.path?.toLowerCase() === k) ??
    live.find((p) => p.folder.toLowerCase() === k || p.folder.toLowerCase() === k.split("/").pop()) ??
    live.find((p) => p.name.toLowerCase() === k)
  );
}

/** Kept for the new chat to pick up once projects load. Session storage: it shouldn't outlive the tab. */
export function holdAskProject(key: string | null) {
  try {
    if (key) sessionStorage.setItem(PENDING, key);
    else sessionStorage.removeItem(PENDING);
  } catch {
    // The chat starts in no project; the person can pick one on the composer's chip.
  }
}

/** The held project, once: taking it clears it. */
export function takeAskProject(): string | null {
  try {
    const key = sessionStorage.getItem(PENDING);
    sessionStorage.removeItem(PENDING);
    return key;
  } catch {
    return null;
  }
}
