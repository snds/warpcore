import type { Project, ProjectStatus } from "@warpcore/contracts";
import { ProjectRows } from "../home/project-rows";
import { PROJECT_STATUS } from "./status";

/** The same rows, one group for each status that has projects. With every project active there's nothing to sort, so it's one list. */
export function ProjectsByStatus({ projects, onLongPress }: { projects: readonly Project[]; onLongPress?: (project: Project) => void }) {
  const of = (status: ProjectStatus) => projects.filter((p) => (p.status ?? "active") === status);
  if (of("active").length === projects.length) return <ProjectRows projects={projects} onLongPress={onLongPress} />;
  return (Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((status) => {
    const rows = of(status);
    return rows.length > 0 && <ProjectRows key={status} projects={rows} label={`${PROJECT_STATUS[status]} projects`} title={PROJECT_STATUS[status]} onLongPress={onLongPress} />;
  });
}
