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
import { Doc, DocChangesResponse, DocResponse, LibraryItem, LibraryPage, MadeResponse } from "@warpcore/contracts";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import type { Db } from "../db/client";
import { messages } from "../db/schema";
import { createProjectStore } from "../projects/store";
import { createSessionStore } from "../sessions/store";
import { createDocStore, KEPT_VERSIONS, SITTING_MS } from "./store";
import { FRAGMENT, textOfState } from "./text";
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

  it("makes one on its own, then takes a kind and a chat, whose project it follows", async () => {
    const made = Doc.parse(((await (await call(ALICE, "/docs", { body: { title: "Untitled canvas" } })).json()) as { doc: unknown }).doc);
    expect(made).toMatchObject({ sessionId: null, kind: "canvas" });
    const chat = await sessions.create(ALICE, { partition: "personal", projectTag: "Harbour" });
    const patch = async (viewer: string, body: object) => call(viewer, `/docs/${made.id}`, { method: "PATCH", body });
    const moved = ((await (await patch(ALICE, { kind: "note", sessionId: chat.id })).json()) as { doc: Doc }).doc;
    expect(moved).toMatchObject({ title: "Untitled canvas", kind: "note", sessionId: chat.id, projectId: chat.projectId });
    // Out of the chat again, it stays in the project.
    expect(((await (await patch(ALICE, { sessionId: null })).json()) as { doc: Doc }).doc).toMatchObject({ sessionId: null, projectId: chat.projectId });
    expect((await patch(ALICE, {})).status).toBe(400);
    // Neither someone else's doc nor someone else's chat.
    expect((await patch(BOB, { kind: "canvas" })).status).toBe(404);
    const bobs = await sessions.create(BOB, { partition: "personal" });
    expect((await patch(ALICE, { sessionId: bobs.id })).status).toBe(404);
    expect((await call(ALICE, "/docs", { body: { title: "x", sessionId: bobs.id } })).status).toBe(404);
  });

  it("keeps a work doc with work chats", async () => {
    const work = await sessions.create(ALICE, { partition: "work" });
    const other = await sessions.create(ALICE, { partition: "work" });
    const home = await sessions.create(ALICE, { partition: "personal" });
    const doc = (await docs.create(ALICE, work.id, "Plan"))!;
    const move = (sessionId: string | null) => call(ALICE, `/docs/${doc.id}`, { method: "PATCH", body: { sessionId } });
    expect((await move(home.id)).status).toBe(409);
    expect((await move(null)).status).toBe(409);
    expect((await docs.get(ALICE, doc.id))!.sessionId).toBe(work.id);
    expect((await move(other.id)).status).toBe(200);
  });

  it("discards a doc only while it's empty", async () => {
    const { doc } = await newDoc();
    const discard = (viewer: string, id: string) => call(viewer, `/docs/${id}?if=empty`, { method: "DELETE" });
    await docs.saveState(doc.id, state("Private words"));
    expect((await discard(ALICE, doc.id)).status).toBe(204);
    expect(await docs.get(ALICE, doc.id)).not.toBeNull();
    const empty = await docs.createLoose(ALICE, "Untitled canvas");
    await discard(BOB, empty.id);
    expect(await docs.get(ALICE, empty.id)).not.toBeNull();
    await discard(ALICE, empty.id);
    expect(await docs.get(ALICE, empty.id)).toBeNull();
  });

  it("never sends a canvas's content with its details", async () => {
    const { session, doc } = await newDoc();
    await docs.saveState(doc.id, state("Private words"));
    const list = (await (await call(ALICE, `/sessions/${session.id}/docs`)).json()) as { docs: object[] };
    expect(list.docs[0]).not.toHaveProperty("state");
  });

  it("renames, and refuses an empty title", async () => {
    const { doc } = await newDoc();
    expect((await call(ALICE, `/docs/${doc.id}`, { method: "PATCH", body: { title: "Renamed" } })).status).toBe(200);
    expect((await call(ALICE, `/docs/${doc.id}`, { method: "PATCH", body: { title: "" } })).status).toBe(400);
    expect((await call(ALICE, `/docs/${doc.id}`, { method: "PATCH", body: { title: "x".repeat(201) } })).status).toBe(400);
  });

  it("outlives its conversation, in its project (D17): the doc stays, still its owner's, with no chat", async () => {
    const { session, doc } = await newDoc();
    await sessions.remove(ALICE, session.id);
    expect(await docs.owns(ALICE, doc.id)).toBe(true);
    expect(await docs.owns(BOB, doc.id)).toBe(false);
    const kept = await docs.get(ALICE, doc.id);
    expect(kept).toMatchObject({ id: doc.id, sessionId: null, sessionTitle: null });
    expect(kept!.projectId).not.toBeNull();
  });

  it("deletes one on its own", async () => {
    const { session, doc } = await newDoc();
    expect((await call(ALICE, `/docs/${doc.id}`, { method: "DELETE" })).status).toBe(204);
    expect(await docs.list(ALICE, session.id)).toEqual([]);
  });

  it("reads one doc by its id, with where it lives, in the Library's own shape (Warpcore 13)", async () => {
    const { session, doc } = await newDoc(ALICE, "Rollback");
    await sessions.update(ALICE, session.id, { title: "OPAQUE login" });
    const res = await call(ALICE, `/docs/${doc.id}`);
    expect(res.status).toBe(200);
    const body = DocResponse.parse(await res.json());
    expect(body.doc).toEqual({ ...doc, sessionTitle: "OPAQUE login", snippet: null });
    expect(body.doc).not.toHaveProperty("state");
    expect((await call(ALICE, "/docs/not-an-id")).status).toBe(404);
  });

  it("answers another viewer's exactly like one that doesn't exist", async () => {
    const { session, doc } = await newDoc();
    for (const [path, init] of [
      [`/docs/${doc.id}`, {}],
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
    expect((await app.request(`/api/docs/${NO_SUCH_ID}`)).status).toBe(401);
  });
});

