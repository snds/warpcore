import type { AliasInfo, Message, Session } from "@warpcore/contracts";

/**
 * What a device keeps to read with no connection: the conversation list, the aliases, and the newest
 * messages of the conversations opened most recently. Notes are kept here too, by ../notes/offline-notes.ts.
 * A copy, never the truth: anything from the server replaces it. Nothing is written from here, so nothing kept can disagree with the server later.
 */
const DB_NAME = "warpcore-offline";
const STORE = "kept";
/** Conversations whose messages are kept. Opening another lets the longest-unopened one go. */
export const KEPT_CONVERSATIONS = 20;

type Conversation = { session: Session; messages: Message[]; keptAt: number };
export type Index = { ids: string[] };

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

/** Keeps something under its id, lets the longest-unopened past the limit go, and remembers the order. */
export async function keepNewest(prefix: string, order: string, limit: number, id: string, value: unknown) {
  await backend.set(prefix + id, value);
  const index = (await backend.get<Index>(order)) ?? { ids: [] };
  const ids = [id, ...index.ids.filter((x) => x !== id)];
  await Promise.all(ids.slice(limit).map((x) => backend.remove(prefix + x)));
  await backend.set(order, { ids: ids.slice(0, limit) } satisfies Index);
}

export async function forget(prefix: string, order: string, id: string) {
  await backend.remove(prefix + id);
  const index = (await backend.get<Index>(order)) ?? { ids: [] };
  await backend.set(order, { ids: index.ids.filter((x) => x !== id) } satisfies Index);
}

export const offline = {
  keepSessions: (sessions: Session[]) => quietly(() => backend.set("sessions", sessions)),
  sessions: () => quietly(() => backend.get<Session[]>("sessions")),
  keepAliases: (aliases: AliasInfo[]) => quietly(() => backend.set("aliases", aliases)),
  aliases: () => quietly(() => backend.get<AliasInfo[]>("aliases")),

  keepConversation: (session: Session, messages: Message[]) =>
    quietly(() => keepNewest("conversation:", "index", KEPT_CONVERSATIONS, session.id, { session, messages, keptAt: Date.now() } satisfies Conversation)),
  conversation: (id: string) => quietly(() => backend.get<Conversation>(`conversation:${id}`)),
  /** Deleted here or elsewhere: it shouldn't be readable on this device any more. */
  forgetConversation: (id: string) => quietly(() => forget("conversation:", "index", id)),
  /** Signed out: someone else may sign in on this device next. */
  forgetAll: () => quietly(() => backend.clear()),
};

/** For tests: a fresh, empty store in memory. */
export function resetOfflineStore() {
  backend = memory();
}
