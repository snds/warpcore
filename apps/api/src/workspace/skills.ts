import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { syCall } from "./sy-service";

/**
 * The one place skills are looked up in the person's workspace (agent roles canvas, "New experts"). Each skill says in
 * its own file what it's for, and what's asked for is matched against that by words, rare ones counting most, so a
 * skill is found however it was added and nothing has to be registered here first.
 *
 * From Synapse's service when it's beside this server, else from the workspace folder Warpcore keeps.
 */
export type FoundSkill = { name: string; /** What it's for, cut to a few lines. */ about: string; path: string };
export type SkillShelf = { list(): Promise<FoundSkill[]>; read(path: string): Promise<string> };

const SKILLS = "03-skills";
const FILE = /^03-skills\/[\w.-]+\/SKILL\.md$/;
const ABOUT_CHARS = 1_500;
const SHOWN_CHARS = 280;
/** A list is read again after this, so a skill added a minute ago is found. */
const KEPT_MS = 60_000;

/** The name and description at the top of a skill's file: plain, quoted, or folded over lines. */
export function headOf(text: string): { name: string; about: string } | null {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
  if (!head) return null;
  const field = (key: string) => {
    const at = new RegExp(`^${key}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*|\\r?\\n(?=\\r?\\n[ \\t]))*)`, "m").exec(head)?.[1] ?? "";
    return at.replace(/^[>|][+-]?\s*\n/, "").replace(/\s+/g, " ").trim().replace(/^(["'])(.*)\1$/, "$2");
  };
  const name = field("name");
  return name ? { name, about: field("description") } : null;
}

export function synapseShelf(socketPath: string, call = syCall): SkillShelf {
  const str = (it: unknown) => (typeof it === "string" ? it : "");
  return {
    async list() {
      const all = await call(socketPath, "skills", {});
      return (Array.isArray(all) ? (all as Record<string, unknown>[]) : []).map((it) => ({ name: str(it.name), about: str(it.description), path: str(it.path) }));
    },
    async read(path) {
      const text = ((await call(socketPath, "file", { path })) as { file?: { text?: unknown } | null } | null)?.file?.text;
      if (typeof text !== "string") throw new Error("that skill couldn't be opened");
      return text;
    },
  };
}

export function folderShelf(root: string): SkillShelf {
  const read = (path: string) => readFile(join(root, path), "utf8");
  return {
    async list() {
      const folders = await readdir(join(root, SKILLS), { withFileTypes: true }).catch(() => []);
      const all = await Promise.all(
        folders.filter((it) => it.isDirectory()).map(async (it) => {
          const path = `${SKILLS}/${it.name}/SKILL.md`;
          const head = headOf(await read(path).catch(() => ""));
          return head && { ...head, path };
        }),
      );
      return all.filter((it) => it !== null);
    },
    read,
  };
}

const COMMON = new Set("in to of on at is an as by or be we me my do so if up no the and for with that this from into onto your you our are was were will can could should would have has had not but all any its it about what when where which who how why then than them they their there here just also please make makes made making sure use uses used using via per out off over under more most some such each only very need needs want wants work job new skill whenever".split(" "));
/** Close enough to match "modeling" with "model", without a dictionary. */
const stem = (word: string) => (word.length > 4 ? word.replace(/(ings?|ers?|ed|es|s)$/, "") : word.replace(/s$/, ""));
const wordsIn = (text: string) => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((it) => it.length > 1 && !COMMON.has(it)).map(stem))];

/** Those that say they're for this, best first. Empty when none covers even half of what was asked. */
export function bestOf(all: readonly FoundSkill[], wanted: string, most = 6): FoundSkill[] {
  const asked = wordsIn(wanted);
  const shelf = all.map((it) => ({ it, name: new Set(wordsIn(it.name)), about: new Set(wordsIn(it.about)) }));
  // A word no skill has says something's missing, but one odd word ("a chair") shouldn't hide the rest.
  const seenIn = (word: string) => shelf.filter(({ name, about }) => name.has(word) || about.has(word)).length || shelf.length * 0.02;
  const weight = new Map(asked.map((word) => [word, Math.log((shelf.length + 1) / (seenIn(word) + 1)) + 0.1]));
  const whole = asked.reduce((sum, word) => sum + weight.get(word)!, 0);
  return shelf
    .map(({ it, name, about }) => {
      const covered = asked.filter((word) => name.has(word) || about.has(word));
      return { it, share: covered.reduce((sum, word) => sum + weight.get(word)!, 0) / (whole || 1), score: covered.reduce((sum, word) => sum + weight.get(word)! * (name.has(word) ? 2 : 1), 0) };
    })
    .filter((one) => one.share >= 0.5)
    .sort((a, b) => b.score - a.score || a.it.name.localeCompare(b.it.name))
    .slice(0, most)
    .map(({ it }) => ({ ...it, about: it.about.slice(0, SHOWN_CHARS) }));
}

export function createSkills(shelf: SkillShelf, now: () => number = Date.now) {
  let kept: { at: number; all: Promise<FoundSkill[]> } | null = null;
  const all = () => {
    if (!kept || now() - kept.at > KEPT_MS) {
      // A name goes into prompts and names a folder, so one that's anything else isn't a skill.
      const read = shelf.list().then((list) => list.filter((it) => /^[\w.-]{1,80}$/.test(it.name) && FILE.test(it.path)).map((it) => ({ ...it, about: it.about.slice(0, ABOUT_CHARS) })));
      kept = { at: now(), all: read };
      read.catch(() => (kept = null));
    }
    return kept.all;
  };
  const named = async (names: readonly string[]) => {
    const list = await all();
    return [...new Set(names.map((it) => it.trim().toLowerCase()))].flatMap((name) => list.find((it) => it.name.toLowerCase() === name) ?? []);
  };
  return {
    /** Whether there are any at all. */
    any: async () => (await all()).length > 0,
    /** Every one there is, with what it says it's for. */
    all,
    find: async (wanted: string) => bestOf(await all(), wanted),
    /** The ones that are really there, in the order named. */
    named,
    /** A skill's own words, without its settings. Null: there's none by that name. */
    async read(name: string): Promise<string | null> {
      const [it] = await named([name]);
      return it ? (await shelf.read(it.path)).replace(/^---\r?\n[\s\S]*?\r?\n---\s*/, "") : null;
    },
  };
}
export type Skills = ReturnType<typeof createSkills>;
