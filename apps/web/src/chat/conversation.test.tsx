import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AliasInfo, Message, ReplyEvent, Session } from "@warpcore/contracts";
import { Conversation } from "./conversation";
import { ConversationProvider, useAppStatus, useConversation } from "./conversation-state";
import { StreamingText } from "./streaming-text";
import { reportDown, reportUp, resetConnection } from "./connection";
import { offline, resetOfflineStore } from "./offline-store";

/** The model menu inside the composer, beside Send. */
const modelMenu = () => document.querySelector<HTMLElement>("[data-model-picker]")!;
/** The aliases have come: the model menu is there and on. */
const modelsReady = () => waitFor(() => expect(modelMenu()).toBeEnabled());

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const REPLY_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();

const session = (over: Partial<Session> = {}): Session => ({
  id: SESSION_ID,
  title: "Earlier",
  projectTag: null,
  projectId: null,
  kind: "conversation",
  namedBy: null,
  movedToId: null, repo: null,
  partition: "personal",
  pinnedAt: null,
  archivedAt: null,
  replyState: null,
  needsYou: false,
  lastSeq: 0,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

let nextSeq = 1;
const message = (over: Partial<Message>): Message => {
  const seq = nextSeq++;
  return {
    id: `33333333-3333-4333-8333-${String(seq).padStart(12, "0")}`,
    sessionId: SESSION_ID,
    seq,
    role: "assistant",
    content: "",
    status: "complete",
    toolCalls: null,
    toolCallId: null,
    alias: null,
    model: null,
    routing: null,
    inputTokens: null,
    outputTokens: null,
    costUsd: null,
    sources: null,
    createdAt: NOW,
    ...over,
  };
};

const ALIASES: AliasInfo[] = [
  { alias: "draft", description: "Everyday questions", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" },
  { alias: "frontier", description: "The strongest model", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" },
];

const reply = { id: REPLY_ID, sessionId: SESSION_ID, alias: "draft", state: "running" };

class FakeSource {
  static opened: FakeSource[] = [];
  readyState = 1;
  onmessage: EventSource["onmessage"] = null;
  onerror: EventSource["onerror"] = null;
  constructor(readonly url: string) {
    FakeSource.opened.push(this);
  }
  close() {
    this.readyState = 2;
  }
  id = 0;
  emit(event: ReplyEvent) {
    this.id += 1;
    act(() => {
      this.onmessage?.call(this as never, new MessageEvent("message", { data: JSON.stringify(event), lastEventId: String(this.id) }));
    });
  }
}

type Route = { status?: number; body: unknown };
/** The API, answered by path. The handler can change an answer as a test goes on. */
function fakeApi(overrides: Record<string, Route | (() => Route)> = {}) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const routes: Record<string, Route | (() => Route)> = {
    "GET /api/sessions": { body: { sessions: [] } },
    "GET /api/aliases": { body: { aliases: ALIASES } },
    "GET /api/spend": { body: { spend: { todayUsd: 1, capUsd: 10, warning: false } } },
    "POST /api/sessions": { body: { session: session({ title: "hello" }) } },
    [`GET /api/sessions/${SESSION_ID}`]: { body: { session: session() } },
    [`GET /api/sessions/${SESSION_ID}/messages`]: { body: { messages: [] } },
    [`POST /api/sessions/${SESSION_ID}/messages`]: () => ({ body: { message: message({ role: "user", content: "hello", alias: "draft" }) } }),
    [`GET /api/sessions/${SESSION_ID}/replies/active`]: { body: { reply: null } },
    [`POST /api/sessions/${SESSION_ID}/replies`]: { body: { reply } },
    [`POST /api/sessions/${SESSION_ID}/replies/${REPLY_ID}/cancel`]: { body: { reply } },
    ...overrides,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.split("?")[0]!;
      const method = init?.method ?? "GET";
      calls.push({ method, path, body: init?.body ? JSON.parse(init.body as string) : undefined });
      const route = routes[`${method} ${path}`];
      const { status = 200, body } = typeof route === "function" ? route() : (route ?? { status: 404, body: { error: { message: "No such route." } } });
      return new Response(JSON.stringify(body), { status });
    }),
  );
  return { calls, routes };
}

/**
 * What the shell reads of the app as a whole: whether it loaded, and whether the server answers. The
 * shell draws those (the focus frame, the Offline status and strip: shell/*.test.tsx, e2e/notices.e2e.ts).
 */
function AppState() {
  const { status, online } = useAppStatus();
  return (
    <>
      <output aria-label="Status">{status}</output>
      <output aria-label="Connection">{online ? "online" : "offline"}</output>
    </>
  );
}
const connection = () => screen.getByRole("status", { name: "Connection" });

const show = () =>
  render(
    <ConversationProvider>
      <AppState />
      <Conversation />
    </ConversationProvider>,
  );

/** The app opens on Home now (Warpcore canvas 5): a chat that's already there is opened at its own address. */
const showChat = (id = SESSION_ID) => {
  window.history.replaceState(null, "", `/c/${id}`);
  return show();
};

const type = (text: string) => fireEvent.change(screen.getByRole("textbox", { name: "Message" }), { target: { value: text } });
const source = () => FakeSource.opened.at(-1)!;

async function startReplying() {
  show();
  await modelsReady();
  type("hello");
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(FakeSource.opened).toHaveLength(1));
}

