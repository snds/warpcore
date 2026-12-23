import type { ImportChat, ImportProject } from "./bundle";

/**
 * The work check (import canvas, decision 3), run before any chat text reaches a model: does a project hold work?
 * A work project never joins personal ones; it comes into a Work space. `work` when it names something from the
 * server's work markers (WARPCORE_WORK_MARKERS: words like an employer's name or its email domain), `personal` when
 * it names one of the person's own repos and nothing from work, else `unclear`, which asks once with Skip first.
 */
export type WorkGuess = { guess: "personal" | "work" | "unclear"; why: string };

const words = (s: string) => s.toLowerCase();

export function workCheck(project: Pick<ImportProject, "name" | "description" | "instructions" | "files" | "work">, chats: Pick<ImportChat, "title" | "messages">[], markers: readonly string[], ownRepos: readonly string[]): WorkGuess {
  const own = [project.name, project.description, project.instructions, ...project.files.map((f) => `${f.name}\n${f.text.slice(0, 20_000)}`)].map(words);
  // Chats are read only as far as their first few messages: enough to see a name, not the whole history.
  const talk = chats.flatMap((c) => [c.title, ...c.messages.slice(0, 6).map((m) => m.text.slice(0, 4_000))]).map(words);
  for (const marker of markers.map(words).filter(Boolean)) {
    if (own.some((t) => t.includes(marker))) return { guess: "work", why: `It mentions ${marker}.` };
    if (talk.some((t) => t.includes(marker))) return { guess: "work", why: `Its chats mention ${marker}.` };
  }
  const repo = ownRepos.map(words).find((r) => own.some((t) => t.includes(r)) || talk.some((t) => t.includes(r)));
  if (repo) return { guess: "personal", why: `It names ${repo}, one of your repos.` };
  if (project.work) return project.work;
  return { guess: "unclear", why: "It has no repo or workspace that says." };
}
