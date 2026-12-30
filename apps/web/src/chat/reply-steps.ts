/**
 * Living replies (TH.9): what a reply is doing, step by step, in plain words, each with its own
 * time. A step starts when the model calls a tool and ends at its result, or when words begin.
 */
export type ReplyStep = { id: string; label: string; startedAt: number; endedAt: number | null };

/** A tool's plain words while it runs. One the app doesn't know yet says its own name. */
const TOOL_WORDS: Record<string, string> = {
  start_task: "Starting work",
  set_reminder: "Setting a reminder",
  bring_in: "Working with others",
  update_checklist: "Updating the plan",
  web_search: "Searching the web",
};

export function toolWords(name: string): string {
  return TOOL_WORDS[name] ?? `Using ${name.replace(/[_-]+/g, " ").trim()}`;
}

/** A tool call begins a step, and ends any step still open. */
export function stepStarted(steps: readonly ReplyStep[], call: { id: string; name: string }, now: number): ReplyStep[] {
  // One that comes again only says how far it is.
  if (steps.some((step) => step.id === call.id)) return [...steps];
  return [...endOpen(steps, now), { id: call.id, label: toolWords(call.name), startedAt: now, endedAt: null }];
}

/** Its result ends the step with that call's id. */
export function stepEnded(steps: readonly ReplyStep[], id: string, now: number): ReplyStep[] {
  return steps.map((step) => (step.id === id && step.endedAt === null ? { ...step, endedAt: now } : step));
}

/** Words arriving end whatever step was open. */
export function endOpen(steps: readonly ReplyStep[], now: number): ReplyStep[] {
  return steps.some((s) => s.endedAt === null) ? steps.map((step) => (step.endedAt === null ? { ...step, endedAt: now } : step)) : [...steps];
}

/** `0:04`, `1:12`: a step's time. */
export function stepTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The quiet line finished steps fold into: `2 steps · 0:09`. */
export function foldedLine(steps: readonly ReplyStep[]): string | null {
  const done = steps.filter((s) => s.endedAt !== null);
  if (done.length === 0) return null;
  const ms = done.reduce((sum, s) => sum + (s.endedAt! - s.startedAt), 0);
  return `${done.length === 1 ? "1 step" : `${done.length} steps`} · ${stepTime(ms)}`;
}
