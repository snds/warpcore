import { afterEach, describe, expect, it, vi } from "vitest";
import { canReloadNow, reloadHolds } from "../shell/can-reload";
import { api } from "./api";

/** What the API client tells canReloadNow(): a send under way holds a reload, a read doesn't. Chat and tasks both go through it. */
function pendingFetch() {
  let answer!: (response: Response) => void;
  const fetched = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
  vi.stubGlobal("fetch", fetched);
  return { answer: (body: unknown, status = 200) => answer(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) };
}

afterEach(() => vi.unstubAllGlobals());

describe("reload holds from the API client", () => {
  it("holds while a message is being sent, until the server has answered", async () => {
    const server = pendingFetch();
    const sent = api.send("11111111-1111-4111-8111-111111111111", "Half sent", "draft").catch(() => {});
    expect(reloadHolds()).toEqual(["something is being sent"]);
    server.answer({ error: { message: "No." } }, 500);
    await sent;
    expect(canReloadNow()).toBe(true);
  });

  it("holds while a task action is under way", async () => {
    const server = pendingFetch();
    const acted = api.taskAction("22222222-2222-4222-8222-222222222222", "approve").catch(() => {});
    expect(canReloadNow()).toBe(false);
    server.answer({ error: { message: "No." } }, 409);
    await acted;
    expect(canReloadNow()).toBe(true);
  });

  it("doesn't hold for a read", async () => {
    const server = pendingFetch();
    const read = api.sessions();
    expect(canReloadNow()).toBe(true);
    server.answer({ sessions: [] });
    await expect(read).resolves.toEqual([]);
  });
});
