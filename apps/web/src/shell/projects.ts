import { useEffect, useMemo, useState } from "react";
import type { IconName } from "@unicron/ui";
import { ProjectsResponse, type Project, type ProjectNotify, type Session } from "@warpcore/contracts";
import { offline } from "../chat/offline-store";
import { projectPath, sessionPath } from "../chat/route";

export const PROJECTS_CHANGED = "warpcore:projects-changed";

/** A project was made or changed here: every list of projects reads them again. */
export function projectsChanged() {
  window.dispatchEvent(new Event(PROJECTS_CHANGED));
}

/** The glyph a project shows until the person picks one (TH.3). */
export const DEFAULT_PROJECT_ICON = "folder";

/**
 * A project's mark: its own glyph and colour, or the defaults. The default colour comes from its id,
 * so it stays the same everywhere and from one visit to the next. Colour 0 is none: a neutral tile.
 */
export function projectMark(project: Pick<Project, "id" | "icon" | "swatch">): { icon: IconName; swatch: number | null } {
  return { icon: (project.icon ?? DEFAULT_PROJECT_ICON) as IconName, swatch: project.swatch === 0 ? null : (project.swatch ?? defaultSwatch(project.id)) };
}

/** The colour a project has until the person picks one: from its id, 1 to 12. */
export function defaultSwatch(id: string): number {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (hash % 12) + 1;
}

/**
 * The person's projects, pinned ones first, then most active: the newest conversation in each,
 * then the newest project. Archived ones and the one that holds unsorted tasks are left out. A failed read lists
 * none: the sidebar and Home never show an error of their own for it.
 */
export function useProjects(sessions: Session[]): Project[] {
  return useProjectsLoad(sessions).projects;
}

/**
 * The same projects, and whether the last read failed: for the pages whose whole job is projects
 * (Projects, a project's page), which say so and offer Try again instead of looking empty.
 */
export function useProjectsLoad(sessions: Session[]): { projects: Project[]; failed: boolean } {
  const { projects, failed } = useProjectRowsLoad(false);
  const sorted = useMemo(() => {
    const latest = lastActive(sessions);
    const active = (p: Project) => latest.get(p.id) ?? p.updatedAt;
    return [...projects].sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false) || active(b).localeCompare(active(a)));
  }, [projects, sessions]);
  return { projects: sorted, failed };
}

/** The person's inactive projects (TH.3), the most recently changed first, to make one active again. */
export function useInactiveProjects(): Project[] {
  const projects = useProjectRows(true);
  return useMemo(() => [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [projects]);
}

/** The person's projects, active or inactive, read again whenever one changes here. Unsorted is left out. */
/**
 * Every project's name by its id, active or inactive: what the Library tags each doc with, so a
 * doc of an inactive project still says where it came from (TH.3).
 */
export function useProjectNames(): ReadonlyMap<string, string> {
  const projects = useProjectRows("all");
  return useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
}

/** What each project tells the person about (Project Settings, Notifications), by its id. Unknown: the default. */
export function useProjectNotify(): ReadonlyMap<string, ProjectNotify> {
  const projects = useProjectRows("all");
  return useMemo(() => new Map(projects.map((p) => [p.id, p.notify ?? "needs_you"])), [projects]);
}

function useProjectRows(which: boolean | "all"): Project[] {
  return useProjectRowsLoad(which).projects;
}

function useProjectRowsLoad(which: boolean | "all"): { projects: Project[]; failed: boolean } {
  const inactive = which !== false;
  const [projects, setProjects] = useState<Project[]>([]);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const again = () => setVersion((v) => v + 1);
    // Back on this page: another device may have changed one.
    const back = () => document.visibilityState === "visible" && again();
    window.addEventListener(PROJECTS_CHANGED, again);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener(PROJECTS_CHANGED, again);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);
  useEffect(() => {
    let live = true;
    const shown = (list: Project[]) => list.filter((p) => (which === "all" || p.archived === inactive) && !p.unsorted);
    fetch(inactive ? "/api/projects?archived=true" : "/api/projects", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        const parsed = ProjectsResponse.safeParse(body);
        if (parsed.success) void offline.keepProjects(inactive, parsed.data.projects);
        if (!live) return;
        // A failed read keeps the last list shown and says so; a good one clears the failure.
        setFailed(!parsed.success);
        if (parsed.success) setProjects(shown(parsed.data.projects));
      })
      .catch(async () => {
        // Nothing arrived: the list as this device last saw it.
        const kept = await offline.projects(inactive);
        if (!live) return;
        setFailed(!kept);
        if (kept) setProjects((now) => (now.length ? now : shown(kept)));
      });
    return () => {
      live = false;
    };
  }, [version, inactive, which]);
  return { projects, failed };
}

/** When each project last had a conversation move, by its id. */
export function lastActive(sessions: Session[]): Map<string, string> {
  const latest = new Map<string, string>();
  for (const s of sessions) {
    if (!s.projectId) continue;
    const seen = latest.get(s.projectId);
    if (!seen || s.updatedAt > seen) latest.set(s.projectId, s.updatedAt);
  }
  return latest;
}

/** A project opens on its own chat, with its panel beside it; one with no chat yet, on its own page: its threads and context. */
export function projectHref(project: Pick<Project, "id">, sessions: Session[]): string {
  const chat = sessions.find((s) => s.kind === "project_chat" && s.projectId === project.id);
  return chat ? sessionPath(chat.id) : projectPath(project.id);
}

/** "sean@example.com" → "Sean": the part before the @, its first letter capital. */
/** Mailbox names that say what an address is for, not who reads it ("hello@", "info@"). */
const ROLE_MAILBOXES = new Set(["hello", "hi", "hey", "info", "contact", "mail", "me", "admin", "team", "office", "support", "inbox"]);

/** The desktop app running on its own: its server knows one person, whoever is at the computer. */
export const onThisComputer = (viewer: string | null | undefined) => viewer?.endsWith("@this-computer.local") === true;

/** A first name for a greeting, or nothing when the address doesn't hold one ("hello@" isn't a name). */
export function greetingNameFrom(viewer: string | null | undefined): string | undefined {
  const local = viewer?.split("@")[0]?.split(/[._-]/)[0]?.toLowerCase() ?? "";
  if (!local || onThisComputer(viewer) || ROLE_MAILBOXES.has(local) || /\d/.test(local)) return undefined;
  return local.charAt(0).toUpperCase() + local.slice(1);
}

export function nameFrom(viewer: string | null | undefined): string {
  const local = viewer?.split("@")[0]?.split(/[._-]/)[0] ?? "";
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "You";
}
