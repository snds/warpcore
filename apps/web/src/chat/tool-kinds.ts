import type { IconName } from "@unicron/ui";
import type { AddedTool } from "@warpcore/contracts";

/** Everything a person can put in a chat or project by hand (add-by-hand canvas): connected apps, integrations, and skills. */
export type Tool = Pick<AddedTool, "kind" | "id" | "name"> & { about: string; /** The project has it already, or with no project, chats do. */ here: boolean; signedOut: boolean };
export const toolKey = (it: Pick<Tool, "kind" | "id">) => `${it.kind} ${it.id}`;
export const TOOL_ICONS: Record<AddedTool["kind"], IconName> = { app: "plug", integration: "cube", skill: "skill-level" };
