import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Session, Spend, TaskView, UpdateStatus } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { reportDown, reportUp, resetConnection } from "../chat/connection";
import { notesPath } from "../chat/route";
import { navigate } from "./navigation";
import { tasksChanged } from "../tasks/tasks-state";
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
function serve({ sessions = [] as Session[], spend = spendOf(), waiting = 0, updates = Promise.reject<UpdateStatus>(NOT_AN_OWNER), me = { status: 200, body: { identity: { email: "sean@example.com", sub: "u1" } } } }: { sessions?: Session[]; spend?: Spend | Promise<Spend>; waiting?: number; updates?: Promise<UpdateStatus>; me?: { status: number; body: unknown } } = {}) {
  updates.catch(() => {});
  vi.spyOn(api, "sessions").mockResolvedValue(sessions);
  vi.spyOn(api, "aliases").mockResolvedValue({ aliases: [] });
  vi.spyOn(api, "spend").mockImplementation(() => Promise.resolve(spend));
  vi.spyOn(api, "updates").mockImplementation(() => updates);
  vi.spyOn(api, "tasks").mockResolvedValue({ tasks: Array.from({ length: waiting }, (_, n) => ({ id: `t${n}`, sessionId: `s${n}`, title: `Task ${n}`, state: "needs_you", updatedAt: NOW }) as TaskView), available: true });
  // Who's signed in, and anything a lazily loaded section asks for.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (String(url).startsWith("/api/me") ? new Response(JSON.stringify(me.body), { status: me.status }) : new Response("{}", { status: 404 }))),
  );
}

const go = (path: string) => act(() => navigate(path));
const places = () => screen.getByRole("navigation", { name: "Places" });
/** The sidebar's rows that are the place showing, by name. The foot's Spend is a fact, not a place among them. */
const current = () =>
  within(places())
    .queryAllByRole("link", { current: "page" })
    .filter((link) => !link.closest('[data-slot="sidebar-foot"]'))
    .map((link) => link.textContent?.replace(/\/$/, "").trim());
const createButton = () => within(places()).getByRole("button", { name: /^New (chat|doc|task)$/ });
const settings = () => within(places()).getByRole("button", { name: /^Settings/ });
const titleRow = () => document.querySelector<HTMLElement>('[data-slot="title-row"]')!;
const NOW = new Date(0).toISOString();
const sessionOf = (id: string, title: string) =>
  ({ id, title, projectTag: null, projectId: null, kind: "conversation", movedToId: null, repo: null, namedBy: "person", partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW, pinnedAt: null, archivedAt: null, replyState: null, needsYou: false }) as Session;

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
    // The frame's own panes: regions inside the conversation (Home's groups) are its content.
    const panes = screen.getAllByRole("region").filter((r) => !r.parentElement?.closest("section[aria-label]"));
    expect(panes.map((r) => r.getAttribute("aria-label"))).toEqual(["Conversation"]);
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

