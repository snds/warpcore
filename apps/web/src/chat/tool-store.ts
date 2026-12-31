import { useEffect, useState } from "react";
import { ProjectResponse, SkillsResponse, type Partition, type Project } from "@warpcore/contracts";
import { GITHUB_URL, pickAccount, type AccountChoice } from "@warpcore/contracts/connected-apps";
import type { Integration } from "@warpcore/contracts/integrations";
import { choose, useApps, type App } from "../settings/connectors/store";
import { changeIntegration, useIntegrations } from "../settings/integrations/store";
import { projectsChanged } from "../shell/projects";
import { apiRequest } from "./api";
import type { Tool } from "./tool-kinds";

export type InProject = Pick<Project, "id" | "name" | "skills">;

let skills: Promise<SkillsResponse["skills"]> | null = null;
/** Read again each time a list opens, so a new one is there. The last answer shows meanwhile. */
function useSkills() {
  const [all, setAll] = useState<SkillsResponse["skills"] | null>(null);
  useEffect(() => {
    let live = true;
    const show = (it: SkillsResponse["skills"]) => live && setAll(it);
    void skills?.then(show, () => undefined);
    skills = apiRequest(SkillsResponse, "/skills").then((it) => it.skills);
    skills.then(show, () => live && setAll((now) => now ?? []));
    return () => void (live = false);
  }, []);
  return all;
}

export const appIsHere = (app: App, choices: readonly AccountChoice[], projectId: string | null) => pickAccount(app.accounts, choices, app.url, { id: "", projectId });
export const integrationIsHere = (it: Integration, projectId: string | null) => (projectId === null ? it.chats : it.projects === "all" || (Array.isArray(it.projects) && it.projects.includes(projectId)));

/** Null until the first answers are in. A part that can't be read is left out. */
export function useTools(project: InProject | null, partition: Partition): Tool[] | null {
  const apps = useApps();
  const integrations = useIntegrations();
  const all = useSkills();
  if (!apps || (!integrations.data && !integrations.failed) || !all) return null;
  const id = project?.id ?? null;
  const has = new Set(project?.skills ?? []);
  const tools: Tool[] = [];
  // A work chat never uses other apps, and GitHub is an account for repos, with no tools of its own.
  if ("apps" in apps && apps.available && partition !== "work")
    for (const app of apps.apps) {
      if (app.url === GITHUB_URL || !app.accounts.some((it) => it.enabled)) continue;
      const now = appIsHere(app, apps.choices, id);
      const usual = now.account ?? app.accounts.find((it) => it.enabled)!;
      tools.push({ kind: "app", id: app.url, name: app.name, about: "", here: !now.off && (now.account !== null || now.ask.length > 0), signedOut: usual.state === "needs_signin" });
    }
  for (const it of integrations.data?.integrations ?? []) if (it.on) tools.push({ kind: "integration", id: it.id, name: it.name, about: it.description ?? "", here: integrationIsHere(it, id), signedOut: false });
  for (const it of all) tools.push({ kind: "skill", id: it.name, name: it.name, about: it.about, here: has.has(it.name), signedOut: false });
  return tools;
}

/** Gives the project something for good: every chat and thread in it has it from then on. */
export async function giveProject(tool: Pick<Tool, "kind" | "id">, project: InProject, world: { apps: App[]; choices: readonly AccountChoice[]; integrations: readonly Integration[] }): Promise<void> {
  if (tool.kind === "app") {
    const app = world.apps.find((it) => it.url === tool.id);
    if (!app) return;
    // Left out until now: it goes back to the usual account. With none for this project, it gets the first there is.
    const rest = world.choices.filter((it) => !(it.app === app.url && it.place.in === "project" && it.place.id === project.id));
    const usual = pickAccount(app.accounts, rest, app.url, { id: "", projectId: project.id }).account;
    await choose(app.url, { in: "project", id: project.id }, usual ? "default" : (app.accounts.find((it) => it.enabled)?.id ?? "default"));
  } else if (tool.kind === "integration") {
    const it = world.integrations.find((one) => one.id === tool.id);
    if (it && it.projects !== "all") await changeIntegration(it.id, { projects: [...(Array.isArray(it.projects) ? it.projects : []), project.id] });
  } else await setProjectSkills(project.id, [...(project.skills ?? []), tool.id]);
}

export async function setProjectSkills(id: string, next: string[]): Promise<void> {
  await apiRequest(ProjectResponse, `/projects/${id}`, { skills: [...new Set(next)] }, "PATCH");
  projectsChanged();
}
