import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Spend, TaskView, UpdateStatus } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { reportDown, reportUp, resetConnection } from "../chat/connection";
import { navigate } from "./navigation";
import { Shell } from "./shell";

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
}

const spendOf = (over: Partial<Spend> = {}): Spend => ({ todayUsd: 3.4, capUsd: 10, warning: false, state: "ok", aliases: [], ...over });
const UPDATE = { enabled: true, state: "available", offered: "0.2.0" } as UpdateStatus;
const NOT_AN_OWNER = new ApiFailure(404, "No such route.");

/** The server, as the shell asks it. Each test changes only what it's about. */
function serve({ spend = spendOf(), waiting = 0, updates = Promise.reject<UpdateStatus>(NOT_AN_OWNER), me = { status: 200, body: { identity: { email: "sean@example.com", sub: "u1" } } } }: { spend?: Spend | Promise<Spend>; waiting?: number; updates?: Promise<UpdateStatus>; me?: { status: number; body: unknown } } = {}) {
  updates.catch(() => {});
  vi.spyOn(api, "sessions").mockResolvedValue([]);
  vi.spyOn(api, "aliases").mockResolvedValue([]);
  vi.spyOn(api, "spend").mockImplementation(() => Promise.resolve(spend));
  vi.spyOn(api, "updates").mockImplementation(() => updates);
  vi.spyOn(api, "tasks").mockResolvedValue({ tasks: Array.from({ length: waiting }, (_, n) => ({ id: `t${n}`, sessionId: `s${n}` }) as TaskView), available: true });
  // Who's signed in, and anything a lazily loaded section asks for.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (String(url).startsWith("/api/me") ? new Response(JSON.stringify(me.body), { status: me.status }) : new Response("{}", { status: 404 }))),
  );
}

const go = (path: string) => act(() => navigate(path));
const bar = () => document.querySelector<HTMLElement>('[data-slot="app-frame-top-bar"]')!;
const sections = () => screen.getByRole("navigation", { name: "Sections" });
const current = () => within(sections()).queryAllByRole("link", { current: "page" }).map((tab) => tab.getAttribute("aria-label"));
/** The bar draws its create button twice, a word and an icon, and its own CSS shows one. Without CSS both are here. */
const createButton = () => within(bar()).getAllByRole("button", { name: /^New (chat|doc|task)$/ })[0]!;

// jsdom doesn't lay anything out, so it has no scrolling into view. Settings scrolls to the section its address names.
Element.prototype.scrollIntoView ??= () => {};

