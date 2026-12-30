import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@warpcore/contracts";
import { CommandMenu } from "./command-menu";
import { ViewerProvider } from "./status";

const state = vi.hoisted(() => ({ sessions: [] as Session[], openCreate: vi.fn(), found: [] as { session: Session; snippet: string | null }[] }));
vi.mock("../chat/conversation-state", () => ({ useConversation: () => ({ sessions: state.sessions }) }));
// Search asks the server: here it finds nothing, so the rows are the commands'.
vi.mock("../chat/api", () => ({ api: { tasks: async () => ({ tasks: [] }), library: async () => [], search: async () => state.found } }));
vi.mock("./create", async (original) => ({ ...(await original<typeof import("./create")>()), useOpenCreate: () => state.openCreate }));

// cmdk scrolls the chosen row into view, which jsdom can't.
Element.prototype.scrollIntoView = () => {};

const HOUR = 3_600_000;
const chat = (n: number, title: string | null, over: Partial<Session> = {}): Session => ({
  id: `11111111-1111-4111-8111-0000000000${String(n).padStart(2, "0")}`,
  title,
  projectTag: null,
  projectId: null,
  kind: "conversation",
  namedBy: null,
  movedToId: null, repo: null,
  partition: "personal",
  lastSeq: 0,
  createdAt: new Date(Date.now() - 100 * HOUR).toISOString(),
  updatedAt: new Date(Date.now() - n * HOUR).toISOString(),
  pinnedAt: null,
  archivedAt: null,
  replyState: null,
  needsYou: false,
  ...over,
});

const props = () => ({ open: true, onOpenChange: vi.fn(), theme: "system" as const, onTheme: vi.fn(), onKeys: vi.fn() });
const menu = () => screen.getByRole("dialog", { name: "Search" });
const typing = () => within(menu()).getByRole("combobox");
const rows = () => within(menu()).getAllByRole("option").map((row) => row.textContent);
const groups = () => [...menu().querySelectorAll("[cmdk-group-heading]")].map((heading) => heading.textContent);
const pick = (name: string | RegExp) => fireEvent.click(within(menu()).getByRole("option", { name }));

beforeEach(() => {
  window.history.replaceState(null, "", "/tasks");
  state.sessions = [chat(1, "Ocean notes"), chat(2, "Recipes", { pinnedAt: new Date().toISOString() }), chat(3, null)];
  state.openCreate.mockReset();
  state.found = [];
});
afterEach(cleanup);

