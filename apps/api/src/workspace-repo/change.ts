import { gzipSync } from "node:zlib";
import { mergeLock, sameLock } from "./merge-lock";

/** Working out what to send to the save job, from the list here and GitHub's. */

/** All the job's inputs together. */
export const MOST = 65_535;

/** A change that was sent: the list it started from, and the list it asked for. */
export type Sent = { base: string; lock: string };

type Entry = { item?: { source?: string; path?: string }; mode?: string; path?: string; held?: string; state?: string; archived_to?: string; [key: string]: unknown };
const entriesIn = (lock: string): Map<string, Entry> => {
  const { entries } = (lock.trim() ? JSON.parse(lock) : {}) as { entries?: Entry[] };
  return new Map((entries ?? []).map((it) => [`${it.item?.source}\n${it.item?.path}`, it]));
};

/** A plain path inside the workspace. */
const PLAIN = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))(?!.*(?:^|\/)\.git(?:\/|$))[A-Za-z0-9_.][A-Za-z0-9 _.@+/-]*$/i;

/** Where an entry's copy is, as the save job works it out. Null when it has no files in the workspace. */
export function placeOf(entry: Entry | undefined): string | null {
  if (entry?.mode !== "copy" || !entry.path || entry.held === "removed" || entry.state === "deleted") return null;
  const at = entry.held === "quarantined" ? `_archive/quarantined/${entry.path}` : entry.state === "archived" ? entry.archived_to : entry.path;
  return at && PLAIN.test(at) ? at : null;
}

/**
 * What isn't on GitHub yet and isn't waiting there either, on top of GitHub's list. Null when there's nothing to send:
 * a change to something that still waits goes once that's settled.
 */
export function unsent(here: string, gitHub: string, waiting: readonly Sent[]): string | null {
  const covered = waiting.reduce((lock, it) => mergeLock(it.base, it.lock, lock).text, gitHub);
  if (!here.trim() || sameLock(here, covered)) return null;
  const next = mergeLock(covered, here, gitHub).text;
  return sameLock(next, gitHub) ? null : next;
}

/** The list here without a change the person turned down. */
export const without = (here: string, no: Sent): string => mergeLock(no.lock, no.base, here).text;

/** The copies that differ between two lists: where each is in the first, and in the second. */
export function moves(from: string, to: string): { from: string | null; to: string | null }[] {
  const [a, b] = [entriesIn(from), entriesIn(to)];
  return [...new Set([...a.keys(), ...b.keys()])].filter((key) => JSON.stringify(a.get(key)) !== JSON.stringify(b.get(key))).map((key) => ({ from: placeOf(a.get(key)), to: placeOf(b.get(key)) }));
}

const PIN = ["commit", "version", "hash", "copy_hash", "path", "mode"] as const;
/** Each new or updated copy: only its SKILL.md has text the source doesn't. */
export function newCopies(lock: string, gitHub: string): { source: string; place: string }[] {
  const old = entriesIn(gitHub);
  return [...entriesIn(lock)].flatMap(([key, it]) => {
    const [was, place] = [old.get(key), placeOf(it)];
    return place && (!was || !placeOf(was) || PIN.some((field) => was[field] !== it[field])) ? [{ source: it.item!.source!, place }] : [];
  });
}

export const pack = (lock: string, files: Record<string, string>): string => gzipSync(JSON.stringify({ lock, files }), { level: 9 }).toString("base64");