beforeEach(() => {
  localStorage.clear();
  resetConnection();
  window.history.replaceState(null, "", "/");
  setViewport(1440, 900);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the frame", () => {
  it.each([
    ["ultrawide", 5120, 2160],
    ["laptop", 1440, 900],
    ["iPad", 1180, 820],
    ["iPad in portrait", 820, 1180],
    ["phone", 390, 844],
  ])("shows the conversation alone on a %s, with nothing to resize", async (_, width, height) => {
    serve();
    setViewport(width, height);
    render(<Shell />);
    // Once the app has loaded: until then the page shows its head and skeleton rows (States 04).
    await screen.findByRole("textbox", { name: "Message" });
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Conversation"]);
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("says who's signed in, in Settings (not at the foot of the chat list)", async () => {
    serve();
    window.history.replaceState(null, "", "/settings");
    render(<Shell />);
    expect((await screen.findAllByText(/sean@example\.com/)).length).toBeGreaterThan(0);
  });

  it("says when nobody is signed in, in Settings", async () => {
    serve({ me: { status: 401, body: {} } });
    window.history.replaceState(null, "", "/settings");
    render(<Shell />);
    expect((await screen.findAllByText(/Not signed in/)).length).toBeGreaterThan(0);
  });
});

describe("the top bar's sections", () => {
  it("are three links in a nav named Sections, in the design's order, with the one showing marked", async () => {
    serve();
    render(<Shell />);
    expect(sections().closest('[data-slot="app-frame-top-bar"]')).not.toBeNull();
    const tabs = within(sections()).getAllByRole("link").map((tab) => [tab.getAttribute("aria-label"), tab.getAttribute("href")]);
    // Chat goes to the chat last open (Warpcore 3): with no chats yet that is the new chat, or the newest.
    expect(tabs.map(([name]) => name)).toEqual(["Chat", "Docs", "Tasks"]);
    expect(tabs[0]![1]).toMatch(/^\/(new)?$/);
    expect(tabs.slice(1)).toEqual([
      ["Docs", "/docs"],
      ["Tasks", "/tasks"],
    ]);
    expect(current()).toEqual(["Chat"]);
    await screen.findByRole("textbox", { name: "Message" });
  });

  it("follow the address, and show none on Search, Spend and Settings", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    for (const [path, tab] of [
      ["/docs", "Docs"],
      ["/tasks", "Tasks"],
      ["/tasks/11111111-1111-4111-8111-111111111111", "Tasks"],
      ["/new", "Chat"],
    ] as const) {
      go(path);
      expect(current()).toEqual([tab]);
    }
    for (const path of ["/search", "/search?q=opaque&in=docs", "/spend", "/settings", "/settings/models"]) {
      go(path);
      expect(current()).toEqual([]);
    }
  });

  it("go where they say on a plain click, without loading the page again", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    fireEvent.click(within(sections()).getByRole("link", { name: "Tasks" }));
    expect(window.location.pathname).toBe("/tasks");
    expect(current()).toEqual(["Tasks"]);
    fireEvent.click(within(sections()).getByRole("link", { name: "Chat" }));
    await waitFor(() => expect(window.location.pathname).toBe("/new"));
    // On Chat already: its tab doesn't go anywhere else.
    fireEvent.click(within(sections()).getByRole("link", { name: "Chat" }));
    expect(window.location.pathname).toBe("/new");
  });

  it("move with the arrow keys, Home and End", async () => {
    serve();
    render(<Shell />);
    const [chat, docs, tasks] = within(sections()).getAllByRole("link") as [HTMLElement, HTMLElement, HTMLElement];
    chat.focus();
    fireEvent.keyDown(chat, { key: "ArrowRight" });
    expect(docs).toHaveFocus();
    fireEvent.keyDown(docs, { key: "End" });
    expect(tasks).toHaveFocus();
    fireEvent.keyDown(tasks, { key: "ArrowRight" });
    expect(chat).toHaveFocus();
    fireEvent.keyDown(chat, { key: "ArrowLeft" });
    expect(tasks).toHaveFocus();
    fireEvent.keyDown(tasks, { key: "Home" });
    expect(chat).toHaveFocus();
    await screen.findByRole("textbox", { name: "Message" });
  });

  it("say how many tasks need you, in the Tasks tab's name and in the needs-you tone", async () => {
    serve({ waiting: 2 });
    render(<Shell />);
    const tasks = await within(sections()).findByRole("link", { name: "Tasks, 2 need you" });
    // A square, not the drawn count: a number inside the link is text its name would have to repeat (see shell.tsx).
    const mark = tasks.querySelector('[data-slot="nav-mark"]')!;
    expect(mark).toHaveAttribute("data-kind", "square");
    expect(mark).toHaveAttribute("data-tone", "needs-you");
    expect(within(sections()).getByRole("link", { name: "Docs" }).querySelector('[data-slot="nav-mark"]')).toBeNull();
  });

  it("say it of one task in the singular, and nothing when none do", async () => {
    serve({ waiting: 1 });
    render(<Shell />);
    expect(await within(sections()).findByRole("link", { name: "Tasks, 1 needs you" })).toBeInTheDocument();
    cleanup();
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    expect(within(sections()).getByRole("link", { name: "Tasks" }).querySelector('[data-slot="nav-mark"]')).toBeNull();
  });
});

describe("the spend status", () => {
  const status = () => bar().querySelector<HTMLElement>('[data-slot="status-item"]');

  it("is empty until the server has answered, then a link to Spend with today against the cap", async () => {
    let answer!: (spend: Spend) => void;
    serve({ spend: new Promise<Spend>((resolve) => (answer = resolve)) });
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    expect(status()).toBeNull();
    await act(async () => answer(spendOf()));
    const link = within(bar()).getByRole("link", { name: "Spend // $3.40 of $10.00" });
    expect(link).toHaveAttribute("href", "/spend");
    expect(status()).toHaveAttribute("data-tone", "neutral");
    // The form the bar falls back to when it's out of room.
    expect(status()!.querySelector('[data-slot="status-item-short"]')).toHaveTextContent("$3.40");
  });

  it("carries the warning mark near the cap, and turns critical when paid models are paused", async () => {
    serve();
    render(<Shell />);
    await within(bar()).findByRole("link", { name: "Spend // $3.40 of $10.00" });
    expect(status()!.querySelector('[data-slot="status-item-glyph"]')).toBeNull();
    cleanup();
    serve({ spend: spendOf({ todayUsd: 8.2, warning: true, state: "warning" }) });
    render(<Shell />);
    // Words beside the mark (Warpcore 2): this is money, and a quiet mark alone is easy to miss.
    expect(await within(bar()).findByRole("link", { name: "Spend // near cap // $8.20 of $10.00" })).toBeInTheDocument();
    expect(status()!.querySelector('[data-slot="status-item-glyph"] [data-icon-name="warning--alt"]')).not.toBeNull();
    expect(status()).toHaveAttribute("data-tone", "neutral");
    cleanup();
    serve({ spend: spendOf({ todayUsd: 10, warning: true, state: "paused" }) });
    render(<Shell />);
    expect(await within(bar()).findByRole("link", { name: "Spend // paused // $10.00 of $10.00" })).toBeInTheDocument();
    expect(status()).toHaveAttribute("data-tone", "critical");
    expect(status()!.querySelector('[data-slot="status-item-glyph"] [data-icon-name="warning--alt"]')).not.toBeNull();
  });

  it("opens Spend, and is marked as the place showing there", async () => {
    serve();
    render(<Shell />);
    fireEvent.click(await within(bar()).findByRole("link", { name: /^Spend/ }));
    expect(window.location.pathname).toBe("/spend");
    expect(status()).toHaveAttribute("aria-current", "page");
    go("/tasks");
    expect(status()).not.toHaveAttribute("aria-current");
  });
});

