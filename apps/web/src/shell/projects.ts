import { useEffect, useMemo, useState } from "react";
import { ProjectsResponse, type Project, type Session } from "@warpcore/contracts";
import { notesPath, sessionPath } from "../chat/route";

/**
 * The person's projects, most active first: the newest conversation in each, then the newest
 * project. Archived ones and the one that holds unsorted tasks are left out. A failed read lists
 * none: the sidebar and Home never show an error of their own for it.
 */
export function useProjects(sessions: Session[]): Project[] {
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/projects", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        const parsed = ProjectsResponse.safeParse(body);
        if (live && parsed.success) setProjects(parsed.data.projects.filter((p) => !p.archived && !p.unsorted));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => {
    const latest = lastActive(sessions);
    const active = (p: Project) => latest.get(p.id) ?? p.updatedAt;
    return [...projects].sort((a, b) => active(b).localeCompare(active(a)));
  }, [projects, sessions]);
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

/** A project opens on its own chat until the project page lands (T1.12); one with no chat yet, on what it knows. */
export function projectHref(project: Project, sessions: Session[]): string {
  const chat = sessions.find((s) => s.kind === "project_chat" && s.projectId === project.id);
  return chat ? sessionPath(chat.id) : notesPath(project.id);
}

/** "sean@example.com" → "Sean": the part before the @, its first letter capital. */
export function nameFrom(viewer: string | null | undefined): string {
  const local = viewer?.split("@")[0]?.split(/[._-]/)[0] ?? "";
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "You";
}
