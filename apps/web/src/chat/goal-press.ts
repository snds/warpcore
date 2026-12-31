import { GoalResponse } from "@warpcore/contracts/project-asks";
import { apiRequest } from "./api";

// Apart from the card, so Home doesn't load what draws it.
export const START = "Start it";
export const NOT_NOW = "Not now";
export const LEAVE_OUT = "Leave it out";
export const addLabel = (project: string) => `Add ${project}`;

/** A person's press on a goal, or on one of its parts. */
export const pressGoal = (id: string, press: string) => apiRequest(GoalResponse, `/goals/${id}/${press}`, {}).then((r) => r.goal);
