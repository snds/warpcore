import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryItem, SearchResult, Session, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { routeFor, type Route } from "../chat/route";
import { useRoute } from "../shell/navigation";
import { SearchPage } from "./search-page";
import { SEARCH_DELAY_MS } from "./use-search";

vi.mock("../chat/conversation-state", () => ({ useConversation: () => ({ sessions: [], unread: new Set(), live: null, changeSession: vi.fn(), deleteSession: vi.fn() }) }));
vi.mock("../tasks/tasks-state", () => ({ useNeedsYou: () => ({ sessions: null, count: 0, refresh: () => {} }) }));

const NOW = new Date().toISOString();
const chat = (n: number, title: string, over: Partial<Session> = {}): Session => ({ id: `11111111-1111-4111-8111-00000000000${n}`, title, projectTag: null, projectId: null, kind: "conversation", namedBy: null, movedToId: null, repo: null, partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW, pinnedAt: null, archivedAt: null, replyState: null, needsYou: false, ...over });
const found = (session: Session, snippet: string | null = null): SearchResult => ({ session, snippet });
const item = (n: number, title: string, kind: "canvas" | "note", snippet: string | null = null): LibraryItem => ({ id: `44444444-4444-4444-8444-00000000000${n}`, sessionId: chat(1, "Ocean notes").id, projectId: null, title, kind, createdAt: NOW, updatedAt: NOW, sessionTitle: "Ocean notes", snippet });
const task = (n: number, title: string, instructions = title) =>
  ({ id: `22222222-2222-4222-8222-00000000000${n}`, sessionId: chat(1, "x").id, sessionTitle: "Ocean notes", title, instructions, state: "done", stopping: false, progress: null, alias: "coding", gaming: null, elapsedMs: null, updatedAt: NOW }) as unknown as TaskView;

/** The server, as Search asks it. Each test changes only what it's about. */
function serve({ chats = [found(chat(1, "Ocean notes"), "how do tides work?")], canvases = [item(1, "The plan", "canvas", "Watch the tides.")], notes = [] as LibraryItem[], tasks = [task(1, "Chart the harbour", "read the tides table"), task(2, "Sort the recipes")] } = {}) {
  return {
    search: vi.spyOn(api, "search").mockResolvedValue(chats),
    library: vi.spyOn(api, "library").mockImplementation(({ kind }) => Promise.resolve(kind === "note" ? notes : canvases)),
    tasks: vi.spyOn(api, "tasks").mockResolvedValue({ tasks, available: true }),
    automations: vi.spyOn(api, "automations").mockResolvedValue([]),
  };
}

/** The page under the address, as the shell mounts it. */
function Page() {
  const route = useRoute();
  return route.kind === "search" ? <SearchPage route={route as Extract<Route, { kind: "search" }>} /> : <p>Left Search for {window.location.pathname}</p>;
}
const show = (address = "/search") => {
  window.history.replaceState(null, "", address);
  return render(<Page />);
};
const field = () => screen.getByRole("searchbox", { name: "Search tasks, docs, chats" });
const section = (name: string) => screen.queryByRole("region", { name });
const titles = (name: string) => within(section(name)!).getAllByRole("link").map((link) => link.textContent);
const chipText = (name: RegExp) => screen.getByRole("radio", { name }).textContent;

