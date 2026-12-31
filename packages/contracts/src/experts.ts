/**
 * What an agent is good at (agent roles canvas, approved by Sean 2026-12-29). A role says what an agent may do, and
 * Warpcore sets it; an expert is who's in charge of a thread. The ids are kept with chats, so they never change.
 */
export const EXPERTS = [
  { id: "design", name: "Design" },
  { id: "front_end", name: "Front end" },
  { id: "back_end", name: "Back end" },
  { id: "checker", name: "Checker" },
  { id: "general", name: "General" },
] as const;
export type ExpertId = (typeof EXPERTS)[number]["id"];

/** Null for none, and for one this version doesn't know. */
export const expertOf = (id: string | null | undefined) => EXPERTS.find((it) => it.id === id) ?? null;