/** A document as BlockNote stores it: paragraphs of text, and a diagram holding its text in an attribute. */
function state(...paragraphs: string[]) {
  const document = new Y.Doc();
  const fragment = document.getXmlFragment(FRAGMENT);
  for (const words of paragraphs) {
    const block = new Y.XmlElement("paragraph");
    const text = new Y.XmlText();
    block.insert(0, [text]);
    fragment.push([block]);
    text.insert(0, words);
    text.format(0, Math.min(3, words.length), { bold: {} });
  }
  const diagram = new Y.XmlElement("mermaid");
  fragment.push([diagram]);
  diagram.setAttribute("source", "flowchart TD\n  A[Harbour] --> B");
  diagram.setAttribute("textColor", "default");
  return Y.encodeStateAsUpdate(document);
}

describe("what a document says", () => {
  it("leaves out comments, which are kept beside the text, and isn't thrown by the mark on commented words", () => {
    const document = new Y.Doc();
    Y.applyUpdate(document, state("Commented words"));
    document.getMap("threads").set("t1", "A private aside");
    const text = textOfState(Y.encodeStateAsUpdate(document));
    expect(text).toContain("Commented words");
    expect(text).not.toContain("A private aside");
  });

  it("is its text, without formatting tags, with a diagram's words and without its settings", () => {
    const text = textOfState(state("Bold start", "Second line"));
    expect(text).toContain("Bold start");
    expect(text).toContain("Second line");
    expect(text).toContain("Harbour");
    expect(text).not.toContain("<");
    expect(text).not.toContain("default");
  });

  it("is nothing for an empty document", () => {
    expect(textOfState(Y.encodeStateAsUpdate(new Y.Doc()))).toBe("");
  });
});