describe("the command menu", () => {
  it("leads with the recent chats and what to start, then where to go, the themes and help, and ends with the search", () => {
    render(<CommandMenu {...props()} />);
    expect(typing()).toBeInTheDocument();
    // The canvas's Search layer with nothing typed: Recent, then Do, then the places.
    expect(groups()).toEqual(["Recent", "Do", "Go to", "Theme", "Help", "Search"]);
    expect(rows()).toEqual([
      // Pinned first, then the newest.
      "Recipes",
      "Ocean notes",
      "Untitled chat",
      "New chat",
      "New doc",
      "Search page",
      "Home",
      "Chats",
      "Automations",
      "Library",
      "Spend",
      "Your notes",
      "SettingsCtrl ,",
      "Profile",
      "Providers",
      "Experts",
      "Integrations",
      "General",
      "Sync", "Past work",
      "About",
      "SystemCurrent",
      "Light",
      "Dark",
      "Help",
      "Keyboard shortcuts?",
      "Search everything for …",
    ]);
  });

  it("shows the pinned chats and the five newest until words are typed, then looks through every loaded chat", () => {
    state.sessions = [...Array.from({ length: 8 }, (_, n) => chat(n + 1, `Log ${n + 1}`)), chat(20, "Harbour plan", { pinnedAt: new Date().toISOString() }), chat(21, "Harbour survey")];
    render(<CommandMenu {...props()} />);
    const chats = (name: string) => within(within(menu()).getByRole("group", { name })).getAllByRole("option").map((row) => row.textContent);
    expect(chats("Recent")).toEqual(["Harbour plan", "Log 1", "Log 2", "Log 3", "Log 4", "Log 5"]);
    fireEvent.change(typing(), { target: { value: "harb" } });
    expect(chats("Chats")).toEqual(["Harbour plan", "Harbour survey"]);
  });

  it("narrows as words are typed, and always keeps the search as its last row", () => {
    render(<CommandMenu {...props()} />);
    fireEvent.change(typing(), { target: { value: "set" } });
    expect(rows()).toEqual(["SettingsCtrl ,", "Profile", "Providers", "Experts", "Integrations", "General", "Sync", "Past work", "About", 'Search everything for "set"', "Ask about this in a new chatCtrl ↵"]);
    fireEvent.change(typing(), { target: { value: "theme" } });
    expect(rows()).toEqual(["General", "Appearance", "SystemCurrent", "Light", "Dark", 'Search everything for "theme"', "Ask about this in a new chatCtrl ↵"]);
    fireEvent.change(typing(), { target: { value: "tides at night" } });
    expect(rows()).toEqual(['Search everything for "tides at night"', "Ask about this in a new chatCtrl ↵"]);
  });

  it("finds download sources on a server, and not on one computer, where nothing reads them", () => {
    const menuFor = (viewer: string) =>
      render(
        <ViewerProvider value={viewer}>
          <CommandMenu {...props()} />
        </ViewerProvider>,
      );
    const { unmount } = menuFor("ana@example.com");
    fireEvent.change(typing(), { target: { value: "registry" } });
    expect(rows()).toContain("Download sources");
    unmount();
    menuFor("ana@this-computer.local");
    fireEvent.change(typing(), { target: { value: "registry" } });
    expect(rows()).not.toContain("Download sources");
  });

  it("finds a single setting by its words, and opens its page asking for the row to be marked (pi-desktop)", async () => {
    const given = props();
    render(<CommandMenu {...given} />);
    fireEvent.change(typing(), { target: { value: "server updates" } });
    expect(rows()).toContain("Check for updates automatically");
    pick("Check for updates automatically");
    expect(window.location.pathname).toBe("/settings/about");
    expect(given.onOpenChange).toHaveBeenCalledWith(false);
    // The page marks the row once it's drawn, then lets it go.
    document.body.insertAdjacentHTML("beforeend", '<div data-slot="toggle-row" id="row">Check for updates automatically</div>');
    const { markPendingSetting } = await import("../settings/setting-rows");
    markPendingSetting();
    expect(document.getElementById("row")).toHaveAttribute("data-setting-highlight");
    document.getElementById("row")!.remove();
  });

  it("its last row opens Search with the words, and closes the menu", () => {
    const given = props();
    render(<CommandMenu {...given} />);
    fireEvent.change(typing(), { target: { value: " tides at night " } });
    pick(/^Search everything for/);
    expect(window.location.pathname + window.location.search).toBe("/search?q=tides+at+night");
    expect(given.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("with nothing typed, its last row opens Search", () => {
    render(<CommandMenu {...props()} />);
    pick("Search everything for …");
    expect(window.location.pathname + window.location.search).toBe("/search");
  });

  it.each([
    ["Library", "/docs"],
    ["Spend", "/spend"],
    ["Your notes", "/notes"],
    ["Providers", "/settings/models"],
    ["About", "/settings/about"],
    ["Recipes", "/c/11111111-1111-4111-8111-000000000002"],
  ])("%s goes to %s", (row, path) => {
    render(<CommandMenu {...props()} />);
    pick(row);
    expect(window.location.pathname).toBe(path);
  });

  it("starts a doc through its create form", () => {
    render(<CommandMenu {...props()} />);
    pick("New doc");
    expect(state.openCreate).toHaveBeenLastCalledWith("doc");
  });

  it("sets the theme as the stored choice, and marks the one in use", () => {
    const given = { ...props(), theme: "dark" as const };
    render(<CommandMenu {...given} />);
    expect(within(menu()).getByRole("option", { name: /^Dark/ })).toHaveAttribute("aria-current", "true");
    pick("Light");
    expect(given.onTheme).toHaveBeenCalledWith("light");
    expect(given.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("opens the list of keys", () => {
    const given = props();
    render(<CommandMenu {...given} />);
    pick(/^Keyboard shortcuts/);
    expect(given.onKeys).toHaveBeenCalledTimes(1);
  });
});

describe("G22: Help", () => {
  it("opens the help pages", () => {
    const heard = vi.fn();
    window.addEventListener("warpcore:open-help", heard);
    render(<CommandMenu {...props()} />);
    fireEvent.click(screen.getByRole("option", { name: "Help" }));
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener("warpcore:open-help", heard);
  });
});

describe("the Search layer", () => {
  const WARPCORE = "22222222-2222-4222-8222-000000000001";
  const scope = { kind: "project" as const, id: WARPCORE, name: "warpcore" };

  it("starts in its place, as a chip that widens to everywhere, and Backspace in an empty field does the same", () => {
    render(<CommandMenu {...props()} scope={scope} />);
    const chips = within(menu()).getByRole("group", { name: "Searching in" });
    expect(chips).toHaveTextContent("In warpcore");
    expect(typing()).toHaveAttribute("placeholder", "Search warpcore, or go anywhere");
    fireEvent.click(within(chips).getByRole("button", { name: "Search everywhere" }));
    expect(within(chips).getByRole("button", { name: "Search in warpcore again" })).toBeInTheDocument();
    fireEvent.click(within(chips).getByRole("button", { name: "Search in warpcore again" }));
    fireEvent.keyDown(typing(), { key: "Backspace" });
    expect(within(chips).getByRole("button", { name: "Search in warpcore again" })).toBeInTheDocument();
  });

  it("shows the best match, the rest of the place, then elsewhere, and what the words look for", async () => {
    state.found = [
      { session: chat(4, "Rollback plan", { projectId: WARPCORE }), snippet: null },
      { session: chat(5, "Rollback notes", { projectId: WARPCORE }), snippet: null },
      { session: chat(6, "Rollback at home"), snippet: null },
    ];
    render(<CommandMenu {...props()} scope={scope} />);
    fireEvent.change(typing(), { target: { value: "rollback chats" } });
    expect(await within(menu()).findByRole("group", { name: "Best match" })).toHaveTextContent("Rollback plan");
    expect(groups().slice(0, 3)).toEqual(["Best match", "Also in warpcore", "Elsewhere"]);
    expect(within(menu()).getByRole("group", { name: "Searching in" })).toHaveTextContent("Chats");
  });

  it("Ctrl + Enter asks about the words in a new chat, with what it found", async () => {
    state.found = [{ session: chat(4, "Rollback plan"), snippet: null }];
    const given = props();
    render(<CommandMenu {...given} />);
    fireEvent.change(typing(), { target: { value: "rollback" } });
    await within(menu()).findByRole("group", { name: "Best match" });
    fireEvent.keyDown(typing(), { key: "Enter", ctrlKey: true });
    expect(window.location.pathname).toBe("/new");
    expect(localStorage.getItem("warpcore.draft.new")).toContain("[Rollback plan](/c/");
    expect(given.onOpenChange).toHaveBeenCalledWith(false);
  });
});
