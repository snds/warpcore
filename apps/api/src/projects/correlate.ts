/**
 * "Looks like Warpcore. Continue there?" (T1.6; teardown B.3, K32). A conversation in no project is checked
 * against the person's projects after each answer, with no model call: nothing leaves the server. Signals add up:
 * the project named or mentioned by its handle, its repos, words shared with its tasks and docs, a shift from
 * asking to doing, and a conversation that keeps going. Only a strong enough match is suggested, and never across
 * the work/personal line; the caller filters by partition and by what was already offered.
 */

export type ProjectSignals = {
  id: string;
  name: string;
  folder: string;
  /** Its own repos and its tasks', as remotes (`https://github.com/snds/warpcore.git`). */
  repos: string[];
  /** Its tasks' and docs' titles. */
  titles: string[];
};

export type Match = { projectId: string; score: number; why: string[] };

/** A suggestion needs this much. Naming the project, its handle or its repo is enough on its own. */
export const SUGGEST_AT = 3;
/** A project the person said "Keep here" to comes back only on a much stronger signal (B.3). */
export const STRONG = 6;

const STOP = new Set(
  "a an and are as at be but by can do does for from get go has have how i if in into is it its just like make me my no not of on or our out please so some that the then there this to up us was we what when where which why will with you your".split(
    " ",
  ),
);
const DOING = /\b(let'?s (build|make|fix|add|do|start|plan)|can you (change|fix|add|build|update|write)|fix (the|this|it)|plan (this|it|the)|ship (it|this)|open a (pr|pull request)|make a task)\b/i;

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text: string, phrase: string) => phrase.trim().length > 1 && new RegExp(`(^|[^a-z0-9])${escape(phrase.toLowerCase())}($|[^a-z0-9])`, "i").test(text);

/** `owner/name` from a remote: `https://github.com/snds/warpcore.git` → `snds/warpcore`. */
export function repoName(remote: string): string | null {
  const m = remote.match(/[/:]([^/:]+)\/([^/]+?)(\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

/** How well a conversation matches one project, and why. */
export function scoreProject(text: string, turns: number, project: ProjectSignals): Match {
  const lower = text.toLowerCase();
  const why: string[] = [];
  let score = 0;
  if (mentions(lower, `@${project.folder}`)) {
    score += 4;
    why.push("handle");
  } else if (mentions(lower, project.name) || (project.folder.length > 3 && mentions(lower, project.folder))) {
    score += 3;
    why.push("name");
  }
  for (const remote of new Set(project.repos)) {
    const name = repoName(remote);
    if (!name) continue;
    const short = name.split("/")[1]!;
    if (lower.includes(name) || lower.includes(remote.toLowerCase().replace(/\.git$/, ""))) {
      score += 3;
      why.push("repo");
      break;
    }
    if (short.length > 3 && short !== project.folder && mentions(lower, short)) {
      score += 2;
      why.push("repo");
      break;
    }
  }
  // Words shared with its work: at least two in one title counts, up to two titles.
  const said = new Set(words(text));
  let shared = 0;
  for (const title of project.titles) {
    const overlap = new Set(words(title).filter((w) => said.has(w)));
    if (overlap.size >= 2) shared += 1;
    if (shared >= 2) break;
  }
  if (shared) {
    score += shared;
    why.push("work");
  }
  // These only add to a match that has something of the project's own in it.
  if (score > 0 && DOING.test(text)) {
    score += 0.5;
    why.push("doing");
  }
  if (score > 0 && turns >= 6) {
    score += 0.5;
    why.push("keeps going");
  }
  return { projectId: project.id, score, why };
}

/**
 * The projects to suggest for a conversation: those at or above SUGGEST_AT, best first. One, or the top two when
 * the second is within a point of the first (B.3). `kept` are projects the person kept the conversation out of:
 * they need STRONG.
 */
export function suggest(text: string, turns: number, projects: ProjectSignals[], kept: ReadonlySet<string> = new Set()): Match[] {
  const scored = projects
    .map((p) => scoreProject(text, turns, p))
    .filter((m) => m.score >= (kept.has(m.projectId) ? STRONG : SUGGEST_AT))
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return [];
  const [first, second] = scored;
  return second && first!.score - second.score < 1 ? [first!, second] : [first!];
}