describe("what changed (SCR-doc, See what changed)", () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 9, 9, minutes));
  // What it says, as the sync server passes it: the words, without the helper's diagram.
  const save = (id: string, paragraphs: string[], when: Date) => docs.saveState(id, state(...paragraphs), paragraphs.join("\n"), when);
  const changes = async (viewer: string, id: string) => {
    const res = await call(viewer, `/docs/${id}/changes`);
    return { status: res.status, list: res.status === 200 ? DocChangesResponse.parse(await res.json()).changes : [] };
  };

  it("folds saves close together into one sitting, and starts another after a pause", async () => {
    const { doc } = await newDoc();
    await save(doc.id, ["One"], at(0));
    await save(doc.id, ["One", "Two"], at(2));
    await save(doc.id, ["One", "Two", "Three"], at(2 + SITTING_MS / 60_000 + 1));
    const { list } = await changes(ALICE, doc.id);
    expect(list.map((c) => c.text)).toEqual(["One\nTwo\nThree", "One\nTwo"]);
    expect(list[1]!.savedAt).toBe(at(2).toISOString());
  });

  it("records nothing when a save says the same as before", async () => {
    const { doc } = await newDoc();
    await save(doc.id, ["Same"], at(0));
    await save(doc.id, ["Same"], at(30));
    expect((await changes(ALICE, doc.id)).list).toHaveLength(1);
  });

  it("keeps a doc's text from before the record began as its first sitting", async () => {
    const { doc } = await newDoc();
    await save(doc.id, ["Old words"], at(0));
    await db.execute(sql`delete from doc_versions`);
    await save(doc.id, ["New words"], at(1));
    expect((await changes(ALICE, doc.id)).list.map((c) => c.text)).toEqual(["New words", "Old words"]);
  });

  it(`keeps the newest ${KEPT_VERSIONS} sittings`, async () => {
    const { doc } = await newDoc();
    for (let i = 0; i < KEPT_VERSIONS + 2; i += 1) await save(doc.id, [`Draft ${i}`], new Date(at(0).getTime() + i * SITTING_MS * 2));
    const counted = (await db.execute(sql`select count(*)::int as n from doc_versions`)) as unknown as { rows: { n: number }[] };
    const [row] = counted.rows;
    expect(row!.n).toBe(KEPT_VERSIONS);
    expect((await changes(ALICE, doc.id)).list[0]!.text).toBe(`Draft ${KEPT_VERSIONS + 1}`);
  });

  it("answers someone else's doc as one that isn't there", async () => {
    const { doc } = await newDoc();
    await save(doc.id, ["Mine"], at(0));
    expect((await changes(BOB, doc.id)).status).toBe(404);
    expect((await changes(ALICE, NO_SUCH_ID)).status).toBe(404);
  });
});

