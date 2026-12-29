import type { StoredTool } from "../db/schema";

/** Tools whose whole job is to say who is signed in, as Notion's and Sentry's do. */
const ASKS_WHO = /(^|[-_])(whoami|who_am_i|get[-_]?(self|me|current[-_]?user))$/i;

/** The ability that says whose account this is: it only reads, and needs nothing. Null: the app has none. */
export const whoTool = (tools: readonly StoredTool[]): string | null =>
  tools.find((tool) => tool.kind === "read" && ASKS_WHO.test(tool.name) && !(tool.parameters as { required?: unknown[] }).required?.length)?.name ?? null;

/** An email in the answer names the account, whatever shape the rest has. More than one could be anybody's. */
export function whoIn(answer: string): string | null {
  const found = new Set((answer.match(/[\w.+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) ?? []).map((it) => it.toLowerCase()));
  return found.size === 1 ? [...found][0]!.slice(0, 80) : null;
}