describe("the create button", () => {
  it("names what the section makes, and a chat everywhere else", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    for (const [path, name] of [
      ["/new", "New chat"],
      ["/docs", "New doc"],
      ["/tasks", "New task"],
      ["/spend", "New chat"],
      ["/settings", "New chat"],
    ] as const) {
      go(path);
      expect(createButton()).toHaveAccessibleName(name);
    }
  });

  it("starts a chat at /new", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    go("/settings");
    fireEvent.click(createButton());
    expect(window.location.pathname).toBe("/new");
    expect(await screen.findByRole("textbox", { name: "Message" })).toBeInTheDocument();
  });

  it("opens the New task and New doc forms over the section, as layers that add no step to go back through", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    for (const [path, name] of [
      ["/tasks", "New task"],
      ["/docs", "New doc"],
    ] as const) {
      go(path);
      const steps = window.history.length;
      fireEvent.click(createButton());
      const form = await screen.findByRole("dialog", { name }, { timeout: 5000 });
      expect(window.location.pathname).toBe(path);
      expect(window.history.length).toBe(steps);
      // With no chat to put it in, the form starts on a new one.
      expect(within(form).getByRole("button", { name: "Chat New chat" })).toBeInTheDocument();
      fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name })).toBeNull());
    }
  });
});