describe("the Library", () => {
  const library = async (viewer: string, query = "") => {
    const res = await call(viewer, `/docs${query}`);
    expect(res.status).toBe(200);
    return ((await res.json()) as { items: LibraryItem[] }).items;
  };

  it("lists canvases and notes across conversations, saying where each lives", async () => {
    const one = await sessions.create(ALICE, { title: "First chat", partition: "personal" });
    const two = await sessions.create(ALICE, { title: "Second chat", partition: "personal" });
    await docs.create(ALICE, one.id, "Plan");
    await docs.create(ALICE, two.id, "Reminder", "note");
    const items = await library(ALICE);
    expect(items.map((i) => [i.title, i.kind, i.sessionTitle]).sort()).toEqual([
      ["Plan", "canvas", "First chat"],
      ["Reminder", "note", "Second chat"],
    ]);
    LibraryItem.parse(items[0]);
    expect(items[0]).not.toHaveProperty("state");
    expect(items[0]).not.toHaveProperty("text");
  });

  it("filters by kind", async () => {
    const { session } = await newDoc(ALICE, "Plan");
    await docs.create(ALICE, session.id, "Reminder", "note");
    expect((await library(ALICE, "?kind=note")).map((i) => i.title)).toEqual(["Reminder"]);
    expect((await call(ALICE, "/docs?kind=poster")).status).toBe(400);
  });

  it("finds a title or what's written, with the part that matched", async () => {
    const { session, doc } = await newDoc(ALICE, "Harvest plan");
    const other = (await docs.create(ALICE, session.id, "Other"))!;
    await docs.saveState(other.id, state(`${"padding ".repeat(20)}the tide tables`));
    const byTitle = await library(ALICE, "?q=harvest");
    expect(byTitle.map((i) => i.id)).toEqual([doc.id]);
    expect(byTitle[0]!.snippet).toBeNull();
    const byText = await library(ALICE, "?q=tide");
    expect(byText.map((i) => i.id)).toEqual([other.id]);
    expect(byText[0]!.snippet).toContain("the tide tables");
    expect((await library(ALICE, "?q=harbour")).map((i) => i.id)).toEqual([other.id]);
    expect(await library(ALICE, "?q=nothing")).toEqual([]);
  });

  it("treats what's typed as plain words, and punctuation alone as a search for nothing", async () => {
    await newDoc(ALICE, "Plan");
    for (const q of ["'", "&&&", "plan' | 'x", ":*"]) await library(ALICE, `?q=${encodeURIComponent(q)}`);
    expect(await library(ALICE, `?q=${encodeURIComponent("!()")}`)).toEqual([]);
    expect((await call(ALICE, "/docs?q=")).status).toBe(400);
  });

  it("includes what's in an archived conversation, and never another viewer's", async () => {
    const { session } = await newDoc(ALICE, "Secret plan");
    await sessions.update(ALICE, session.id, { archived: true });
    expect((await library(ALICE, "?q=secret")).map((i) => i.title)).toEqual(["Secret plan"]);
    expect(await library(BOB)).toEqual([]);
    expect(await library(BOB, "?q=secret")).toEqual([]);
  });

  it("G6: lists the pages replies made, numbered as the chat draws them, and pages past 100", async () => {
    const chat = await sessions.create(ALICE, { title: "Site chat", partition: "personal" });
    const page = (title: string) => "```html\n<title>" + title + "</title>\n<p>hi</p>\n```";
    await db.insert(messages).values([
      { sessionId: chat.id, seq: 1, role: "user", content: page("Not a reply"), createdAt: new Date("2026-11-01T10:00:00Z") },
      { sessionId: chat.id, seq: 2, role: "assistant", content: `Two pages:\n\n${page("Home")}\n\n${page("About")}`, createdAt: new Date("2026-11-01T10:01:00Z") },
      { sessionId: chat.id, seq: 3, role: "assistant", content: "```js\nconst html = 1;\n```", createdAt: new Date("2026-11-01T10:02:00Z") },
      { sessionId: chat.id, seq: 4, role: "assistant", content: page("Later"), createdAt: new Date("2026-11-01T10:03:00Z") },
    ]);
    const pages = async (viewer: string, query = "") => ((await (await call(viewer, `/pages${query}`)).json()) as { items: LibraryPage[]; more: boolean }).items;
    const mine = await pages(ALICE);
    expect(mine.map((p) => [p.title, p.seq, p.n, p.sessionTitle])).toEqual([
      ["Later", 4, 1, "Site chat"],
      ["Home", 2, 1, "Site chat"],
      ["About", 2, 2, "Site chat"],
    ]);
    LibraryPage.parse(mine[0]);
    expect((await pages(ALICE, `?before=${encodeURIComponent(mine[0]!.createdAt)}`)).map((p) => p.title)).toEqual(["Home", "About"]);
    expect(await pages(BOB)).toEqual([]);
    expect((await call(ALICE, "/pages?before=soon")).status).toBe(400);
  });

  it("lists what a project made, newest first: written docs and each page's latest, the owner's only", async () => {
    const project = await createProjectStore(db).unsorted(ALICE);
    const chat = await sessions.create(ALICE, { title: "Site chat", partition: "personal" });
    await db.execute(sql`update sessions set project_id = ${project.id} where id = ${chat.id}`);
    const page = (title: string) => "```html\n<title>" + title + "</title>\n<p>hi</p>\n```";
    await db.insert(messages).values([
      { sessionId: chat.id, seq: 1, role: "assistant", content: page("Home"), createdAt: new Date("2026-11-01T10:00:00Z") },
      { sessionId: chat.id, seq: 2, role: "assistant", content: `${page("Home")}\n\n${page("About")}`, createdAt: new Date("2026-11-01T10:01:00Z") },
      { sessionId: chat.id, seq: 3, role: "assistant", content: "```html\n<p>cut off", createdAt: new Date("2026-11-01T10:02:00Z") },
    ]);
    await docs.create(ALICE, chat.id, "Never written in");
    const plan = (await docs.create(ALICE, chat.id, "Plan"))!;
    await docs.saveState(plan.id, state("Server first"));
    const made = async (viewer: string, id = project.id) => MadeResponse.parse(await (await call(viewer, `/projects/${id}/made`)).json()).items;
    expect(await made(ALICE)).toMatchObject([
      { kind: "canvas", id: plan.id, sessionId: chat.id, title: "Plan", text: expect.stringMatching(/^Server first/) },
      { kind: "page", sessionId: chat.id, seq: 2, n: 1, title: "Home" },
      { kind: "page", sessionId: chat.id, seq: 2, n: 2, title: "About" },
    ]);
    expect(await made(BOB)).toEqual([]);
    expect(await made(ALICE, NO_SUCH_ID)).toEqual([]);
    expect((await call(ALICE, "/projects/nope/made")).status).toBe(404);
  });

  it("G6: the next 100 docs come from before the last one shown", async () => {
    const { session, doc } = await newDoc(ALICE, "Older");
    await db.execute(sql`update docs set updated_at = '2026-01-01T00:00:00Z' where id = ${doc.id}`);
    await docs.create(ALICE, session.id, "Newer");
    expect((await library(ALICE, `?before=${encodeURIComponent("2026-06-01T00:00:00Z")}`)).map((i) => i.title)).toEqual(["Older"]);
  });

  it("fills in the text of docs saved before it was kept, once", async () => {
    const { doc } = await newDoc();
    await db.execute(sql`update docs set state = ${state("Old words")}, text = null where id = ${doc.id}`);
    expect(await docs.backfillText()).toBe(1);
    expect((await library(ALICE, "?q=old")).map((i) => i.id)).toEqual([doc.id]);
    expect(await docs.backfillText()).toBe(0);
  });

  it("isn't stopped starting by a doc it can't read", async () => {
    const { doc } = await newDoc();
    await db.execute(sql`update docs set state = ${new Uint8Array([1, 2, 3])}, text = null where id = ${doc.id}`);
    expect(await docs.backfillText()).toBe(0);
  });

  it("can search a document longer than a search index allows", async () => {
    const { doc } = await newDoc();
    const huge = Array.from({ length: 200_000 }, (_, i) => `word${i}`).join(" ");
    await docs.saveState(doc.id, state(huge));
    expect(await library(ALICE, "?q=word5")).toHaveLength(1);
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
    a.document.getXmlFragment(FRAGMENT).push([new Y.XmlText("searchable words")]);
    await vi.waitFor(async () => {
      const state = await docs.loadState(doc.id);
      expect(state).not.toBeNull();
      const restored = new Y.Doc();
      Y.applyUpdate(restored, state!);
      expect(restored.getText("t").toString()).toBe("kept");
      expect((await docs.library(ALICE, { q: "searchable" })).map((i) => i.id)).toEqual([doc.id]);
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