beforeEach(() => window.history.replaceState(null, "", "/search"));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Search", () => {
  it("starts with its field focused and the four chips, and asks for nothing", () => {
    const asked = serve();
    show();
    expect(field()).toHaveFocus();
    expect(screen.getAllByRole("radio").map((chip) => chip.textContent)).toEqual(["All", "Tasks", "Library", "Chats"]);
    expect(screen.getByRole("radio", { name: "All" })).toBeChecked();
    // Nothing asked yet: only the start's own groups (canvas Search, phone).
    expect(screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Do"]);
    expect(asked.search).not.toHaveBeenCalled();
    expect(asked.tasks).not.toHaveBeenCalled();
  });

  it("searches the words in the address at once, in four sections, with no counts on the chips (page review issue 3)", async () => {
    const asked = serve();
    show("/search?q=tides");
    expect(field()).toHaveValue("tides");
    await waitFor(() => expect(titles("Chats")).toEqual(["Ocean notes"]));
    expect(titles("Tasks")).toEqual(["Chart the harbour"]);
    expect(titles("Canvases")).toEqual(["The plan"]);
    expect(section("Notes")).toBeNull();
    expect(asked.search).toHaveBeenCalledWith("tides");
    expect(asked.library).toHaveBeenCalledWith({ q: "tides", kind: "canvas" });
    expect(asked.library).toHaveBeenCalledWith({ q: "tides", kind: "note" });
    expect(chipText(/^All/)).toBe("All");
    expect(chipText(/^Library/)).toBe("Library");
    // A screen reader still hears how many.
    expect(screen.getByRole("status")).toHaveTextContent("3 results");
    // What matched in a message or a doc's text is marked.
    expect([...document.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual(["tides", "tides"]);
  });

  it("asks 200 ms after the last key, writes the words into the address, and never asks for punctuation alone", async () => {
    vi.useFakeTimers();
    const asked = serve();
    show();
    fireEvent.change(field(), { target: { value: "ti" } });
    fireEvent.change(field(), { target: { value: "tides" } });
    expect(window.location.search).toBe("?q=tides");
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS - 1));
    expect(asked.search).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(asked.search).toHaveBeenCalledTimes(1);
    expect(asked.search).toHaveBeenCalledWith("tides");

    fireEvent.change(field(), { target: { value: "???" } });
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS * 2));
    expect(asked.search).toHaveBeenCalledTimes(1);
    // Nothing asked yet: only the start's own groups (canvas Search, phone).
    expect(screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Do"]);
    expect(screen.queryByText("Nothing matches")).toBeNull();
  });

  it("says when nothing matches, with no action", async () => {
    serve({ chats: [], canvases: [], tasks: [] });
    show("/search?q=zzz");
    expect(await screen.findByText("Nothing matches")).toBeInTheDocument();
    expect(screen.queryByText("Search · 0")).toBeNull();
    expect(screen.getByText("Try fewer or different words.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("No results");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("keeps the other sections when one search fails, and tries that one again", async () => {
    const asked = serve();
    asked.search.mockRejectedValueOnce(new Error("offline"));
    show("/search?q=tides");
    const failed = await screen.findByRole("alert");
    expect(failed).toHaveTextContent("Chats couldn't be searched. Check your connection and try again.");
    expect(titles("Tasks")).toEqual(["Chart the harbour"]);
    expect(titles("Canvases")).toEqual(["The plan"]);
    // Nothing says "Nothing matches"
    expect(chipText(/^Tasks/)).toBe("Tasks");
    expect(screen.queryByText("Nothing matches")).toBeNull();

    fireEvent.click(within(section("Chats")!).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(titles("Chats")).toEqual(["Ocean notes"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows one kind under its chip, keeps the choice in the address, and says an archived chat is archived", async () => {
    serve({ chats: [found(chat(1, "Ocean notes")), found(chat(2, "Old tide tables", { archivedAt: NOW }))] });
    show("/search?q=tide");
    // Everywhere, the title that holds the words leads as Best match, once.
    await waitFor(() => expect(titles("Best match")).toEqual(["Old tide tables"]));
    expect(titles("Chats")).toEqual(["Ocean notes"]);
    fireEvent.click(screen.getByRole("radio", { name: /^Chats/ }));
    await waitFor(() => expect(titles("Chats")).toHaveLength(2));
    expect(window.location.search).toBe("?q=tide&in=chats");
    expect(section("Tasks")).toBeNull();
    expect(section("Canvases")).toBeNull();
    const rows = within(section("Chats")!).getAllByRole("listitem");
    expect(rows[0]).not.toHaveTextContent("archived");
    expect(rows[1]).toHaveTextContent("· archived");
    expect(screen.getByRole("status")).toHaveTextContent("2 results");
  });

  it("shows 30 of a section that has more, and says so", async () => {
    serve({ chats: Array.from({ length: 30 }, (_, n) => found(chat(1, `Harbour ${n}`, { id: `11111111-1111-4111-8111-0000000001${String(n).padStart(2, "0")}` }))), canvases: [], tasks: [] });
    show("/search?q=harbour");
    // One leads as Best match; the section shows the rest of the 30.
    await waitFor(() => expect(titles("Chats")).toHaveLength(29));
    expect(titles("Best match")).toHaveLength(1);
    expect(within(section("Chats")!).getByRole("heading")).toHaveTextContent(/^Chats$/);
    expect(section("Chats")).toHaveTextContent("Showing the first 30. Add words to narrow it.");
    expect(screen.getByRole("status")).toHaveTextContent("30+ results");
  });

  it("moves from the field into the results with Arrow Down, and back with Arrow Up", async () => {
    serve();
    show("/search?q=tides");
    await waitFor(() => expect(titles("Chats")).toEqual(["Ocean notes"]));
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(screen.getByRole("link", { name: "Chart the harbour" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(screen.getByRole("link", { name: "The plan" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(field()).toHaveFocus();
  });

  it("Escape empties the field, and with nothing in it leaves Search", async () => {
    serve();
    window.history.replaceState(null, "", "/tasks");
    render(<Page />);
    act(() => {
      window.history.pushState({ pushed: 1 }, "", "/search?q=tides");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => expect(titles("Chats")).toEqual(["Ocean notes"]));
    fireEvent.keyDown(screen.getByRole("link", { name: "Ocean notes" }), { key: "Escape" });
    expect(field()).toHaveValue("");
    expect(field()).toHaveFocus();
    expect(window.location.pathname + window.location.search).toBe("/search");
    expect(routeFor(window.location.pathname).kind).toBe("search");

    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(back).toHaveBeenCalledTimes(1);
  });
});