const ROUTING: ReplyEvent = { type: "routing", alias: "draft", model: "ollama_chat/qwen3.6:35b", routing: "primary" };

beforeEach(() => {
  resetConnection();
  resetOfflineStore();
  FakeSource.opened = [];
  nextSeq = 1;
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.stubGlobal("EventSource", FakeSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("opening at a chat's address", () => {
  it("asks for the chat without waiting for the lists, and only once", async () => {
    const { calls } = fakeApi({ [`GET /api/sessions/${SESSION_ID}/messages`]: { body: { messages: [message({ content: "Said before" })] } } });
    const answer = fetch;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url === "/api/sessions") await held;
      return answer(url, init);
    });
    const asked = (path: string) => calls.filter((c) => c.method === "GET" && c.path === path).length;
    showChat();
    await waitFor(() => expect(asked(`/api/sessions/${SESSION_ID}/messages`)).toBe(1));
    expect(asked("/api/sessions")).toBe(0);
    release();
    expect(await screen.findByText("Said before")).toBeTruthy();
    expect(asked(`/api/sessions/${SESSION_ID}`)).toBe(1);
    expect(asked(`/api/sessions/${SESSION_ID}/messages`)).toBe(1);
  });

  it("says a deleted chat isn't here, even when its messages fail first and another way", async () => {
    fakeApi({ [`GET /api/sessions/${SESSION_ID}`]: { status: 404, body: { error: { message: "Gone." } } }, [`GET /api/sessions/${SESSION_ID}/messages`]: { status: 500, body: {} } });
    const answer = fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url === `/api/sessions/${SESSION_ID}`) await new Promise((done) => setTimeout(done, 50));
      return answer(url, init);
    });
    showChat();
    expect(await screen.findByText("This chat isn't here")).toBeTruthy();
  });

  it("reads the messages again when one was written between the two answers", async () => {
    const first = message({ content: "Said before" });
    const second = message({ content: "Said just now" });
    let reads = 0;
    fakeApi({
      [`GET /api/sessions/${SESSION_ID}`]: { body: { session: session({ lastSeq: 2 }) } },
      [`GET /api/sessions/${SESSION_ID}/messages`]: () => ({ body: { messages: reads++ ? [first, second] : [first] } }),
    });
    showChat();
    expect(await screen.findByText("Said just now")).toBeTruthy();
    expect(reads).toBe(2);
  });
});