describe("the sidebar (T1.11)", () => {
  it("replaces the top tabs: New, Search, Home and Docs, the conversations, and the foot", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    expect(document.querySelector('[data-slot="app-frame-top-bar"]')).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    const nav = places();
    expect(nav).toHaveAttribute("data-flush");
    // Home holds the board (TH.4), so Board is no place of its own.
    expect(within(nav).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(within(nav).queryByRole("link", { name: "Board" })).toBeNull();
    expect(within(nav).getByRole("link", { name: "Library" })).toHaveAttribute("href", "/docs");
    // No Chats row: Recents ends with All chats (page review decision 9).
    expect(within(nav).queryByRole("link", { name: "Chats" })).toBeNull();
    expect(within(nav).getByRole("link", { name: "All chats" })).toHaveAttribute("href", "/chats");
    // Projects end with New project, and Recents folds from its heading (TH.2).
    expect(within(nav).getAllByRole("button", { name: "New project" })).toHaveLength(2);
    expect(within(nav).getByRole("button", { name: "Recents" })).toHaveAttribute("aria-expanded", "true");
  });

  it("marks the place showing, and none on Spend and Settings", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    for (const [path, name] of [
      ["/docs", "Library"],
      ["/", "Home"],
      ["/tasks", "Home"],
      ["/tasks/11111111-1111-4111-8111-111111111111", "Home"],
      ["/search", "Search"],
      ["/chats", "All chats"],
    ] as const) {
      go(path);
      expect(current()).toEqual([name]);
    }
    for (const path of ["/spend", "/settings", "/settings/models"]) {
      go(path);
      expect(current()).toEqual([]);
    }
  });

  it("says how many tasks need you on Home, in its name and with the needs-you dot", async () => {
    serve({ waiting: 2 });
    render(<Shell />);
    const tasks = await within(places()).findByRole("link", { name: "Home, 2 need you" });
    expect(tasks.querySelector('[data-slot="status-dot"]')).toHaveAttribute("data-kind", "needs-you");
    cleanup();
    serve({ waiting: 1 });
    render(<Shell />);
    expect(await within(places()).findByRole("link", { name: "Home, 1 needs you" })).toBeInTheDocument();
  });

  it("counts failed work with what needs you, as Home's Needs you group does, and drops it once it's deleted", async () => {
    serve();
    const work = (id: string, state: string) => ({ id, sessionId: `s-${id}`, title: id, state, updatedAt: NOW }) as TaskView;
    let all = [work("asks", "needs_you"), work("broke", "failed"), work("finished", "done")];
    vi.spyOn(api, "tasks").mockImplementation(async (filter) => ({ tasks: all.filter((t) => !filter?.state || t.state === filter.state), available: true }));
    render(<Shell />);
    expect(await within(places()).findByRole("link", { name: "Home, 2 need you" })).toBeInTheDocument();
    all = all.filter((t) => t.id !== "broke");
    act(() => tasksChanged("s-broke"));
    expect(await within(places()).findByRole("link", { name: "Home, 1 needs you" })).toBeInTheDocument();
  });

  // Many steps in one test: about 1.7 s locally and 5.1 s on a CI runner, so it gets 15 s, not the 5 s default.
  it("a project's row menu renames it, picks its icon and colour, and makes it inactive with Undo, and asks before deleting it (TH.3)", async () => {
    serve();
    const harbour = { id: "33333333-3333-4333-8333-333333333333", name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false, icon: null, swatch: null };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = String(url);
        if (path.startsWith("/api/me")) return new Response(JSON.stringify({ identity: { email: "sean@example.com", sub: "u1" } }));
        if (path.startsWith("/api/projects")) return new Response(JSON.stringify({ projects: [harbour] }));
        return new Response("{}", { status: 404 });
      }),
    );
    const update = vi.spyOn(api, "updateProject").mockResolvedValue(harbour as never);
    render(<Shell />);
    const menu = () => within(places()).getByRole("button", { name: "More actions for Harbour" });
    await waitFor(() => expect(menu()).toBeInTheDocument());

    fireEvent.click(menu());
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Rename/ }));
    expect(await screen.findByRole("dialog", { name: "Rename project" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(menu());
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Icon and color/ }));
    expect(await screen.findByRole("dialog", { name: "Icon and color" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(menu());
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Make inactive/ }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(harbour.id, { archived: true }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(harbour.id, { archived: false }));

    fireEvent.click(menu());
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Delete/ }));
    expect(await screen.findByRole("dialog", { name: "Delete Harbour?" })).toBeInTheDocument();
  }, 15_000);

  it("pins a project to the top and marks it unread, which opening it clears (TH.3)", async () => {
    serve();
    const project = (id: string, name: string, extra = {}) => ({ id, name, folder: name.toLowerCase(), unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false, icon: null, swatch: null, ...extra });
    const harbour = project("33333333-3333-4333-8333-333333333333", "Harbour", { updatedAt: "2026-11-26T11:00:00.000Z" });
    const quay = project("44444444-4444-4444-8444-444444444444", "Quay", { pinned: true, unread: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = String(url);
        if (path.startsWith("/api/me")) return new Response(JSON.stringify({ identity: { email: "sean@example.com", sub: "u1" } }));
        if (path.startsWith("/api/projects")) return new Response(JSON.stringify({ projects: [harbour, quay] }));
        return new Response("{}", { status: 404 });
      }),
    );
    const update = vi.spyOn(api, "updateProject").mockResolvedValue(harbour as never);
    render(<Shell />);
    // Pinned first, though Harbour moved more lately; its unread mark joins its name.
    await waitFor(() => expect(within(places()).getByRole("link", { name: /^Quay/ })).toBeInTheDocument());
    const names = within(places()).getAllByRole("link").map((a) => a.textContent ?? "");
    expect(names.findIndex((n) => n.startsWith("Quay"))).toBeLessThan(names.findIndex((n) => n.startsWith("Harbour")));
    expect(within(places()).getByRole("link", { name: /^Quay.*unread/ })).toBeInTheDocument();

    fireEvent.click(within(places()).getByRole("button", { name: "More actions for Harbour" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Pin/ }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(harbour.id, { pinned: true }));
    fireEvent.click(within(places()).getByRole("button", { name: "More actions for Harbour" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Mark as unread/ }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(harbour.id, { unread: true }));

    fireEvent.click(within(places()).getByRole("button", { name: "More actions for Quay" }));
    expect(await screen.findByRole("menuitem", { name: /^Unpin/ })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /^Mark as unread/ })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    go(notesPath(quay.id));
    await waitFor(() => expect(update).toHaveBeenCalledWith(quay.id, { unread: false }));
  });

  it("marks a project whose task waits on the person, and its card says what runs and waits there (pi-desktop idea 7)", async () => {
    serve();
    const harbourId = "33333333-3333-4333-8333-333333333333";
    const harbour = { id: harbourId, name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false, icon: null, swatch: null };
    vi.spyOn(api, "tasks").mockImplementation(async (query) => {
      const state = (query as { state?: string } | undefined)?.state;
      if (state === "needs_you") return { tasks: [{ id: "t1", title: "Add the gauge", sessionId: "s1", projectId: harbourId, state: "needs_you" } as TaskView], available: true };
      if (state === "working") return { tasks: [{ id: "t2", title: "Chart it", sessionId: "s2", projectId: harbourId, state: "working", stopping: false } as TaskView], available: true };
      return { tasks: [], available: true };
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = String(url);
        if (path.startsWith("/api/me")) return new Response(JSON.stringify({ identity: { email: "sean@example.com", sub: "u1" } }));
        if (path.startsWith("/api/projects")) return new Response(JSON.stringify({ projects: [harbour] }));
        return new Response("{}", { status: 404 });
      }),
    );
    render(<Shell />);
    // What needs the person comes first; what works there is said too.
    const row = await within(places()).findByRole("link", { name: "Harbour, 1 ready for you, Working" });
    expect([...row.querySelectorAll('[data-slot="status-dot"]')].map((it) => it.getAttribute("data-kind"))).toEqual(["needs-you", "working"]);
    fireEvent.pointerEnter(row, { pointerType: "mouse" });
    fireEvent.mouseEnter(row);
    fireEvent.mouseMove(row);
    expect(await screen.findByRole("link", { name: "Look: Add the gauge" })).toHaveAttribute("href", "/c/s1?beside=task:t1");
  });

  it("Recents folds from its heading, and stays folded on this device", async () => {
    serve({ sessions: [sessionOf("11111111-1111-4111-8111-111111111111", "Planning the shell")] });
    render(<Shell />);
    await within(places()).findByRole("link", { name: "Planning the shell" });
    fireEvent.click(within(places()).getByRole("button", { name: "Recents" }));
    expect(within(places()).queryByRole("link", { name: "Planning the shell" })).toBeNull();
    expect(localStorage.getItem("warpcore.recentsOpen")).toBe("0");
    localStorage.removeItem("warpcore.recentsOpen");
  });

  it("lists the newest conversations, the open one marked", async () => {
    serve({ sessions: [sessionOf("11111111-1111-4111-8111-111111111111", "Planning the shell"), sessionOf("22222222-2222-4222-8222-222222222222", "Tile grout colors")] });
    render(<Shell />);
    const row = await within(places()).findByRole("link", { name: "Tile grout colors" });
    expect(row).toHaveAttribute("href", "/c/22222222-2222-4222-8222-222222222222");
    go("/c/22222222-2222-4222-8222-222222222222");
    expect(current()).toEqual(["Tile grout colors"]);
  });

  it("a thread in a project: its row is lit, the path starts with it, and Back names where the person came from", async () => {
    const id = "22222222-2222-4222-8222-222222222222";
    const harbour = { id: "33333333-3333-4333-8333-333333333333", name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false, icon: null, swatch: null };
    serve({ sessions: [{ ...sessionOf(id, "Tile grout colors"), projectId: harbour.id } as Session] });
    const rest = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).startsWith("/api/projects") ? new Response(JSON.stringify({ projects: [harbour] })) : rest(url))));
    render(<Shell />);
    await within(places()).findByRole("link", { name: "Harbour" });
    act(() => navigate(`/c/${id}`, { from: "Home" }));
    await waitFor(() => expect(within(titleRow()).getByRole("link", { name: "Harbour" })).toHaveAttribute("href", `/projects/${harbour.id}`));
    expect(current()).toEqual(["Harbour"]);
    fireEvent.click(within(titleRow()).getByRole("button", { name: "Back to Home" }));
    await waitFor(() => expect(current()).toEqual(["Home"]));
    go(`/c/${id}`);
    expect(within(titleRow()).queryByRole("button", { name: /^Back/ })).toBeNull();
  });

  it("a review of work asked for in a chat outside projects: the path says the chat, and its row is lit, not Home", async () => {
    const chat = "22222222-2222-4222-8222-222222222222";
    const work = "44444444-4444-4444-8444-444444444444";
    serve({ sessions: [sessionOf(chat, "Tile grout colors")] });
    vi.spyOn(api, "task").mockResolvedValue({ task: { id: work, sessionId: chat, projectId: "55555555-5555-4555-8555-555555555555", title: "Pick a grout", state: "done" } } as Awaited<ReturnType<typeof api.task>>);
    render(<Shell />);
    await within(places()).findByRole("link", { name: "Tile grout colors" });
    go(`/tasks/${work}/review`);
    await waitFor(() => expect(current()).toEqual(["Tile grout colors"]));
    expect(within(titleRow()).getByText("Tile grout colors")).toHaveAttribute("aria-current", "page");
    expect(within(titleRow()).getByRole("link", { name: "Work" })).toHaveAttribute("href", `/tasks/${work}`);
  });

  it("puts the title row over the place, with the place's name", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    go("/tasks");
    expect(within(titleRow()).getByText("Board")).toHaveAttribute("aria-current", "page");
    go("/settings/about");
    expect(titleRow()).toHaveAttribute("data-kind", "settings");
    expect(within(titleRow()).getByText("About")).toBeInTheDocument();
  });
});

