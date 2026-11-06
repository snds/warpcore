import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import * as Y from "yjs";
import { Doc } from "@warpcore/contracts";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { createSessionStore } from "../sessions/store";
import { createDocStore } from "./store";
import { createSync, identifyUpgrade, SYNC_PATH, type Sync } from "./sync";

const client = new PGlite();
const db = drizzle(client) as unknown as Db;
const sessions = createSessionStore(db);
const docs = createDocStore(db);
// The token is simply the viewer's sub, and a token saying "forged" doesn't verify.
const verify = async (token: string) => {
  if (token === "forged") throw new Error("bad signature");
  return { email: `${token}@example.com`, sub: token };
};
const app = createApp({ verify }, sessions, null, null, docs);

const ALICE = "alice";
const BOB = "bob";
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";

const call = (viewer: string, path: string, init: { method?: string; body?: unknown } = {}) =>
  app.request(`/api${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", [ACCESS_HEADER]: viewer },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

const newDoc = async (owner = ALICE, title = "Plan") => {
  const session = await sessions.create(owner, { partition: "personal" });
  return { session, doc: (await docs.create(owner, session.id, title))! };
};

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../drizzle") });
}, 60_000);

beforeEach(async () => {
  await db.execute(sql`truncate sessions cascade`);
});

afterAll(() => client.close());

describe("a canvas's details", () => {
  it("creates and lists a conversation's canvases, oldest first", async () => {
    const { session } = await newDoc(ALICE, "First");
    const res = await call(ALICE, `/sessions/${session.id}/docs`, { body: { title: "Second" } });
    expect(res.status).toBe(201);
    Doc.parse(((await res.json()) as { doc: unknown }).doc);
    const list = (await (await call(ALICE, `/sessions/${session.id}/docs`)).json()) as { docs: Doc[] };
    expect(list.docs.map((d) => d.title)).toEqual(["First", "Second"]);
  });

  it("makes a note when asked, and a canvas otherwise, and refuses anything else", async () => {
    const { session } = await newDoc();
    const made = await call(ALICE, `/sessions/${session.id}/docs`, { body: { title: "Reminder", kind: "note" } });
    expect(((await made.json()) as { doc: Doc }).doc.kind).toBe("note");
    const list = (await docs.list(ALICE, session.id))!;
    expect(list.map((d) => d.kind)).toEqual(["canvas", "note"]);
    expect((await call(ALICE, `/sessions/${session.id}/docs`, { body: { title: "x", kind: "poster" } })).status).toBe(400);
  });

  it("never sends a canvas's content with its details", async () => {
    const { session, doc } = await newDoc();
    await docs.saveState(doc.id, new Uint8Array([1, 2, 3]));
    const list = (await (await call(ALICE, `/sessions/${session.id}/docs`)).json()) as { docs: object[] };
    expect(list.docs[0]).not.toHaveProperty("state");
  });

  it("renames, and refuses an empty title", async () => {
    const { doc } = await newDoc();
    expect((await call(ALICE, `/docs/${doc.id}`, { method: "PATCH", body: { title: "Renamed" } })).status).toBe(200);
    expect((await call(ALICE, `/docs/${doc.id}`, { method: "PATCH", body: { title: "" } })).status).toBe(400);
    expect((await call(ALICE, `/docs/${doc.id}`, { method: "PATCH", body: { title: "x".repeat(201) } })).status).toBe(400);
  });

  it("can't exist without its conversation: one going takes its canvases with it", async () => {
    const { session, doc } = await newDoc();
    await sessions.remove(ALICE, session.id);
    expect(await docs.owns(ALICE, doc.id)).toBe(false);
    expect(await docs.loadState(doc.id)).toBeNull();
  });

  it("deletes one on its own", async () => {
    const { session, doc } = await newDoc();
    expect((await call(ALICE, `/docs/${doc.id}`, { method: "DELETE" })).status).toBe(204);
    expect(await docs.list(ALICE, session.id)).toEqual([]);
  });

  it("answers another viewer's exactly like one that doesn't exist", async () => {
    const { session, doc } = await newDoc();
    for (const [path, init] of [
      [`/sessions/${session.id}/docs`, {}],
      [`/sessions/${session.id}/docs`, { body: { title: "Mine now" } }],
      [`/docs/${doc.id}`, { method: "PATCH", body: { title: "Mine now" } }],
      [`/docs/${doc.id}`, { method: "DELETE" }],
    ] as const) {
      const theirs = await call(BOB, path, init);
      const missing = await call(BOB, path.replace(path.includes("sessions") ? session.id : doc.id, NO_SUCH_ID), init);
      expect(theirs.status).toBe(404);
      expect(await theirs.text()).toBe(await missing.text());
    }
    expect((await docs.list(ALICE, session.id))!.map((d) => d.title)).toEqual(["Plan"]);
  });

  it("needs a verified viewer", async () => {
    const res = await app.request(`/api/docs/${NO_SUCH_ID}`, { method: "DELETE" });
    expect(res.status).toBe(401);
  });
});

describe("who may connect", () => {
  const auth = { verify };
  const headers = (more: Record<string, string>) => ({ headers: { host: "warpcore.test", ...more } });

  it("takes a verified viewer, from this site or from no browser at all", async () => {
    expect(await identifyUpgrade(headers({ [ACCESS_HEADER]: ALICE, origin: "https://warpcore.test" }), auth)).toMatchObject({ sub: ALICE });
    expect(await identifyUpgrade(headers({ [ACCESS_HEADER]: ALICE }), auth)).toMatchObject({ sub: ALICE });
  });

  it("refuses another site's page, even with a valid sign-in, which a browser would send along", async () => {
    expect(await identifyUpgrade(headers({ [ACCESS_HEADER]: ALICE, origin: "https://evil.test" }), auth)).toBeNull();
    expect(await identifyUpgrade(headers({ [ACCESS_HEADER]: ALICE, origin: "not a url" }), auth)).toBeNull();
  });

  it("refuses no token and a forged one", async () => {
    expect(await identifyUpgrade(headers({}), auth)).toBeNull();
    expect(await identifyUpgrade(headers({ [ACCESS_HEADER]: "forged" }), auth)).toBeNull();
  });
});

describe("live editing, over a real socket", () => {
  let server: Server;
  let sync: Sync;
  let url: string;
  const open: HocuspocusProvider[] = [];

  beforeEach(async () => {
    sync = createSync(docs, { verify }, { debounce: 10, maxDebounce: 50 });
    server = createServer();
    sync.attach(server);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}${SYNC_PATH}`;
  });

  afterEach(async () => {
    for (const provider of open.splice(0)) provider.destroy();
    sync.shutDown();
    await new Promise((done) => server.close(done));
  });

  /** A browser's connection, sending the header Access adds on the way in. */
  function connect(viewer: string, name: string) {
    class Signed extends WebSocket {
      constructor(address: string | URL, protocols?: string | string[]) {
        super(address, protocols, { headers: { [ACCESS_HEADER]: viewer } });
      }
    }
    const document = new Y.Doc();
    const events = { synced: false, refused: false };
    const websocketProvider = new HocuspocusProviderWebsocket({ url, WebSocketPolyfill: Signed as never, maxAttempts: 1 });
    const provider = new HocuspocusProvider({
      name,
      document,
      websocketProvider,
      token: "the header is what counts",
      onSynced: () => {
        events.synced = true;
      },
      onAuthenticationFailed: () => {
        events.refused = true;
      },
    });
    provider.attach();
    open.push(provider);
    return { document, provider, events, text: () => document.getText("t").toString() };
  }

  it("carries one person's edit to another device, as it happens", async () => {
    const { doc } = await newDoc();
    const a = connect(ALICE, doc.id);
    const b = connect(ALICE, doc.id);
    await vi.waitFor(() => expect(a.events.synced && b.events.synced).toBe(true));
    a.document.getText("t").insert(0, "hello");
    await vi.waitFor(() => expect(b.text()).toBe("hello"));
  });

  it("merges edits made at the same time without losing either", async () => {
    const { doc } = await newDoc();
    const a = connect(ALICE, doc.id);
    const b = connect(ALICE, doc.id);
    await vi.waitFor(() => expect(a.events.synced && b.events.synced).toBe(true));
    a.document.getText("t").insert(0, "from a ");
    b.document.getText("t").insert(0, "from b ");
    await vi.waitFor(() => {
      expect(a.text()).toBe(b.text());
      expect(a.text()).toContain("from a");
      expect(a.text()).toContain("from b");
    });
  });

  it("saves to Postgres, and a later connection gets it back", async () => {
    const { doc } = await newDoc();
    const a = connect(ALICE, doc.id);
    await vi.waitFor(() => expect(a.events.synced).toBe(true));
    a.document.getText("t").insert(0, "kept");
    await vi.waitFor(async () => {
      const state = await docs.loadState(doc.id);
      expect(state).not.toBeNull();
      const restored = new Y.Doc();
      Y.applyUpdate(restored, state!);
      expect(restored.getText("t").toString()).toBe("kept");
    });
    a.provider.destroy();

    // A new server, as after a restart.
    const again = createSync(docs, { verify }, { debounce: 10, maxDebounce: 50 });
    const second = createServer();
    again.attach(second);
    await new Promise<void>((done) => second.listen(0, "127.0.0.1", done));
    url = `ws://127.0.0.1:${(second.address() as AddressInfo).port}${SYNC_PATH}`;
    const b = connect(ALICE, doc.id);
    await vi.waitFor(() => expect(b.text()).toBe("kept"));
    b.provider.destroy();
    again.shutDown();
    await new Promise((done) => second.close(done));
  });

  it("won't open another viewer's canvas, or one that doesn't exist", async () => {
    const { doc } = await newDoc(ALICE);
    await docs.saveState(doc.id, Y.encodeStateAsUpdate(new Y.Doc()));
    const bob = connect(BOB, doc.id);
    const nothing = connect(ALICE, NO_SUCH_ID);
    const junk = connect(ALICE, "../../etc/passwd");
    await vi.waitFor(() => expect(bob.events.refused && nothing.events.refused && junk.events.refused).toBe(true));
    expect(bob.events.synced).toBe(false);
  });

  it("refuses to upgrade without a sign-in", async () => {
    const socket = new WebSocket(url);
    const status = await new Promise<number | undefined>((done) => {
      socket.on("unexpected-response", (_req, res) => done(res.statusCode));
      socket.on("open", () => done(101));
      socket.on("error", () => {});
    });
    expect(status).toBe(401);
  });

  it("keeps a deleted canvas deleted, whatever was still being saved", async () => {
    const { doc } = await newDoc();
    const a = connect(ALICE, doc.id);
    await vi.waitFor(() => expect(a.events.synced).toBe(true));
    a.document.getText("t").insert(0, "going");
    await docs.remove(ALICE, doc.id);
    sync.close(doc.id);
    await new Promise((done) => setTimeout(done, 100));
    expect(await docs.loadState(doc.id)).toBeNull();
    expect(await docs.owns(ALICE, doc.id)).toBe(false);
  });
});
