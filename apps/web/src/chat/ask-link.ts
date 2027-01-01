import { COMBINE_WORDS, combineRequest, ProjectsResponse, skillNames, SkillsRepoResponse, type Project, type TaskRepo } from "@warpcore/contracts";

/**
 * Ask from another app (Synapse tray design G9, approved 2026-11-28): Synapse keeps no chats, so its Ask opens
 * `/ask?q=…&project=…&from=Synapse` here. The question waits in a new chat's box, quoted, for the person to send
 * or change; nothing is sent on its own. `project` is the workspace folder (`07-projects/26-synapse`), a project's
 * folder or its name, and files the new chat there when one matches.
 *
 * `make=note` or `make=skill`, with `about=…`, asks for a draft instead (Synapse's parts move here, approved
 * 2026-12-31). The box gets the request in the person's own voice, and the chat works in the repo their workspace is
 * kept in, so what's written waits as changes to approve, like any other work in a repo. `q` is then what to work from.
 * `make=combine`, with `skills=one,two`, asks for one skill from those (canvas approved 2026-12-31). This module loads only when a link asked
 * (`ASK_HELD`), so the first screen doesn't carry it.
 */
/** Longest question taken from a link: the rest is left out, so an address can't fill the box without end. */
export const ASK_MAX = 8_000;

/** Longest subject of a draft. */
export const ABOUT_MAX = 120;

export type DraftAsk = { kind: "note" | "skill"; about: string } | { kind: "combine"; skills: string[] };
export type AskLink = { draft: string; project: string | null; make: DraftAsk | null };

/** What a link asks to have drafted. Its subject is one plain line, so it can't pass for more of the request. */
function draftAsk(query: URLSearchParams): DraftAsk | null {
  const kind = query.get("make");
  if (kind === "combine") {
    const skills = skillNames(query.get("skills") ?? "");
    return skills && { kind, skills };
  }
  const about = (query.get("about") ?? "").replace(/[\s"“”]+/g, " ").trim().slice(0, ABOUT_MAX).trim();
  return (kind === "note" || kind === "skill") && about ? { kind, about } : null;
}

/** The request, as the person would put it. With no repo to write in, the draft is shown in the chat. */
export function draftWords(ask: DraftAsk, inRepo: boolean): string {
  if (ask.kind === "combine") return combineRequest(COMBINE_WORDS, ask.skills);
  const { kind, about } = ask;
  return [
    kind === "note" ? `Draft a note about "${about}" for my workspace.` : `Make a skill for "${about}" in my workspace.`,
    `Use only what my workspace already knows, and name the files it came from. If it knows nothing about this, say so and change nothing.`,
    ...(inRepo
      ? [`If a ${kind} there already covers part of it, add to that one. Follow the workspace's own rules for ${kind}s, and run its checks. I'll approve the changes before they're saved.`]
      : ["Show me the whole draft here."]),
  ].join("\n\n");
}

/** What a link puts in the box, and the project it names, or null when it asks nothing. */
export function askLink(search: string): AskLink | null {
  const query = new URLSearchParams(search);
  const make = draftAsk(query);
  // Two skills say all there is to work from.
  const q = make?.kind === "combine" ? "" : (query.get("q") ?? "").trim().slice(0, ASK_MAX);
  if (!q && !make) return null;
  const from = (query.get("from") ?? "").trim().slice(0, 40);
  const quoted = q
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
  const project = (query.get("project") ?? "").trim() || null;
  return { draft: q && `${from ? `From ${from}:` : "From another app:"}\n\n${quoted}\n\n`, project, make };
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

/** The repo the person's workspace is kept in, or null (there's none here, or it can't be read). */
export async function workspaceRepo(): Promise<TaskRepo | null> {
  const r = await fetch("/api/skills/repo", { credentials: "same-origin" });
  const parsed = SkillsRepoResponse.safeParse(r.ok ? await r.json() : null);
  return parsed.success ? parsed.data.repo : null;
}
