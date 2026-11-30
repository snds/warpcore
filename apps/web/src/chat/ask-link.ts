import { ProjectsResponse, type Project } from "@warpcore/contracts";

/**
 * Ask from another app (Synapse tray design G9, approved 2026-11-28): Synapse keeps no chats, so its Ask opens
 * `/ask?q=…&project=…&from=Synapse` here. The question waits in a new chat's box, quoted, for the person to send
 * or change; nothing is sent on its own. `project` is the workspace folder (`07-projects/26-synapse`), a project's
 * folder or its name, and files the new chat there when one matches. This module loads only when a link asked
 * (`ASK_HELD`), so the first screen doesn't carry it.
 */
/** Longest question taken from a link: the rest is left out, so an address can't fill the box without end. */
export const ASK_MAX = 8_000;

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

/** The id of the project `key` names among the person's projects, or null (no match, or they can't be read). */
export async function askedProjectId(key: string): Promise<string | null> {
  const r = await fetch("/api/projects", { credentials: "same-origin" });
  const parsed = ProjectsResponse.safeParse(r.ok ? await r.json() : null);
  return (parsed.success && matchProject(parsed.data.projects, key)?.id) || null;
}
