import { searchWords, type TaskView } from "@warpcore/contracts";

/** Where Search looks: everything, or one kind. The Docs chip holds canvases and notes. */
export const SCOPES = ["all", "tasks", "docs", "chats"] as const;
export type Scope = (typeof SCOPES)[number];
export const scopeOf = (value: string | null): Scope => SCOPES.find((scope) => scope === value) ?? "all";

/** A section shows this many results at most. The server sends no more chats than this for one search. */
export const SECTION_LIMIT = 30;
/** The server lists the newest 200 tasks, so that is all a search of them covers. */
export const TASK_CAP = 200;

/** What to ask for, or null when there is nothing to search: no words, or punctuation alone. */
export const queryOf = (text: string): string | null => (searchWords(text).length > 0 ? text.trim() : null);

const wordsIn = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Whether a text holds every word of a search, each as the start of one of its words. The server
 * searches chats and docs this way, so tasks, which are searched on this device, match the same.
 */
export function holdsWords(text: string, words: readonly string[]): boolean {
  if (words.length === 0) return false;
  const have = wordsIn(text);
  return words.every((word) => have.some((one) => one.startsWith(word)));
}

/** The tasks whose title or instructions hold the words, in the order given (newest first). */
export const tasksMatching = (tasks: readonly TaskView[], query: string): TaskView[] => {
  const words = searchWords(query);
  return tasks.filter((task) => holdsWords(`${task.title} ${task.instructions}`, words));
};

/** What a word or two in the search says it is looking for: a kind of thing, or a time. */
export type Intent = { id: string; label: string; words: string[] } & ({ kind: "kind"; kinds: HitKind[] } | { kind: "time"; from: number; to: number });

/** The kinds of thing a result is. */
export type HitKind = "chat" | "task" | "canvas" | "note";

const KIND_WORDS: Record<string, { label: string; kinds: HitKind[] }> = {
  chat: { label: "Chats", kinds: ["chat"] },
  chats: { label: "Chats", kinds: ["chat"] },
  conversation: { label: "Chats", kinds: ["chat"] },
  conversations: { label: "Chats", kinds: ["chat"] },
  task: { label: "Tasks", kinds: ["task"] },
  tasks: { label: "Tasks", kinds: ["task"] },
  note: { label: "Notes", kinds: ["note"] },
  notes: { label: "Notes", kinds: ["note"] },
  canvas: { label: "Canvases", kinds: ["canvas"] },
  canvases: { label: "Canvases", kinds: ["canvas"] },
  doc: { label: "Notes and canvases", kinds: ["canvas", "note"] },
  docs: { label: "Notes and canvases", kinds: ["canvas", "note"] },
};

const DAY = 86_400_000;
const startOfDay = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
/** Weeks start on Sunday (the shared rule, 2026-11-23). */
const startOfWeek = (now: Date) => startOfDay(now) - now.getDay() * DAY;

/** The times a search can name, longest first so "last week" wins over "week". */
const TIMES: { words: string[]; label: string; range: (now: Date) => [number, number] }[] = [
  { words: ["last", "week"], label: "Last week", range: (now) => [startOfWeek(now) - 7 * DAY, startOfWeek(now)] },
  { words: ["this", "week"], label: "This week", range: (now) => [startOfWeek(now), Infinity] },
  { words: ["last", "month"], label: "Last month", range: (now) => [new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), new Date(now.getFullYear(), now.getMonth(), 1).getTime()] },
  { words: ["this", "month"], label: "This month", range: (now) => [new Date(now.getFullYear(), now.getMonth(), 1).getTime(), Infinity] },
  { words: ["yesterday"], label: "Yesterday", range: (now) => [startOfDay(now) - DAY, startOfDay(now)] },
  { words: ["today"], label: "Today", range: (now) => [startOfDay(now), Infinity] },
];

/**
 * What the words say beyond themselves (decision 10, "Looking for"): a kind of thing ("notes",
 * "chats") or a time ("last week", "yesterday"). Done here, by rule, with no model. The words that
 * name an intent leave the search unless the person drops its chip (`dropped`, by id); the rest are
 * what is searched. At most one kind and one time.
 */
export function understand(text: string, dropped: ReadonlySet<string> = new Set(), now = new Date()): { query: string; intents: Intent[] } {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lower = words.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""));
  const used = new Set<number>();
  const intents: Intent[] = [];
  for (const time of TIMES) {
    if (intents.some((i) => i.kind === "time")) break;
    for (let at = 0; at + time.words.length <= lower.length; at++) {
      if (time.words.every((w, k) => lower[at + k] === w && !used.has(at + k))) {
        const [from, to] = time.range(now);
        const id = `time:${time.label}`;
        intents.push({ id, label: time.label, kind: "time", from, to, words: time.words });
        if (!dropped.has(id)) time.words.forEach((_, k) => used.add(at + k));
        break;
      }
    }
  }
  const at = lower.findIndex((w, i) => !used.has(i) && KIND_WORDS[w]);
  if (at !== -1) {
    const named = KIND_WORDS[lower[at]!]!;
    const id = `kind:${named.label}`;
    intents.push({ id, label: named.label, kind: "kind", kinds: named.kinds, words: [lower[at]!] });
    if (!dropped.has(id)) used.add(at);
  }
  // Kind first, then time, as the chips read: "Notes · Last week".
  intents.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "kind" ? -1 : 1));
  return { query: words.filter((_, i) => !used.has(i)).join(" "), intents: intents.filter((i) => !dropped.has(i.id)) };
}
