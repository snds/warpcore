import type { ProjectStatus } from "@warpcore/contracts";

/** Where a project can stand, in the order its groups go. */
export const PROJECT_STATUS: Record<ProjectStatus, string> = { active: "Active", planning: "Planning", paused: "Paused" };
