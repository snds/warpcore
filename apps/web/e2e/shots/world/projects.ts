import { Project, type AutomationRun } from "@warpcore/contracts";
import { ago, DAY, id, NOW, type Area } from "./kit";

/**
 * Projects' part of the stand-in: the four the chats are tagged with, and one made inactive, so the sidebar, the
 * Projects tab and every place that lists projects draw as they do for a person. No automation has run unseen.
 */

const project = (n: number, name: string, fields: Partial<Project> = {}) =>
  Project.parse({ id: id(6, n), name, folder: name, unsorted: false, partition: "personal", createdAt: ago(30 * DAY), updatedAt: ago(n * DAY), archived: false, ...fields });

const PROJECTS: Project[] = [project(1, "warpcore", { pinned: true }), project(2, "lockdown"), project(3, "unicron"), project(4, "vale"), project(5, "fontface", { archived: true })];

export type ProjectsWorld = { projects: Project[]; automationRuns: AutomationRun[] };

export const projects: Area<ProjectsWorld> = {
  world: { projects: PROJECTS, automationRuns: [] },
  empty: { projects: [], automationRuns: [] },
  handlers: {
    // Without ?archived=true only the active ones, as the server answers.
    "GET /projects": ({ world, query }) => ({ projects: query.get("archived") === "true" ? world.projects : world.projects.filter((p) => !p.archived) }),
    // Nothing made in a project's chats, and no factories.
    "GET /projects/:id/made": () => ({ items: [] }),
    "GET /projects/:id/factories": () => ({ factories: [] }),
    "GET /pulls": () => ({ pulls: [] }),
    "GET /automations": () => ({ automations: [] }),
    // A project's brain notes: none yet, and nothing proposed.
    "GET /brain/notes": () => ({ notes: [], proposals: [], asOf: new Date(NOW).toISOString() }),
    "GET /automations/runs": ({ world, query }) => ({ runs: query.get("unseen") === "true" ? world.automationRuns.filter((r) => !r.seenAt) : world.automationRuns }),
  },
};
