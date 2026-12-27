import type { Home } from "./host";

/** Setup's steps, in order (canvas 2026-12-21, decision 1: five, and no numbers). */
export const STEPS = ["welcome", "workspace", "models", "tools", "ready"] as const;
export type StepId = (typeof STEPS)[number];

export const STEP_NAMES: Record<StepId, string> = {
  welcome: "Welcome",
  workspace: "Workspace",
  models: "Models",
  tools: "Tools",
  ready: "Ready",
};

/** A server already has its workspace, models and tools, so connecting to one goes straight to Ready. */
export function stepsFor(home: Home): readonly StepId[] {
  return home === "here" ? STEPS : ["welcome", "ready"];
}
