import type { AliasInfo, Message, Project, Session } from "@warpcore/contracts";
import { keepsOffline } from "../offline/setting";

/**
 * What a device keeps to read with no connection: the conversation list, the projects, the aliases, and the
 * newest messages of the conversations opened most recently, or all of every one with Keep offline on
 * (../offline/setting.ts). Notes are kept here too, by ../notes/offline-notes.ts.
 * A copy, never the truth: anything from the server replaces it. Nothing is written from here, so nothing kept can disagree with the server later.
 */
const DB_NAME = "warpcore-offline";
const STORE = "kept";
/** Conversations whose messages are kept. Opening another lets the longest-unopened one go. */
export const KEPT_CONVERSATIONS = 20;

/** `whole`: its messages go back to its first, not only to the newest page. */
type Conversation = { session: Session; messages: Message[]; keptAt: number; whole?: boolean };
/** Newest opened first. `marks` says which version of each is here, for the ones kept whole. */
export type Index = { ids: string[]; marks?: Record<string, string> };

/** What changes when a chat does, as the list of chats tells it. */
export const markOf = (s: Session) => [s.updatedAt, s.lastSeq, s.title, s.projectId].join("|");

/** The few calls made here. IndexedDB when there is one; memory otherwise, as in tests or a locked-down browser. */
type Backend = { get<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void>; remove(key: string): Promise<void>; clear(): Promise<void> };

function memory(): Backend {
  const held = new Map<string, unknown>();
  return {
    get: async <T,>(key: string) => structuredClone(held.get(key)) as T | undefined,
    set: async (key, value) => void held.set(key, structuredClone(value)),
    remove: async (key) => void held.delete(key),
    clear: async () => held.clear(),
  };
}

function indexed(): Backend {
  let opening: Promise<IDBDatabase> | null = null;
  const db = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }));
  const run = async <T,>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest | void): Promise<T | undefined> => {
    const tx = (await db()).transaction(STORE, mode);
    const request = work(tx.objectStore(STORE));
    return new Promise<T | undefined>((resolve, reject) => {
      tx.oncomplete = () => resolve(request ? (request.result as T) : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: <T,>(key: string) => run<T>("readonly", (s) => s.get(key)),
    set: async (key, value) => void (await run("readwrite", (s) => s.put(value, key))),
    remove: async (key) => void (await run("readwrite", (s) => s.delete(key))),
    clear: async () => void (await run("readwrite", (s) => s.clear())),
  };
}

export let backend: Backend = typeof indexedDB === "undefined" ? memory() : indexed();

/** A private window or full storage can refuse. Reading offline is a nicety; it never breaks the app. */
export const quietly = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await work();
  } catch {
    return undefined;
  }
};

/** One change at a time: each reads the order and writes it back, and two at once would lose one's. */
let last: Promise<unknown> = Promise.resolve();
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(work, work);
  last = mine.catch(() => {});
  return mine;
}

const without = (marks: Index["marks"], ids: string[]) => Object.fromEntries(Object.entries(marks ?? {}).filter(([id]) => !ids.includes(id)));

async function letGoPast(prefix: string, order: string, limit: number, index: Index) {
  const over = index.ids.slice(limit);
  await Promise.all(over.map((x) => backend.remove(prefix + x)));
  await backend.set(order, { ids: index.ids.slice(0, limit), marks: without(index.marks, over) } satisfies Index);
}

/**
 * Keeps something under its id, lets the longest-unopened past the limit go, and remembers the order. With Keep
 * offline on there's no limit. `opened: false` is one fetched ahead of being read: it goes last in the order.
 */
export async function keepNewest(prefix: string, order: string, limit: number, id: string, value: unknown, how: { opened?: boolean; mark?: string } = {}) {
  await backend.set(prefix + id, value);
  const index = (await backend.get<Index>(order)) ?? { ids: [] };
  const known = index.ids.includes(id);
  const ids = how.opened === false ? (known ? index.ids : [...index.ids, id]) : [id, ...index.ids.filter((x) => x !== id)];
  const marks = { ...without(index.marks, [id]), ...(how.mark !== undefined && { [id]: how.mark }) };
  await letGoPast(prefix, order, keepsOffline() ? Infinity : limit, { ids, marks });
}

/** Back to the usual few, once Keep offline is off. */
export const trim = (prefix: string, order: string, limit: number) => inTurn(async () => letGoPast(prefix, order, limit, (await backend.get<Index>(order)) ?? { ids: [] }));

export async function forget(prefix: string, order: string, id: string) {
  await backend.remove(prefix + id);
  const index = (await backend.get<Index>(order)) ?? { ids: [] };
  await backend.set(order, { ids: index.ids.filter((x) => x !== id), marks: without(index.marks, [id]) } satisfies Index);
}

/** The kept messages from before this page, when nothing is missing between the two. */
export function joined(kept: Message[], page: Message[]): Message[] | null {
  const first = page[0];
  if (!first || !kept.some((m) => m.id === first.id)) return null;
  return kept.filter((m) => m.seq < first.seq);
}

/** Goes up when everything is forgotten, so a chat still on its way then isn't kept after all. */
let wiped = 0;
export const wipes = () => wiped;

export const offline = {
  keepSessions: (sessions: Session[]) => quietly(() => backend.set("sessions", sessions)),
  sessions: () => quietly(() => backend.get<Session[]>("sessions")),
  keepAliases: (aliases: AliasInfo[]) => quietly(() => backend.set("aliases", aliases)),
  aliases: () => quietly(() => backend.get<AliasInfo[]>("aliases")),

  /** Projects as the server lists them, with the inactive ones or without. */
  keepProjects: (inactive: boolean, projects: Project[]) => quietly(() => backend.set(`projects:${inactive}`, projects)),
  projects: (inactive: boolean) => quietly(() => backend.get<Project[]>(`projects:${inactive}`)),

  /** A chat just opened: its newest messages, joined to the earlier ones already here when everything is kept. */
  keepConversation: (session: Session, messages: Message[]) =>
    quietly(() =>
      inTurn(async () => {
        const before = keepsOffline() ? await backend.get<Conversation>(`conversation:${session.id}`) : undefined;
        const older = before ? joined(before.messages, messages) : null;
        const whole = (messages[0]?.seq ?? 1) <= 1 || (older !== null && before?.whole === true);
        const value = { session, messages: [...(older ?? []), ...messages], keptAt: Date.now(), whole } satisfies Conversation;
        await keepNewest("conversation:", "index", KEPT_CONVERSATIONS, session.id, value, whole ? { mark: markOf(session) } : {});
      }),
    ),
  conversation: (id: string) => quietly(() => backend.get<Conversation>(`conversation:${id}`)),
  /** Deleted here or elsewhere: it shouldn't be readable on this device any more. */
  forgetConversation: (id: string) => quietly(() => inTurn(() => forget("conversation:", "index", id))),
  /** Signed out: someone else may sign in on this device next. */
  forgetAll: () => {
    wiped += 1;
    return quietly(() => inTurn(() => backend.clear()));
  },
};

/** For tests: a fresh, empty store in memory. */
export function resetOfflineStore() {
  backend = memory();
}
