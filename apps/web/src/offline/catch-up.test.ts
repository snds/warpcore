import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Message, Session } from "@warpcore/contracts";
import { backend, KEPT_CONVERSATIONS, offline, resetOfflineStore, type Index } from "../chat/offline-store";
import { offlineNotes } from "../notes/offline-notes";
import { catchUp, letGo, resetCatchUp } from "./catch-up";
import { keepsOffline, keptNow, setKeepsOffline } from "./setting";

const at = new Date(0).toISOString();
const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
const session = (n: number, lastSeq = 1): Session =>
  ({ id: id(n), title: `Chat ${n}`, projectTag: null, projectId: null, kind: "conversation", namedBy: null, movedToId: null, repo: null, partition: "personal", pinnedAt: null, archivedAt: null, replyState: null, needsYou: false, lastSeq, createdAt: at, updatedAt: at }) as Session;
const message = (n: number, seq: number): Message =>
  ({ id: `${id(n).slice(0, 24)}${String(n * 10_000 + seq).padStart(12, "0")}`, sessionId: id(n), seq, role: "user", content: `${seq}`, status: "complete", toolCalls: null, toolCallId: null, alias: null, model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: at }) as Message;
const project = { id: id(900), name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: at, updatedAt: at, archived: false, status: "active" };

/** A server holding these chats, each with `lastSeq` messages. */
let chats: Session[];
let asked: string[];
let broken: Set<string>;
let sub: string;

beforeEach(() => {
  resetOfflineStore();
  resetCatchUp();
  chats = [];
  asked = [];
  broken = new Set();
  sub = "u1";
  localStorage.setItem("warpcore.keepOffline", "on");
  vi.stubGlobal("fetch", async (path: string) => {
    const url = new URL(path, "http://app");
    const at = url.pathname.replace("/api", "");
    asked.push(at + url.search);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (at === "/me") return json({ identity: { email: "dana@example.com", sub } });
    if (at === "/projects") return json({ projects: [project] });
    if (at === "/brain/notes") return json({ notes: [], proposals: [], asOf: new Date(0).toISOString() });
    const [, , chat, messages] = at.split("/");
    const held = chats.find((s) => s.id === chat);
    if (broken.has(chat!)) return json({ error: { message: "No." } }, 500);
    if (!held) return json({ error: { message: "Gone." } }, 404);
    if (!messages) return json({ session: held });
    const before = Number(url.searchParams.get("before"));
    const n = Number(held.id.slice(-12));
    return json({ messages: Array.from({ length: held.lastSeq }, (_, i) => message(n, i + 1)).filter((m) => m.seq < before).slice(-Number(url.searchParams.get("limit"))) });
  });
});

const asksFor = (n: number) => asked.filter((a) => a.startsWith(`/sessions/${id(n)}/messages`)).length;

describe("keeping everything offline", () => {
  it("keeps every chat to its first message, and every project's notes", async () => {
    chats = [session(1, 450), ...Array.from({ length: KEPT_CONVERSATIONS + 5 }, (_, i) => session(i + 2))];
    await catchUp(chats);
    expect((await offline.conversation(id(1)))?.messages.map((m) => m.seq)).toEqual(Array.from({ length: 450 }, (_, i) => i + 1));
    for (const s of chats) expect(await offline.conversation(s.id)).toBeDefined();
    expect((await offlineNotes.notes(project.id))?.name).toBe("Harbour");
    expect(await offlineNotes.notes("me")).toBeDefined();
    expect(await offline.projects(false)).toHaveLength(1);
    expect(keptNow().state).toBe("saved");
  });

  it("asks only for what changed, and only for the new part of it", async () => {
    chats = [session(1, 450), session(2)];
    await catchUp(chats);
    asked = [];
    await catchUp(chats);
    expect(asked).toEqual([]);

    chats = [{ ...session(1, 452), updatedAt: new Date(5).toISOString() }, session(2)];
    await catchUp(chats);
    expect([asksFor(1), asksFor(2)]).toEqual([1, 0]);
    expect((await offline.conversation(id(1)))?.messages).toHaveLength(452);
  });

  it("opening a chat keeps its earlier messages, which its newest page doesn't have", async () => {
    chats = [session(1, 450)];
    await catchUp(chats);
    await offline.keepConversation(session(1, 451), Array.from({ length: 200 }, (_, i) => message(1, 252 + i)));
    expect((await offline.conversation(id(1)))?.messages).toHaveLength(451);
  });

  it("lets go of a chat deleted elsewhere", async () => {
    chats = [session(1), session(2)];
    await catchUp(chats);
    chats = [session(1)];
    await catchUp(chats, true);
    expect(await offline.conversation(id(2))).toBeUndefined();
    expect(await offline.conversation(id(1))).toBeDefined();
  });

  it("one chat the server won't give doesn't hold up the rest, or get asked for again", async () => {
    chats = [session(1), session(2)];
    broken.add(id(1));
    await catchUp(chats);
    expect(await offline.conversation(id(2))).toBeDefined();
    await catchUp(chats);
    expect(asksFor(1)).toBe(1);
  });

  it("someone else signing in finds nothing of the last person's", async () => {
    chats = [session(1)];
    await catchUp(chats);
    resetCatchUp();
    sub = "u2";
    chats = [];
    await catchUp(chats);
    expect(await offline.conversation(id(1))).toBeUndefined();
  });

  it("keeps nothing that arrives after everything was forgotten", async () => {
    chats = Array.from({ length: 12 }, (_, i) => session(i + 1));
    const going = catchUp(chats);
    await vi.waitFor(() => expect(asksFor(1)).toBe(1));
    await offline.forgetAll();
    await going;
    expect((await backend.get<Index>("index"))?.ids ?? []).toEqual([]);
  });

  it("says so when the device is full, and doesn't keep trying", async () => {
    chats = [session(1)];
    vi.spyOn(backend, "set").mockImplementation(async (key) => {
      if (key.startsWith("conversation:")) throw new DOMException("Full", "QuotaExceededError");
    });
    await catchUp(chats);
    expect(keptNow().state).toBe("full");
    await catchUp(chats);
    expect(asksFor(1)).toBe(1);
  });

  it("turned off, only the last few opened stay", async () => {
    chats = Array.from({ length: KEPT_CONVERSATIONS + 5 }, (_, i) => session(i + 1));
    await catchUp(chats);
    // The last one in the list, but the last one opened too.
    await offline.keepConversation(chats.at(-1)!, []);
    setKeepsOffline(false);
    await letGo();
    expect((await backend.get<Index>("index"))?.ids).toHaveLength(KEPT_CONVERSATIONS);
    expect(await offline.conversation(chats.at(-1)!.id)).toBeDefined();
  });

  it("is on by itself only in the installed app", () => {
    localStorage.removeItem("warpcore.keepOffline");
    expect(keepsOffline()).toBe(false);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(keepsOffline()).toBe(true);
    setKeepsOffline(false);
    expect(keepsOffline()).toBe(false);
  });
});
