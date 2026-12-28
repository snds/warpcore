/**
 * Joins two versions of `sources.lock`, the workspace's list of integrations. Two devices that each add one change the
 * same lines, so git's own line-by-line join would nearly always give up. Here each record is found by its id.
 *
 * The same thing changed two ways takes the stricter choice, as the workspace's skill order spec says: remove, then
 * quarantine, then keep. Between two others, GitHub's stands. Each one is named in `settled`, for the log.
 */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Fields = { [key: string]: Json };

export type MergedLock = { text: string; settled: string[] };

const isFields = (v: Json | undefined): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const same = (a: Json | undefined, b: Json | undefined): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((it, i) => same(it, b[i]));
  if (isFields(a) && isFields(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) => same(a[key], b[key]));
  }
  return false;
};

/** What a record goes by: its id, or for an adopted item its source and path. Null for a plain value. */
function idOf(v: Json): string | null {
  if (!isFields(v)) return null;
  if (typeof v.id === "string") return v.id;
  if (isFields(v.item) && typeof v.item.source === "string" && typeof v.item.path === "string") return `${v.item.source}\n${v.item.path}`;
  return null;
}
const byId = (list: Json[]): Map<string, Json> | null => {
  const map = new Map<string, Json>();
  for (const it of list) {
    const id = idOf(it);
    if (id === null || map.has(id)) return null;
    map.set(id, it);
  }
  return map;
};

/** How strict a record's choice is. One that isn't there was removed. */
function strictness(v: Json | undefined): number {
  if (v === undefined) return 4;
  if (!isFields(v)) return 0;
  return v.held === "removed" ? 3 : v.held === "quarantined" ? 2 : v.kept ? 1 : 0;
}

/** `undefined` is a value that isn't there. */
function join(base: Json | undefined, ours: Json | undefined, theirs: Json | undefined, at: string, settled: string[]): Json | undefined {
  if (same(ours, theirs) || same(base, ours)) return theirs;
  if (same(base, theirs)) return ours;
  const [mineIs, otherIs] = [strictness(ours), strictness(theirs)];
  if (mineIs !== otherIs) {
    settled.push(at);
    return mineIs > otherIs ? ours : theirs;
  }
  if (isFields(ours) && isFields(theirs)) {
    const was = isFields(base) ? base : {};
    const out: Fields = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
      const value = join(was[key], ours[key], theirs[key], `${at}/${key}`, settled);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  if (Array.isArray(ours) && Array.isArray(theirs)) {
    const [was, mine, other] = [byId(Array.isArray(base) ? base : []), byId(ours), byId(theirs)];
    if (was && mine && other) {
      // The engine keeps these lists sorted by id, so the order they're joined in only has to be the same everywhere.
      return [...new Set([...other.keys(), ...mine.keys()])].sort().flatMap((id) => join(was.get(id), mine.get(id), other.get(id), `${at}/${id}`, settled) ?? []);
    }
  }
  settled.push(at);
  return theirs;
}

/** The load order: GitHub's, without what was taken out here, and what was added here put where it was, before the workspace's own. */
function joinStack(base: Json[], ours: Json[], theirs: Json[], settled: string[]): Json[] {
  if (same(ours, theirs) || same(base, ours)) return theirs;
  if (same(base, theirs)) return ours;
  const ids = (stack: Json[]) => new Set(stack.flat() as string[]);
  const [was, mine, other] = [ids(base), ids(ours), ids(theirs)];
  const goneHere = [...was].filter((id) => !mine.has(id));
  const added = [...mine].filter((id) => !was.has(id) && !other.has(id));
  // Both only added or removed: the order they share is still the old one.
  const order = (stack: Json[], but: Set<string>) => JSON.stringify(stack.map((it) => (it as string[]).filter((id) => but.has(id))).filter((it) => it.length));
  const stayed = new Set([...was].filter((id) => mine.has(id) && other.has(id)));
  if (order(base, stayed) !== order(ours, stayed) && order(base, stayed) !== order(theirs, stayed) && order(ours, stayed) !== order(theirs, stayed)) settled.push("/stack");
  const from = order(base, stayed) === order(theirs, stayed) && order(base, stayed) !== order(ours, stayed) ? ours : theirs;
  const missing = from === ours ? [...other].filter((id) => !was.has(id) && !mine.has(id)) : added;
  const gone = new Set(from === ours ? [...was].filter((id) => !other.has(id)) : goneHere);
  const kept = from.map((it) => (it as string[]).filter((id) => !gone.has(id))).filter((it) => it.length);
  const end = kept.findIndex((it) => it.includes("workspace"));
  kept.splice(end < 0 ? kept.length : end, 0, ...missing.map((id) => [id]));
  return kept;
}

const isStack = (v: Json | undefined): v is string[][] => Array.isArray(v) && v.every((it) => Array.isArray(it) && it.every((id) => typeof id === "string"));

/** The joined file. `theirs` is GitHub's. An empty text is a file that wasn't there. */
export function mergeLock(base: string, ours: string, theirs: string): MergedLock {
  const settled: string[] = [];
  const read = (text: string): Fields => {
    if (!text.trim()) return {};
    const value = JSON.parse(text) as Json;
    if (!isFields(value)) throw new Error("sources.lock isn't a list of integrations");
    return value;
  };
  const [was, mine, other] = [read(base), read(ours), read(theirs)];
  const { version: v1, stack: s1, ...mineRest } = mine;
  const { version: v2, stack: s2, ...otherRest } = other;
  const { version: _, stack: s0, ...wasRest } = was;
  const rest = join(wasRest, mineRest, otherRest, "", settled) as Fields;
  const stack = isStack(s1) && isStack(s2) ? joinStack(isStack(s0) ? s0 : [["workspace"]], s1, s2, settled) : (s2 ?? s1);
  const version = Math.max(Number(v1 ?? 0), Number(v2 ?? 0));
  const text = `${JSON.stringify({ version, ...(rest.sources ? { sources: rest.sources } : {}), ...(stack ? { stack } : {}), ...rest }, null, 2)}\n`;
  return { text, settled };
}

/** Whether two lists say the same, however they're written. No file and an empty list are the same. */
export function sameLock(a: string, b: string): boolean {
  const read = (text: string): Json => {
    const { version: _, ...it } = (text.trim() ? JSON.parse(text) : {}) as Fields;
    const sorted = (v: Json | undefined) => (Array.isArray(v) ? [...v].sort((x, y) => ((idOf(x) ?? "") < (idOf(y) ?? "") ? -1 : 1)) : []);
    return { ...it, stack: it.stack ?? [["workspace"]], ...Object.fromEntries(["sources", "entries", "integrations"].map((key) => [key, sorted(it[key])])) };
  };
  return same(read(a), read(b));
}