describe("the sidebar's foot", () => {
  it("is who is signed in and today's spend, a link to Profile, marked while Profile shows", async () => {
    serve();
    render(<Shell />);
    const account = await within(places()).findByRole("link", { name: /Sean.*\$3\.40 today/ });
    expect(account).toHaveAttribute("href", "/settings/profile");
    expect(within(places()).getByText("Sean")).toBeInTheDocument();
    fireEvent.click(account);
    expect(window.location.pathname).toBe("/settings/profile");
    expect(within(places()).getByRole("link", { name: /Sean.*\$3\.40 today/ })).toHaveAttribute("aria-current", "page");
  });

  it("says when today's spend nears the cap, and when paid models are paused", async () => {
    serve({ spend: spendOf({ todayUsd: 8.2, warning: true, state: "warning" }) });
    render(<Shell />);
    expect(await within(places()).findByText("Near today's cap of $10.00")).toBeInTheDocument();
    cleanup();
    serve({ spend: spendOf({ todayUsd: 10, warning: true, state: "paused" }) });
    render(<Shell />);
    expect(await within(places()).findByText("Paid models paused")).toBeInTheDocument();
  });

  it("opens Settings, which is marked on every settings address", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    expect(settings()).not.toHaveAttribute("aria-current");
    fireEvent.click(settings());
    expect(window.location.pathname).toBe("/settings");
    expect(settings()).toHaveAttribute("aria-current", "page");
    go("/settings/about");
    expect(settings()).toHaveAttribute("aria-current", "page");
    go("/spend");
    expect(settings()).not.toHaveAttribute("aria-current");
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
      ["/tasks", "New chat"],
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

  it("Ctrl or Cmd + backslash hides the sidebar to its rail and brings it back, and that's kept", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    expect(places()).toHaveAttribute("data-state", "expanded");
    fireEvent.keyDown(document.body, { key: "\\", ctrlKey: true });
    expect(places()).toHaveAttribute("data-state", "rail");
    expect(localStorage.getItem("warpcore.sidebarCollapsed")).toBe("1");
    // The title row brings it back too.
    fireEvent.click(within(titleRow()).getByRole("button", { name: "Show sidebar" }));
    expect(places()).toHaveAttribute("data-state", "expanded");
    fireEvent.keyDown(document.body, { key: "\\", metaKey: true });
    fireEvent.keyDown(document.body, { key: "\\", metaKey: true });
    expect(places()).toHaveAttribute("data-state", "expanded");
    // The chat list is a screen of its own now: it never takes the key.
    expect(window.location.pathname).not.toBe("/chats");
  });
});

