import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Lesson } from "@warpcore/contracts/this-computer";
import { z } from "zod";
import { applied, changeIn } from "./names";

/**
 * What Warpcore learns from the person's corrections, kept on this computer. Only from things they did, and every lesson
 * can be forgotten in Settings.
 *
 * A lesson about a source can only keep the helper from pointing out the same kind of thing again. It never touches a
 * rating from the scan, and the kinds in `NEVER` aren't learned: one tool being fine says nothing about the next.
 */
const Name = z.object({ owner: z.string(), swap: z.object({ from: z.string(), to: z.string() }).nullable(), chats: z.array(z.string()), helped: z.number(), at: z.string() });
const Source = z.object({ what: z.string(), says: z.string(), from: z.string(), helped: z.number(), at: z.string() });
const Kept = z.object({ names: z.array(Name), sources: z.array(Source) });
type Name = z.infer<typeof Name>;
type Source = z.infer<typeof Source>;

/** Once can be a one-off. The same correction in two chats is how they want it. */
const ENOUGH = 2;
/** The most kept of each. The oldest go first. */
const MOST = 60;
/** The most the helper is reminded of in one question, so it stays quick in little memory. */
export const REMINDED = 4;
const SAYS = 160;
const NEVER = new Set(["typing", "wallet", "environment", "conceal"]);

const idOf = (...words: string[]) => createHash("sha256").update(words.join("\0")).digest("hex").slice(0, 16);
const nameId = (it: Name) => idOf("names", it.owner, it.swap?.from.toLowerCase() ?? "", it.swap?.to ?? "");
const sourceId = (it: Pick<Source, "what" | "says">) => idOf("sources", it.what, it.says);

export type Reminder = { id: string; what: string; says: string };

export function createLessons({ file, now = () => new Date() }: { /** Null: only until this server stops. */ file: string | null; now?: () => Date }) {
  let names: Name[] = [];
  let sources: Source[] = [];
  const loaded = (async () => {
    if (!file) return;
    const kept = Kept.safeParse(await readFile(file, "utf8").then(JSON.parse, () => null));
    if (kept.success) ({ names, sources } = kept.data);
  })();
  let saving: Promise<void> = Promise.resolve();
  const save = () => {
    [names, sources] = [names.slice(-MOST), sources.slice(-MOST)];
    if (!file) return;
    saving = saving
      .then(async () => {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(`${file}.new`, JSON.stringify({ names, sources }), { mode: 0o600 });
        await rename(`${file}.new`, file);
      })
      .catch((error: unknown) => console.error("lessons weren't saved:", error instanceof Error ? error.name : "unknown"));
  };
  const stands = (it: Name) => it.chats.length >= ENOUGH;

  return {
    /** A person renamed a chat Warpcore had named. */
    async renamed(owner: string, chat: string, written: string, title: string, project: string | null): Promise<void> {
      await loaded;
      const has = (name: string) => applied(name, { swap: null }, project) !== name;
      // Putting back what a lesson took away means it was wrong.
      const wrong = (it: Name) => it.owner === owner && (it.swap ? changeIn(written, title, null)?.swap?.from === it.swap.to && changeIn(written, title, null)?.swap?.to.toLowerCase() === it.swap.from.toLowerCase() : !has(written) && has(title));
      const before = names.length;
      names = names.filter((it) => !wrong(it));
      if (names.length !== before) return save();
      const change = changeIn(written, title, project);
      if (!change) return;
      const lesson: Name = { owner, swap: change.swap, chats: [], helped: 0, at: now().toISOString() };
      const known = names.find((it) => nameId(it) === nameId(lesson));
      const next = known ?? lesson;
      if (!next.chats.includes(chat)) next.chats = [...next.chats, chat].slice(-MOST);
      // One word can't stand for two: the newest wins.
      names = [...names.filter((it) => it !== next && !(it.owner === owner && it.swap && change.swap && it.swap.from.toLowerCase() === change.swap.from.toLowerCase())), next];
      save();
    },
    /** A name Warpcore wrote, the way the person likes them. */
    async named(owner: string, title: string, project: string | null): Promise<string> {
      await loaded;
      let out = title;
      for (const it of names) {
        if (it.owner !== owner || !stands(it)) continue;
        const next = applied(out, it, project);
        if (next === out) continue;
        out = next;
        it.helped += 1;
      }
      if (out !== title) save();
      return out;
    },
    /** The person added parts the helper had pointed out. Answers with the lessons that are new. */
    async fine(from: string, parts: { what: string; says: string }[]): Promise<string[]> {
      await loaded;
      const fresh = parts
        .filter((it) => !NEVER.has(it.what))
        .map((it) => ({ what: it.what, says: it.says.replace(/\s+/g, " ").slice(0, SAYS), from, helped: 0, at: now().toISOString() }))
        .filter((it, i, all) => ![...sources, ...all.slice(0, i)].some((x) => sourceId(x) === sourceId(it)));
      if (fresh.length) {
        sources.push(...fresh);
        save();
      }
      return fresh.map(sourceId);
    },
    /** What to remind the helper of when it's asked about one kind of thing: the newest few. */
    async about(what: string): Promise<Reminder[]> {
      await loaded;
      return sources.filter((it) => it.what === what && !NEVER.has(what)).slice(-REMINDED).map((it) => ({ id: sourceId(it), what: it.what, says: it.says }));
    },
    /** These changed an answer. */
    helped(ids: string[]): void {
      for (const it of sources) if (ids.includes(sourceId(it))) it.helped += 1;
      save();
    },
    async list(owner: string): Promise<Lesson[]> {
      await loaded;
      return [
        ...names.filter((it) => it.owner === owner && stands(it)).map((it) => ({ about: "names" as const, id: nameId(it), swap: it.swap, chats: it.chats.length, helped: it.helped, at: it.at })),
        ...sources.map((it) => ({ about: "sources" as const, id: sourceId(it), what: it.what, from: it.from, helped: it.helped, at: it.at })),
      ].reverse();
    },
    async forget(owner: string, id: string): Promise<void> {
      await loaded;
      names = names.filter((it) => it.owner !== owner || nameId(it) !== id);
      sources = sources.filter((it) => sourceId(it) !== id);
      save();
    },
    saved: () => saving,
  };
}
export type Lessons = ReturnType<typeof createLessons>;
