/**
 * Who a thread's expert brought in for a reply (agent roles canvas, approved by Sean 2026-12-29). It's kept as one of
 * the reply's own calls, so a chat's messages hold what each was asked and what it made.
 */
export const BRING_IN_TOOL = "bring_in";
/** At a time. They can't bring in more, so there's never another level under them. */
export const MAX_CREW = 3;

export type CrewMember = { name: string; job: string; state: "working" | "done" | "failed"; made: string };

const wordsOf = (it: unknown, most: number) => (typeof it === "string" ? it.trim().slice(0, most) : "");

/** Reads what a model wrote, or what was kept of it. Null when nobody in it has both a name and a job. */
export function crewIn(text: string): CrewMember[] | null {
  let people: unknown;
  try {
    people = (JSON.parse(text) as { people?: unknown } | null)?.people;
  } catch {
    return null;
  }
  if (!Array.isArray(people)) return null;
  const crew: CrewMember[] = [];
  for (const it of people as Partial<Record<keyof CrewMember, unknown>>[]) {
    const name = wordsOf(it?.name, 40);
    const job = wordsOf(it?.job, 8_000);
    if (!name || !job || crew.some((other) => other.name.toLowerCase() === name.toLowerCase())) continue;
    crew.push({ name, job, state: it.state === "done" || it.state === "failed" ? it.state : "working", made: wordsOf(it.made, 20_000) });
  }
  return crew.length ? crew.slice(0, MAX_CREW) : null;
}