describe("sending", () => {
  it("creates a session titled from the message, then follows the reply", async () => {
    const { calls } = fakeApi();
    await startReplying();
    expect(calls.find((c) => c.method === "POST" && c.path === "/api/sessions")?.body).toEqual({ title: "hello", partition: "personal" });
    expect(calls.find((c) => c.path.endsWith("/messages") && c.method === "POST")?.body).toEqual({ content: "hello", alias: "draft" });
    expect(calls.find((c) => c.path.endsWith("/replies"))?.body).toEqual({ alias: "draft" });
    expect(source().url).toBe(`/api/sessions/${SESSION_ID}/replies/${REPLY_ID}/events?after=0`);
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("");
    // The message, and the conversation's title in the header.
    expect(screen.getAllByText("hello").at(-1)).toBeVisible();
  });

  it("shows text as it arrives, then the stored message with its provenance", async () => {
    fakeApi();
    await startReplying();
    // U-07's phases, after the orb in the meta: waiting, thinking, writing.
    expect(screen.getByText("waiting")).toBeVisible();
    source().emit(ROUTING);
    expect(screen.getByText("thinking")).toBeVisible();
    source().emit({ type: "token", text: "Hi " });
    source().emit({ type: "token", text: "**there**" });
    await waitFor(() => expect(screen.getByText("there").tagName).toBe("STRONG"));
    expect(screen.queryByText("thinking")).toBeNull();
    expect(screen.getByText("writing")).toBeVisible();
    expect(screen.getByRole("button", { name: "Stop" })).toBeVisible();

    source().emit({ type: "done", message: message({ content: "Hi **there**", alias: "draft", model: ROUTING.model, routing: "primary", costUsd: "0.000000" }) });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
    expect(screen.getByRole("button", { name: /Answered by General/ })).toBeVisible();
    expect(screen.queryByText(/fallback/)).toBeNull();
    // Replies carry no label (page review issue 5): no alias, time or route in the meta.
    expect(screen.queryByText(/cloud/)).toBeNull();
    expect(document.querySelector('[data-role="agent"] [data-slot="chat-message-meta"]')).toBeNull();
    expect(source().readyState).toBe(2);
  });

  it("sends with Enter, and leaves Shift+Enter for a new line", async () => {
    const { calls } = fakeApi();
    show();
    await modelsReady();
    type("hello");
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
  });

  it("files a new chat in the project picked on the composer's chip, once its first message makes it", async () => {
    const HARBOUR = "33333333-3333-4333-8333-333333333333";
    const at = new Date(0).toISOString();
    const { calls } = fakeApi({
      "GET /api/projects": { body: { projects: [{ id: HARBOUR, name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: at, updatedAt: at, archived: false, icon: null, swatch: null }] } },
      [`PATCH /api/sessions/${SESSION_ID}`]: { body: { session: session({ title: "hello", projectId: HARBOUR }) } },
    });
    show();
    await modelsReady();
    fireEvent.click(screen.getByRole("button", { name: "Project: No project" }));
    fireEvent.click(await screen.findByRole("option", { name: "Harbour" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Project: Harbour" })).toBeInTheDocument());
    // Nothing is made until the first message.
    expect(calls.some((c) => c.method !== "GET")).toBe(false);
    type("hello");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Message" }), { key: "Enter" });
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ projectId: HARBOUR }));
  });

  it("does nothing with an empty message", async () => {
    const { calls } = fakeApi();
    show();
    await modelsReady();
    type("   ");
    // Unicron's Send with nothing to send: drawn at full strength, but it can't send.
    expect(screen.getByRole("button", { name: "Send" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Message" }), { key: "Enter" });
    await act(async () => {});
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("puts the words back when the message never reached the server", async () => {
    fakeApi({ "POST /api/sessions": { status: 500, body: { error: { message: "Something went wrong on the server." } } } });
    show();
    await modelsReady();
    type("keep me");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("alert");
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong on the server.");
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("keep me");
  });
});

describe("provenance", () => {
  it("marks a fallback quietly", async () => {
    fakeApi({
      "GET /api/sessions": { body: { sessions: [session()] } },
      [`GET /api/sessions/${SESSION_ID}/messages`]: {
        body: { messages: [message({ role: "user", content: "q" }), message({ content: "a", alias: "code-deep", model: "anthropic/claude-sonnet-5-5", routing: "fallback", inputTokens: 3, outputTokens: 4, costUsd: "0.012300" })] },
      },
    });
    showChat();
    const trigger = await screen.findByRole("button", { name: /Answered by Coding/ });
    // The one quiet note a reply can carry: the fallback answered. Where the words went is in the details.
    expect(screen.getByText(/answered as a fallback$/)).toBeVisible();
    fireEvent.click(trigger);
    expect(await screen.findByText("claude-sonnet-5-5")).toBeVisible();
    expect(screen.getByText("3 in, 4 out")).toBeVisible();
    expect(screen.getByText("Cloud, as a fallback")).toBeVisible();
    // In the details only. The chat's head carries no cost: today's spend is the top bar's, and the session's total the panel's.
    expect(screen.getAllByText("$0.01")).toHaveLength(1);
  });

  describe("a request from elsewhere in the app, in a chat of its own", () => {
    const Asker = () => {
      const { askNew } = useConversation();
      return <button onClick={() => askNew("Fix my workspace")}>Ask</button>;
    };
    const showWithAsker = () =>
      render(
        <ConversationProvider>
          <Asker />
          <Conversation />
        </ConversationProvider>,
      );

    it("opens a new chat over the one that's open and sends the words there", async () => {
      const NEW_ID = "99999999-9999-4999-8999-999999999999";
      const { calls } = fakeApi({
        "GET /api/sessions": { body: { sessions: [session()] } },
        "POST /api/sessions": { body: { session: session({ id: NEW_ID, title: "Fix my workspace" }) } },
        [`POST /api/sessions/${NEW_ID}/messages`]: { body: { message: message({ role: "user", content: "Fix my workspace", alias: "draft" }) } },
        [`POST /api/sessions/${NEW_ID}/replies`]: { body: { reply: { ...reply, sessionId: NEW_ID } } },
      });
      window.history.replaceState(null, "", `/c/${SESSION_ID}`);
      showWithAsker();
      await modelsReady();
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
      await waitFor(() => expect(FakeSource.opened.length).toBeGreaterThan(0));
      const sent = calls.filter((c) => c.method === "POST" && c.path.endsWith("/messages"));
      expect(sent.map((c) => c.path)).toEqual([`/api/sessions/${NEW_ID}/messages`]);
      expect(sent[0]!.body).toMatchObject({ content: "Fix my workspace" });
      expect(window.location.pathname).toBe(`/c/${NEW_ID}`);
    });

    it("leaves the words in the box when no model can answer, after what was typed there", async () => {
      const { calls } = fakeApi({ "GET /api/aliases": { body: { aliases: [] } } });
      localStorage.setItem("warpcore.draft.new", "half a thought");
      showWithAsker();
      await screen.findByRole("textbox", { name: "Message" });
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
      await waitFor(() => expect(localStorage.getItem("warpcore.draft.new")).toBe("half a thought\n\nFix my workspace"));
      expect(calls.some((c) => c.method === "POST")).toBe(false);
    });
  });

  it("holds today's spend for the app's frame, and takes each reply's cost into it", async () => {
    // The frame's top bar shows this, wherever the person is. Here it's read the way the bar reads it.
    const Today = () => {
      const { spend } = useAppStatus();
      return <output aria-label="Today">{spend ? `${spend.todayUsd} of ${spend.capUsd}, ${spend.state}` : "not known yet"}</output>;
    };
    fakeApi();
    render(
      <ConversationProvider>
        <Today />
        <Conversation />
      </ConversationProvider>,
    );
    expect(screen.getByLabelText("Today")).toHaveTextContent("not known yet");
    await waitFor(() => expect(screen.getByLabelText("Today")).toHaveTextContent("1 of 10, ok"));
    await modelsReady();
    type("hello");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(FakeSource.opened).toHaveLength(1));
    source().emit({ type: "cost", inputTokens: 3, outputTokens: 4, costUsd: "7.500000", spend: { todayUsd: 8.5, capUsd: 10, warning: true, state: "warning", aliases: [] } });
    expect(screen.getByLabelText("Today")).toHaveTextContent("8.5 of 10, warning");
    // The gateway couldn't say: the last figure stands.
    source().emit({ type: "cost", inputTokens: 3, outputTokens: 4, costUsd: null, spend: null });
    expect(screen.getByLabelText("Today")).toHaveTextContent("8.5 of 10, warning");
  });

  it("asks for today's spend again when the window comes back into view", async () => {
    let today = 1;
    const { calls } = fakeApi({ "GET /api/spend": () => ({ body: { spend: { todayUsd: today, capUsd: 10, warning: false } } }) });
    const Today = () => <output aria-label="Today">{useAppStatus().spend?.todayUsd ?? ""}</output>;
    render(
      <ConversationProvider>
        <Today />
      </ConversationProvider>,
    );
    await waitFor(() => expect(screen.getByLabelText("Today")).toHaveTextContent("1"));
    const before = calls.filter((c) => c.path === "/api/spend").length;
    today = 4;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(screen.getByLabelText("Today")).toHaveTextContent("4"));
    expect(calls.filter((c) => c.path === "/api/spend").length).toBe(before + 1);
  });

  it("offers Auto and each alias from one model menu inside the box, beside Send, and remembers the choice", async () => {
    fakeApi();
    show();
    await modelsReady();
    const menu = modelMenu();
    expect(menu).toHaveTextContent("Auto · General");
    // Inside the box, just before Send (page review, 2026-11-28): no row of model chips.
    expect(menu.closest('[data-slot="composer-trailing"]')).not.toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Model" })).toBeNull();
    fireEvent.click(menu);
    fireEvent.click(await screen.findByRole("button", { name: /^Strongest/ }));
    await waitFor(() => expect(modelMenu()).toHaveTextContent("Strongest"));
    expect(localStorage.getItem("warpcore.aliasChoice")).toBe("frontier");
    cleanup();
    fakeApi();
    show();
    await waitFor(() => expect(modelMenu()).toHaveTextContent("Strongest"));
  });

  it("forgets a remembered alias that no longer exists", async () => {
    localStorage.setItem("warpcore.aliasChoice", "retired");
    fakeApi();
    show();
    await modelsReady();
  });
});

describe("when things go wrong", () => {
  it("keeps what came, says why, and offers Continue, which carries on from it", async () => {
    const { calls } = fakeApi();
    await startReplying();
    source().emit(ROUTING);
    source().emit({
      type: "error",
      code: "gateway_error",
      message: "The model stopped responding.",
      partial: message({ content: "half a thou", status: "interrupted", alias: "draft" }),
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("The model stopped responding.");
    expect(screen.getByText("half a thou")).toBeVisible();
    expect(screen.getByText("cut off")).toBeVisible();

    // One action, never two: the words so far are kept and carried on from.
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(FakeSource.opened).toHaveLength(2));
    const starts = calls.filter((c) => c.path.endsWith("/replies") && c.method === "POST");
    expect(starts).toHaveLength(2);
    expect(starts[1]!.body).toEqual({ alias: "draft", resume: true });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("names a quiet wait with its time", async () => {
    fakeApi();
    await startReplying();
    source().emit({ type: "phase", phase: "starting" });
    expect(await screen.findByText(/Starting · 0:0\d/)).toBeVisible();
    source().emit({ type: "phase", phase: "retrying", attempt: 2 });
    expect(await screen.findByText(/Retrying \(attempt 2\)/)).toBeVisible();
  });

  it("puts the message back in the box when Stop comes before any answer", async () => {
    const { calls } = fakeApi({
      [`DELETE /api/sessions/${SESSION_ID}/turns/last`]: { body: { message: message({ seq: 1, role: "user", content: "hello", alias: "draft" }) } },
    });
    await startReplying();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("hello"));
    expect(calls.some((c) => c.method === "DELETE" && c.path === `/api/sessions/${SESSION_ID}/turns/last`)).toBe(true);
    expect(calls.some((c) => c.path.endsWith("/cancel"))).toBe(false);
  });

  it("stops a reply on request, with no error for a stop", async () => {
    const { calls } = fakeApi();
    await startReplying();
    source().emit(ROUTING);
    source().emit({ type: "token", text: "so" });
    await screen.findByText("so");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/cancel"))).toBe(true));
    source().emit({ type: "done", message: message({ content: "some", status: "cancelled", alias: "draft" }) });
    expect(await screen.findByText("stopped")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Continue" })).toBeVisible();
  });

  it("tells the shell when signed out, or when nothing can load, and draws nothing itself", async () => {
    fakeApi({ "GET /api/sessions": { status: 401, body: { error: { message: "Sign in." } } } });
    show();
    await waitFor(() => expect(screen.getByRole("status", { name: "Status" })).toHaveTextContent("signed-out"));
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
    cleanup();
    fakeApi({ "GET /api/sessions": { status: 500, body: {} } });
    show();
    await waitFor(() => expect(screen.getByRole("status", { name: "Status" })).toHaveTextContent("failed"));
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
  });

  it("asks again while the app is still finding out who's signed in, and says so instead of asking to connect", async () => {
    const answers = { "GET /api/aliases": { body: { aliases: [] as typeof ALIASES, looking: true } as { aliases: typeof ALIASES; looking?: boolean } } };
    fakeApi(answers);
    show();
    expect(await screen.findByText("Checking your models…")).toBeVisible();
    expect(screen.queryByText("Connect a model")).toBeNull();
    answers["GET /api/aliases"].body = { aliases: ALIASES };
    await waitFor(() => expect(screen.queryByText("Checking your models…")).toBeNull(), { timeout: 3_000 });
    expect(screen.queryByText("Connect a model to send.")).toBeNull();
  });

  it("has a model connected since, on coming back to the app", async () => {
    const answers = { "GET /api/aliases": { body: { aliases: [] as typeof ALIASES } } };
    fakeApi(answers);
    show();
    expect(await screen.findByText("Connect a model to send.")).toBeVisible();
    answers["GET /api/aliases"].body = { aliases: ALIASES };
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(screen.queryByText("Connect a model to send.")).toBeNull());
  });

  it("says why Send is off with no model, in a line tied to it, and adds no second Connect", async () => {
    fakeApi({ "GET /api/aliases": { body: { aliases: [] } } });
    show();
    // Not an owner (the providers read isn't answered here): no Connect in the empty state, only the ask.
    expect(await screen.findByText("Connect a model")).toBeVisible();
    expect(await screen.findByText("Ask an owner to connect one.")).toBeVisible();
    expect(screen.getByText("Connect a model to send.")).toBeVisible();
    const send = screen.getByRole("button", { name: "Send" });
    expect(send).toHaveAttribute("aria-disabled", "true");
    expect(send).toHaveAccessibleDescription(/Connect a model to send\./);
    // The reason is a line, not a button (Warpcore 15): the empty state's Connect is the screen's only one.
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
  });

});

describe("the queue (pi-desktop)", () => {
  const Q = "33333333-3333-4333-8333-333333333333";
  const item = (over: Record<string, unknown> = {}) => ({ id: Q, content: "and then?", alias: "draft", steer: false, createdAt: NOW, ...over });

  it("queues what's typed while a reply runs, with Stop beside it, and shows it above the box", async () => {
    const { calls } = fakeApi({ [`POST /api/sessions/${SESSION_ID}/queue`]: { status: 201, body: { queue: [item()], next: null } } });
    await startReplying();
    type("and then?");
    expect(screen.getByRole("button", { name: "Stop" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Send after this reply" }));
    const dock = await screen.findByRole("list", { name: "1 message waiting" });
    expect(dock).toHaveTextContent("and then?");
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("");
    expect(calls.find((c) => c.path.endsWith("/queue"))!.body).toEqual({ content: "and then?", alias: "draft" });
  });

  it("Option+Enter steers, and Send now puts one first", async () => {
    const { calls } = fakeApi({
      [`POST /api/sessions/${SESSION_ID}/queue`]: { status: 201, body: { queue: [item({ id: "44444444-4444-4444-8444-444444444444", content: "older" }), item()], next: null } },
      [`POST /api/sessions/${SESSION_ID}/queue/44444444-4444-4444-8444-444444444444/now`]: { body: { queue: [item({ id: "44444444-4444-4444-8444-444444444444", content: "older", steer: true }), item()], next: null } },
    });
    await startReplying();
    type("use rain");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Message" }), { key: "Enter", altKey: true });
    await waitFor(() => expect(calls.find((c) => c.path.endsWith("/queue"))!.body).toEqual({ content: "use rain", alias: "draft", steer: true }));
    const now = await screen.findAllByRole("button", { name: "Send now" });
    fireEvent.click(now[0]!);
    await waitFor(() => expect(screen.getByText("Next")).toBeVisible());
  });

  it("follows the reply the queue started when this one ends", async () => {
    fakeApi();
    await startReplying();
    source().emit(ROUTING);
    const nextReply = { ...reply, state: "running" as const, id: "55555555-5555-4555-8555-555555555555" };
    source().emit({ type: "queue", items: [], next: { reply: nextReply, message: message({ role: "user", content: "and then?", alias: "draft" }) } });
    source().emit({ type: "done", message: message({ content: "first answer", alias: "draft" }) });
    await waitFor(() => expect(FakeSource.opened).toHaveLength(2));
    expect(await screen.findByText("and then?")).toBeVisible();
    expect(screen.getByText("first answer")).toBeVisible();
  });
});

describe("chat extras (pi-desktop)", () => {
  it("docks the model's plan above the box as it writes it", async () => {
    fakeApi();
    await startReplying();
    source().emit(ROUTING);
    source().emit({ type: "tool_call", call: { id: "c1", name: "update_checklist", arguments: '{"items":[{"text":"Read the code","done":true},{"text":"Write the fix","done":false}]}' } });
    expect(await screen.findByText("Plan · 1 of 2 · Write the fix")).toBeVisible();
  });

  it("offers next steps under the newest reply; a tap fills the box and sends nothing", async () => {
    const { calls } = fakeApi({
      "GET /api/sessions": { body: { sessions: [session({ lastSeq: 2 })] } },
      [`GET /api/sessions/${SESSION_ID}/messages`]: { body: { messages: [message({ role: "user", content: "first" }), message({ content: "answer", suggestions: ["Add tests", "Ship it"] })] } },
    });
    window.history.replaceState(null, "", `/c/${SESSION_ID}`);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Add tests" }));
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("Add tests");
    expect(calls.filter((c) => c.method === "POST" && c.path.endsWith("/messages"))).toHaveLength(0);
    // Typing puts them away.
    expect(screen.queryByRole("group", { name: "Suggested next messages" })).toBeNull();
  });
});

describe("another device", () => {
  it("picks up a reply already running in the newest session", async () => {
    fakeApi({
      "GET /api/sessions": { body: { sessions: [session()] } },
      [`GET /api/sessions/${SESSION_ID}/replies/active`]: { body: { reply } },
    });
    showChat();
    await waitFor(() => expect(FakeSource.opened).toHaveLength(1));
    source().emit({ type: "token", text: "already going" });
    expect(await screen.findByText("already going")).toBeVisible();
  });

  it("catches up on coming back to the page", async () => {
    const api = fakeApi({ "GET /api/sessions": { body: { sessions: [session()] } } });
    showChat();
    await screen.findByRole("textbox", { name: "Message" });
    api.routes[`GET /api/sessions/${SESSION_ID}/messages`] = { body: { messages: [message({ role: "user", content: "from the phone" })] } };
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await screen.findByText("from the phone")).toBeVisible();
    vi.restoreAllMocks();
  });
});

describe("the conversation slot", () => {
  it("survives being unmounted, as a phone switching tabs does", async () => {
    fakeApi();
    function Slots({ showing }: { showing: boolean }) {
      return <ConversationProvider>{showing ? <Conversation /> : <Peek />}</ConversationProvider>;
    }
    function Peek() {
      return <p>{useConversation().live?.text ?? "nothing"}</p>;
    }
    const { rerender } = render(<Slots showing />);
    await modelsReady();
    type("hello");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(FakeSource.opened).toHaveLength(1));

    rerender(<Slots showing={false} />);
    source().emit({ type: "token", text: "still going" });
    expect(await screen.findByText("still going")).toBeVisible();
    expect(source().readyState).toBe(1);

    rerender(<Slots showing />);
    expect(await screen.findByText("still going")).toBeVisible();
  });
});

describe("StreamingText", () => {
  it("formats markdown", () => {
    render(<StreamingText text={"# Title\n\n- one\n\n`code`\n\n| a |\n|---|\n| b |"} />);
    expect(screen.getByRole("heading", { name: "Title" })).toBeVisible();
    expect(screen.getByRole("listitem")).toHaveTextContent("one");
    expect(screen.getByText("code").tagName).toBe("CODE");
    expect(screen.getByRole("table")).toBeVisible();
  });

  it("never runs what a model writes", () => {
    const { container } = render(<StreamingText text={'<script>alert(1)</script><img src=x onerror=alert(1)>\n\n[click](javascript:alert(1))'} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    const link = screen.getByText("click");
    expect(link.getAttribute("href") ?? "").not.toContain("javascript");
  });

  it("doesn't fetch a model's images, which could carry the conversation away", () => {
    const { container } = render(<StreamingText text={"![secret](https://evil.example/?q=private)"} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("link", { name: "secret" })).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("draws code as a CodeBlock with Copy, and a table as Unicron's Table, beside the Prose", () => {
    const { container } = render(<StreamingText text={"Run this:\n\n```sh\npnpm test\n```\n\n| a |\n|---|\n| b |\n\nThen **wait**."} />);
    expect(screen.getByRole("button", { name: "Copy code" })).toBeVisible();
    expect(screen.getByRole("group", { name: "sh" })).toHaveTextContent("pnpm test");
    expect(container.querySelector('[data-slot="code-block"]')?.closest('[data-slot="prose"]')).toBeNull();
    expect(container.querySelector('[data-slot="table"]')?.closest('[data-slot="prose"]')).toBeNull();
    expect(container.querySelectorAll('[data-slot="prose"]')).toHaveLength(2);
    expect(container.querySelector('[data-slot="prose"]')).toHaveAttribute("data-variant", "response");
    expect(screen.getByText("wait").tagName).toBe("STRONG");
  });

  it("reads a reply's headings under the chat's own", () => {
    render(<StreamingText text={"# Big\n\n#### Small"} />);
    expect(screen.getByRole("heading", { name: "Big" })).toHaveAttribute("aria-level", "3");
    expect(screen.getByRole("heading", { name: "Small" })).toHaveAttribute("aria-level", "4");
  });

  it("opens links apart from the app", () => {
    render(<StreamingText text={"[docs](https://example.com)"} />);
    const link = screen.getByRole("link", { name: "docs" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });
});

describe("connection", () => {
  it("marks being offline the moment a stream drops, and clears it when the server answers", async () => {
    fakeApi();
    await startReplying();
    expect(connection()).toHaveTextContent("online");
    // fetch is the fake API; the health check finds nothing there to answer, then nothing at all.
    const working = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
    act(() => {
      source().readyState = 0;
      source().onerror?.call(source() as never, new Event("error"));
    });
    await waitFor(() => expect(connection()).toHaveTextContent("offline"));
    // The box still takes words.
    type("still here");
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("still here");
    vi.mocked(fetch).mockImplementation(working);
    act(() => reportUp());
    await waitFor(() => expect(connection()).toHaveTextContent("online"));
    // And it follows the stream again from where it was, without a reload.
    expect(source().url).toBe(`/api/sessions/${SESSION_ID}/replies/${REPLY_ID}/events?after=0`);
    expect(FakeSource.opened.length).toBeGreaterThan(1);
  });

  it("holds a message sent offline, says why, and sends what the box says once back", async () => {
    const { calls } = fakeApi();
    show();
    await modelsReady();
    // Home's last read loads late, and its answer would count as being back online.
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/recent"))).toBe(true));
    act(() => reportDown());
    type("hello");
    // Under load the box can take a moment to turn Send on; a press before that sends nothing.
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).not.toHaveAttribute("aria-disabled", "true"));
    // Any answer from the fake API counts as being back online, and on a slow runner one of the page's own
    // loads can land during that wait: go offline again right before the press, so the press is offline.
    act(() => reportDown());
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("button", { name: "Waiting to send. Cancel" })).toBeVisible();
    expect(screen.getByText("Your message will be sent when you're back online.")).toBeVisible();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    // Still editable while it waits.
    type("hello again");
    act(() => reportUp());
    await waitFor(() => expect(FakeSource.opened).toHaveLength(1));
    expect(calls.find((c) => c.path.endsWith("/messages") && c.method === "POST")?.body).toEqual({ content: "hello again", alias: "draft" });
    expect(screen.queryByText("Your message will be sent when you're back online.")).toBeNull();
  });

  it("lets a waiting send be called off", async () => {
    const { calls } = fakeApi();
    show();
    await modelsReady();
    // Home's last read loads late, and its answer would count as being back online.
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/recent"))).toBe(true));
    act(() => reportDown());
    type("hello");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.click(await screen.findByRole("button", { name: "Waiting to send. Cancel" }));
    act(() => reportUp());
    await act(async () => {});
    // The message itself never went. Other POSTs (a task marked seen, say) can land on a slow runner and aren't the send.
    expect(calls.some((c) => c.path.endsWith("/messages") && c.method === "POST")).toBe(false);
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("hello");
  });

  it("waits, rather than failing, when a send is lost on the way", async () => {
    const { calls } = fakeApi();
    show();
    await modelsReady();
    // Home's last read loads late, and its answer would count as being back online.
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/recent"))).toBe(true));
    await act(async () => {});
    const working = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url) === "/api/sessions" && init?.method === "POST") throw new TypeError("Failed to fetch");
      return working(url as string, init);
    });
    type("hello");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("button", { name: "Waiting to send. Cancel" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("hello");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("reading offline", () => {
  it("opens with no connection to the conversations this device kept, read-only until it's back", async () => {
    const kept = session({ lastSeq: 2 });
    await offline.keepSessions([kept]);
    await offline.keepAliases(ALIASES);
    await offline.keepConversation(kept, [message({ role: "user", content: "Asked on wifi" }), message({ content: "Answered on wifi" })]);
    const { calls } = fakeApi();
    const working = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
    window.history.replaceState(null, "", `/c/${SESSION_ID}`);
    show();
    expect(await screen.findByText("Answered on wifi")).toBeVisible();
    expect(connection()).toHaveTextContent("offline");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Connect a model to send.")).toBeNull();

    // Back: the server's copy replaces the kept one, with no reload.
    calls.length = 0;
    vi.mocked(fetch).mockImplementation(working);
    act(() => reportUp());
    await waitFor(() => expect(calls.some((c) => c.path === `/api/sessions/${SESSION_ID}/messages`)).toBe(true));
    await waitFor(() => expect(screen.queryByText("Answered on wifi")).toBeNull());
  });

  it("keeps what it opened, for next time", async () => {
    fakeApi({ [`GET /api/sessions/${SESSION_ID}/messages`]: { body: { messages: [message({ content: "Worth keeping" })] } }, "GET /api/sessions": { body: { sessions: [session()] } } });
    showChat();
    expect(await screen.findByText("Worth keeping")).toBeVisible();
    await waitFor(async () => expect((await offline.conversation(SESSION_ID))?.messages[0]?.content).toBe("Worth keeping"));
    expect((await offline.sessions())?.[0]?.id).toBe(SESSION_ID);
  });
});

describe("editing and copying", () => {
  it("stops a running reply without asking, and puts the message and its reply back into the box", async () => {
    let release: () => void = () => {};
    const taken = new Promise<void>((r) => (release = r));
    const { calls } = fakeApi({
      [`DELETE /api/sessions/${SESSION_ID}/turns/last`]: { body: { message: message({ seq: 1, role: "user", content: "hello", alias: "draft" }) } },
    });
    const working = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method === "DELETE") await taken;
      return working(url as string, init);
    });
    await startReplying();
    source().emit(ROUTING);
    source().emit({ type: "token", text: "Half an ans" });
    fireEvent.click(screen.getByRole("button", { name: "Edit message" }));
    // Visibly stopping, with no dialog in the way.
    // Stop keeps its word, busy, and the reply says `· stopping`.
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop" })).toHaveAttribute("aria-busy", "true"));
    expect(screen.getByText("stopping")).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => release());
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("hello"));
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveFocus();
    expect(screen.queryByText("Half an ans")).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit message" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send" })).toBeVisible();
    expect(screen.getByText("Your message is back in the box, to edit.")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "DELETE" && c.path === `/api/sessions/${SESSION_ID}/turns/last`)).toBe(true);
  });

  it("rewrites the draft once, as a new draft and never a send (pi-desktop)", async () => {
    const { calls } = fakeApi({
      "GET /api/sessions": { body: { sessions: [session({ lastSeq: 2 })] } },
      [`GET /api/sessions/${SESSION_ID}/messages`]: { body: { messages: [message({ role: "user", content: "first" }), message({ content: "answer" })] } },
      [`POST /api/sessions/${SESSION_ID}/rewrite`]: { body: { draft: "Please add tests for the queue." } },
    });
    showChat();
    await screen.findByText("answer");
    // Rewrite lives in the composer's + menu (Sean, 2026-11-29).
    const add = screen.getByRole("button", { name: "Add" });
    fireEvent.click(add);
    expect(await screen.findByRole("menuitem", { name: "Rewrite my draft" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    type("um tests for queue");
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Rewrite my draft" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("Please add tests for the queue."));
    expect(calls.find((c) => c.path.endsWith("/rewrite"))?.body).toMatchObject({ draft: "um tests for queue" });
    expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/messages"))).toBe(false);
  });

  it("keeps anything already typed, after the message", async () => {
    fakeApi({
      "GET /api/sessions": { body: { sessions: [session({ lastSeq: 2 })] } },
      [`GET /api/sessions/${SESSION_ID}/messages`]: { body: { messages: [message({ role: "user", content: "first" }), message({ content: "answer" })] } },
      [`DELETE /api/sessions/${SESSION_ID}/turns/last`]: { body: { message: message({ seq: 1, role: "user", content: "first" }) } },
    });
    showChat();
    await screen.findByText("answer");
    type("half typed");
    fireEvent.click(screen.getByRole("button", { name: "Edit message" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("first\n\nhalf typed"));
    expect(screen.queryByText("answer")).toBeNull();
  });

  it("offers Edit only on the newest message of yours, and Copy on every message", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    fakeApi({
      "GET /api/sessions": { body: { sessions: [session({ lastSeq: 4 })] } },
      [`GET /api/sessions/${SESSION_ID}/messages`]: {
        body: { messages: [message({ role: "user", content: "one" }), message({ content: "**two**" }), message({ role: "user", content: "three" }), message({ content: "four" })] },
      },
    });
    showChat();
    await screen.findByText("four");
    expect(screen.getAllByRole("button", { name: "Edit message" })).toHaveLength(1);
    const copies = screen.getAllByRole("button", { name: "Copy message" });
    expect(copies).toHaveLength(4);
    fireEvent.click(copies[1]!);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("**two**"));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeVisible();
  });
});

// An older page is asked for with limit=100; opening a chat asks for its newest 200.
describe("reading back", () => {
  const page = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => message({ seq: from + i, id: `33333333-3333-4333-8333-${String(from + i).padStart(12, "0")}`, content: `m${from + i}` }));

  it("loads the page before as the reader nears the top, and stops at the start", async () => {
    fakeApi({ "GET /api/sessions": { body: { sessions: [session({ lastSeq: 260 })] } }, [`GET /api/sessions/${SESSION_ID}/messages`]: { body: { messages: page(61, 260) } } });
    const working = vi.mocked(fetch).getMockImplementation()!;
    const asked: string[] = [];
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const before = /before=(\d+)&limit=100$/.exec(String(url))?.[1];
      if (before) {
        asked.push(before);
        return new Response(JSON.stringify({ messages: page(1, Number(before) - 1) }));
      }
      return working(url as string, init);
    });
    showChat();
    await screen.findByText("m260");
    expect(screen.queryByText("m60")).toBeNull();
    const list = screen.getByRole("group", { name: "Messages" });
    list.scrollTop = 0;
    fireEvent.scroll(list);
    expect(await screen.findByText("m1")).toBeInTheDocument();
    expect(screen.getByText("m60")).toBeInTheDocument();
    expect(asked).toEqual(["61"]);
    // At the start: no more asking.
    fireEvent.scroll(list);
    await act(async () => {});
    expect(asked).toEqual(["61"]);
  });

  it("keeps what was read back when the newest page refreshes", async () => {
    fakeApi({ "GET /api/sessions": { body: { sessions: [session({ lastSeq: 260 })] } }, [`GET /api/sessions/${SESSION_ID}/messages`]: { body: { messages: page(61, 260) } } });
    const working = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => (/before=\d+&limit=100$/.test(String(url)) ? new Response(JSON.stringify({ messages: page(1, 60) })) : working(url as string, init)));
    showChat();
    await screen.findByText("m260");
    const list = screen.getByRole("group", { name: "Messages" });
    fireEvent.scroll(list);
    await screen.findByText("m1");
    // Coming back to the app refreshes the newest page.
    act(() => window.dispatchEvent(new Event("online")));
    act(() => window.dispatchEvent(new Event("focus")));
    await act(async () => {});
    await act(async () => {});
    expect(screen.getByText("m1")).toBeInTheDocument();
    expect(screen.getByText("m260")).toBeInTheDocument();
  });
});