describe("the Search button", () => {
  it("sits between the create button and Settings, opens Search, and is the place showing there", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    const search = within(bar()).getByRole("button", { name: "Search" });
    const settings = within(bar()).getByRole("button", { name: "Settings" });
    expect(createButton().compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(search.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(search).not.toHaveAttribute("aria-current");
    fireEvent.click(search);
    expect(window.location.pathname).toBe("/search");
    expect(within(bar()).getByRole("button", { name: "Search" })).toHaveAttribute("aria-current", "page");
    expect(current()).toEqual([]);
    expect(await screen.findByRole("searchbox", { name: "Search tasks, docs, chats" })).toHaveFocus();
    // On Search the create button makes a chat.
    expect(createButton()).toHaveAccessibleName("New chat");
  });
});

describe("the Settings button", () => {
  const settings = () => within(bar()).getByRole("button", { name: /^Settings/ });

  it("opens Settings, and is the place showing on every settings address, never the primary", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    expect(settings()).not.toHaveAttribute("aria-current");
    fireEvent.click(settings());
    expect(window.location.pathname).toBe("/settings");
    expect(settings()).toHaveAttribute("aria-current", "page");
    expect(settings()).toHaveAttribute("data-kind", "neutral");
    go("/settings/about");
    expect(settings()).toHaveAttribute("aria-current", "page");
    go("/spend");
    expect(settings()).not.toHaveAttribute("aria-current");
  });

  it("carries the update mark while the server has an update on offer", async () => {
    serve({ updates: Promise.resolve(UPDATE) });
    render(<Shell />);
    const button = await within(bar()).findByRole("button", { name: "Settings, update ready" });
    expect(button.querySelector('[data-slot="nav-mark"]')).toHaveAttribute("data-kind", "square");
  });

  it("carries none for someone who isn't an owner, whom the server answers 404", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    await waitFor(() => expect(api.updates).toHaveBeenCalled());
    expect(settings()).toHaveAccessibleName("Settings");
    expect(settings().querySelector('[data-slot="nav-mark"]')).toBeNull();
  });

  it("looks for a server update once at the start, and again when the window comes back into view", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      serve();
      render(<Shell />);
      await screen.findByRole("textbox", { name: "Message" });
      expect(api.updates).toHaveBeenCalledTimes(1);
      vi.setSystemTime(Date.now() + 60_000);
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(api.updates).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("keys", () => {
  it("Ctrl or Cmd + comma opens Settings from anywhere", async () => {
    serve();
    render(<Shell />);
    const box = await screen.findByRole("textbox", { name: "Message" });
    box.focus();
    fireEvent.keyDown(box, { key: ",", ctrlKey: true });
    expect(window.location.pathname).toBe("/settings");
    go("/tasks");
    fireEvent.keyDown(document.body, { key: ",", metaKey: true });
    expect(window.location.pathname).toBe("/settings");
  });

  it("Ctrl or Cmd + backslash hides the chat list and shows it again", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    expect(screen.getByRole("complementary", { name: "Conversation list" })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "\\", ctrlKey: true });
    expect(screen.queryByRole("complementary", { name: "Conversation list" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "\\", metaKey: true });
    expect(screen.getByRole("complementary", { name: "Conversation list" })).toBeInTheDocument();
  });

  it("at medium width, where the list is a screen of its own, it opens /chats and goes back", async () => {
    serve();
    setViewport(820, 1180);
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    expect(screen.queryByRole("complementary", { name: "Conversation list" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "\\", ctrlKey: true });
    expect(window.location.pathname).toBe("/chats");
    expect(screen.getByRole("region", { name: "Chats" })).toBeInTheDocument();
    // The pushed screen's way back is in the bar.
    expect(within(bar()).getByRole("button", { name: "Back" })).toBeInTheDocument();
  });
});

describe("keys for Search and the two layers", () => {
  it("/ goes to Search, and from Search puts the caret back in its field", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    go("/tasks");
    fireEvent.keyDown(document.body, { key: "/" });
    expect(window.location.pathname).toBe("/search");
    const field = await screen.findByRole("searchbox", { name: "Search tasks, docs, chats" });
    act(() => screen.getByRole("radio", { name: "Chats" }).focus());
    fireEvent.keyDown(document.activeElement!, { key: "/" });
    expect(field).toHaveFocus();
    expect(window.location.pathname).toBe("/search");
  });

  // First of the tests that open the menu: only its first opening has to wait for it to load.
  it("keys typed while the command menu is on its way go nowhere, not to the page behind", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    expect(screen.queryByRole("dialog", { name: "Commands" })).toBeNull();
    // fireEvent answers false when the key was taken.
    expect(fireEvent.keyDown(document.body, { key: "y" })).toBe(false);
    expect(await screen.findByRole("dialog", { name: "Commands" })).toBeInTheDocument();
    // Once it's there, keys are its own again.
    expect(fireEvent.keyDown(document.body, { key: "y" })).toBe(true);
  });

  it("Ctrl or Cmd + K opens the command menu, and the same keys close it", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    expect(await screen.findByRole("dialog", { name: "Commands" })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Commands" })).toBeNull());
  });

  it("? opens the keys list", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    go("/tasks");
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("a phone has neither layer", async () => {
    serve();
    setViewport(390, 844);
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("old addresses", () => {
  it.each([
    ["/library", "", "/docs", ""],
    ["/settings/updates", "", "/settings/about", ""],
    // The sign-in's answer is taken out of the address and kept for the models section to say.
    ["/new", "?settings=providers&signin=connected", "/settings/models", ""],
    ["/settings/models", "?signin=failed", "/settings/models", ""],
  ])("%s%s opens %s%s", async (path, search, toPath, toSearch) => {
    serve();
    window.history.replaceState(null, "", `${path}${search}`);
    const before = window.history.length;
    render(<Shell />);
    expect(window.location.pathname).toBe(toPath);
    expect(window.location.search).toBe(toSearch);
    // In place: Back doesn't land on the old address again.
    expect(window.history.length).toBe(before);
    await waitFor(() => expect(api.sessions).toHaveBeenCalled());
  });
});

describe("on a phone", () => {
  it("keeps the sections in the bottom row as links, with the one showing marked, and Settings in the top row", async () => {
    serve({ waiting: 2 });
    setViewport(390, 844);
    render(<Shell />);
    expect(document.querySelector('[data-slot="app-frame-top-bar"]')).toBeNull();
    expect(sections().closest('[data-slot="app-frame-bottom-row"]')).not.toBeNull();
    expect(within(sections()).getAllByRole("link").map((b) => b.getAttribute("aria-label")?.split(",")[0])).toEqual(["Chat", "Docs", "Tasks"]);
    expect(within(sections()).getByRole("link", { name: "Chat" })).toHaveAttribute("aria-current", "page");
    expect(await within(sections()).findByRole("link", { name: "Tasks, 2 need you" })).toBeInTheDocument();
    fireEvent.click(within(sections()).getByRole("link", { name: "Docs" }));
    expect(window.location.pathname).toBe("/docs");
    expect(within(sections()).getByRole("link", { name: "Docs" })).toHaveAttribute("aria-current", "page");
    // Settings is a pushed screen there: a way back, and no tab rows.
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(window.location.pathname).toBe("/settings");
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    await waitFor(() => expect(window.location.pathname).toBe("/docs"));
  });

  it("has Search at the start of the bottom row, marked while it's the place showing, with no section marked", async () => {
    serve();
    setViewport(390, 844);
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    const row = document.querySelector<HTMLElement>('[data-slot="app-frame-bottom-row"]')!;
    const search = within(row).getByRole("button", { name: "Search" });
    expect(search.compareDocumentPosition(sections()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(search);
    expect(window.location.pathname).toBe("/search");
    expect(within(row).getByRole("button", { name: "Search" })).toHaveAttribute("aria-current", "page");
    expect(within(sections()).queryAllByRole("link", { current: "page" })).toEqual([]);
  });

  it("ends the bottom row with create, which names what the section makes, opens a menu, and holds nothing else primary", async () => {
    serve();
    setViewport(390, 844);
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    const row = () => document.querySelector<HTMLElement>('[data-slot="app-frame-bottom-row"]')!;
    const make = within(row()).getByRole("button", { name: "New chat" });
    expect(make).toHaveAttribute("aria-haspopup", "menu");
    expect(row().querySelectorAll('[data-kind="primary"]')).toHaveLength(1);
    await go("/tasks");
    expect(within(row()).getByRole("button", { name: "New task" })).toBeInTheDocument();
    await go("/settings");
    expect(document.querySelector('[data-slot="app-frame-bottom-row"]')).toBeNull();
  });
});

describe("the states that close the whole app (Warpcore U-26)", () => {
  it("signed out: the focus frame, the lockup at its top, and one primary, Sign in", async () => {
    serve();
    vi.spyOn(api, "sessions").mockRejectedValue(new ApiFailure(401, "Sign in."));
    render(<Shell />);
    const frame = await screen.findByRole("main", { name: "Sign in" });
    expect(within(frame).getByText("Sign in to Warpcore.")).toBeInTheDocument();
    expect(within(frame).getAllByRole("button").map((b) => b.textContent)).toEqual(["Sign in"]);
    expect(bar()).toBeNull();
  });

  it("nothing could load: the focus frame with Try again", async () => {
    serve();
    vi.spyOn(api, "sessions").mockRejectedValue(new ApiFailure(500, "Broken."));
    render(<Shell />);
    const frame = await screen.findByRole("main", { name: "Can't reach Warpcore" });
    expect(within(frame).getByText("Can't reach Warpcore.")).toBeInTheDocument();
    expect(within(frame).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("the first run asks for a model only of someone who can connect one, and Not now is kept", async () => {
    serve();
    vi.spyOn(api, "providers").mockResolvedValue({ providers: [], hidden: [], canEdit: true });
    const { unmount } = render(<Shell />);
    const frame = await screen.findByRole("main", { name: "Welcome" });
    fireEvent.click(within(frame).getByRole("button", { name: "Not now" }));
    expect(await screen.findByRole("textbox", { name: "Message" })).toBeInTheDocument();
    unmount();
    render(<Shell />);
    expect(await screen.findByRole("textbox", { name: "Message" })).toBeInTheDocument();
    expect(screen.queryByRole("main", { name: "Welcome" })).toBeNull();
  });

  it("someone who can't connect a model goes straight in", async () => {
    serve();
    vi.spyOn(api, "providers").mockResolvedValue({ providers: [], hidden: [], canEdit: false });
    render(<Shell />);
    expect(await screen.findByRole("textbox", { name: "Message" })).toBeInTheDocument();
    expect(screen.queryByRole("main", { name: "Welcome" })).toBeNull();
  });
});

describe("offline (Warpcore U-01, U-04)", () => {
  it("is the top bar's status, not a link, said once, and coming back is said too", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    act(() => reportDown());
    // jsdom has no layout: the bar's status is in the page; its words are the status's own.
    await waitFor(() => expect(within(bar()).getByText("Offline")).toBeInTheDocument());
    expect(within(bar()).queryByRole("link", { name: /Offline/ })).toBeNull();
    act(() => reportUp());
    expect(await screen.findByText("Back online.")).toBeInTheDocument();
  });
});