describe("keys for Search and the two layers", () => {
  // First of the tests that open the menu: only its first opening has to wait for it to load.
  it("keys typed while the command menu is on its way go nowhere, not to the page behind", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();
    // fireEvent answers false when the key was taken.
    expect(fireEvent.keyDown(document.body, { key: "y" })).toBe(false);
    expect(await screen.findByRole("dialog", { name: "Search" })).toBeInTheDocument();
    // Once it's there, keys are its own again.
    expect(fireEvent.keyDown(document.body, { key: "y" })).toBe(true);
  });

  it("/ opens the Search layer, and on the Search page puts the caret back in its field", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    go("/tasks");
    fireEvent.keyDown(document.body, { key: "/" });
    expect(await screen.findByRole("dialog", { name: "Search" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/tasks");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull());
    go("/search");
    const field = await screen.findByRole("searchbox", { name: "Search work, docs, chats" });
    act(() => screen.getByRole("radio", { name: "Chats" }).focus());
    fireEvent.keyDown(document.activeElement!, { key: "/" });
    expect(field).toHaveFocus();
    expect(window.location.pathname).toBe("/search");
  });

  it("Ctrl or Cmd + K opens the command menu, and the same keys close it", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    expect(await screen.findByRole("dialog", { name: "Search" })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull());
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

describe("Search", () => {
  it("opens from the sidebar as the Search layer, over the page, starting in its place", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    go("/tasks");
    fireEvent.click(within(places()).getByRole("link", { name: "Search" }));
    const layer = await screen.findByRole("dialog", { name: "Search" });
    expect(window.location.pathname).toBe("/tasks");
    expect(within(layer).getByRole("group", { name: "Searching in" })).toHaveTextContent("In Work");
  });

  it("the Search page still opens by its address, with its field", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    go("/search");
    expect(current()).toEqual(["Search"]);
    expect(await screen.findByRole("searchbox", { name: "Search work, docs, chats" })).toHaveFocus();
    // On Search the create button makes a chat.
    expect(createButton()).toHaveAccessibleName("New chat");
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
  const sections = () => screen.getByRole("navigation", { name: "Sections" });

  it("keeps the sections in the bottom row as links, with the one showing marked, and Settings in the top row", async () => {
    serve({ waiting: 2 });
    setViewport(390, 844);
    render(<Shell />);
    expect(document.querySelector('[data-slot="app-frame-top-bar"]')).toBeNull();
    expect(sections().closest('[data-slot="app-frame-bottom-row"]')).not.toBeNull();
    expect(within(sections()).getAllByRole("link").map((b) => b.getAttribute("aria-label")?.split(",")[0])).toEqual(["Home", "Chats", "Automations", "Projects"]);
    expect(await within(sections()).findByRole("link", { name: "Home, 2 need you" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(sections()).getByRole("link", { name: "Projects" }));
    expect(window.location.pathname).toBe("/projects");
    expect(within(sections()).getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
    // Settings is the avatar on Home's head only (page review: at most two actions in a head).
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
    fireEvent.click(within(sections()).getByRole("link", { name: /^Home/ }));
    // Settings is a pushed screen there: a way back, and no tab rows.
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    expect(window.location.pathname).toBe("/settings");
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    await waitFor(() => expect(window.location.pathname).toBe("/"));
  });

  it("has Search at the end of the bottom row, marked while it's the place showing, with no section marked", async () => {
    serve();
    setViewport(390, 844);
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    const row = document.querySelector<HTMLElement>('[data-slot="app-frame-bottom-row"]')!;
    const search = within(row).getByRole("button", { name: "Search" });
    expect(search.compareDocumentPosition(sections()) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    fireEvent.click(search);
    expect(window.location.pathname).toBe("/search");
    expect(within(row).getByRole("button", { name: "Search" })).toHaveAttribute("aria-current", "page");
    expect(within(sections()).queryAllByRole("link", { current: "page" })).toEqual([]);
  });

  it("has no create at its foot, and nothing primary there: nor on Board, where work comes from chats", async () => {
    serve();
    setViewport(390, 844);
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    const row = () => document.querySelector<HTMLElement>('[data-slot="app-frame-bottom-row"]')!;
    expect(within(row()).queryByRole("button", { name: /^New / })).toBeNull();
    expect(row().querySelectorAll('[data-kind="primary"]')).toHaveLength(0);
    await go("/tasks");
    await waitFor(() => expect(screen.queryByRole("button", { name: "New task" })).toBeNull());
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
    expect(within(frame).getByText("Sign in to Warpcore")).toBeInTheDocument();
    expect(within(frame).getAllByRole("button").map((b) => b.textContent)).toEqual(["Sign in"]);
    expect(screen.queryByRole("navigation", { name: "Places" })).toBeNull();
  });

  it("nothing could load: the focus frame with Try again", async () => {
    serve();
    vi.spyOn(api, "sessions").mockRejectedValue(new ApiFailure(500, "Broken."));
    render(<Shell />);
    const frame = await screen.findByRole("main", { name: "Can't reach Warpcore" });
    expect(within(frame).getByText("Can't reach Warpcore")).toBeInTheDocument();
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
  it("is the sidebar foot's status, said once, and coming back is said too", async () => {
    serve();
    render(<Shell />);
    await screen.findByRole("textbox", { name: "Message" });
    // Let the start's reads land first: each answer that comes back reports the app up.
    await act(() => new Promise((done) => setTimeout(done, 50)));
    act(() => reportDown());
    // Both while down, in one look: a late answer from the start's reads can report the app back up.
    await waitFor(() => {
      expect(within(places()).getByText("Offline")).toBeInTheDocument();
      expect(screen.getByText("You're offline. Your draft is kept.")).toBeInTheDocument();
    });
    act(() => reportUp());
    expect(await screen.findByText("Back online.")).toBeInTheDocument();
  });
});
