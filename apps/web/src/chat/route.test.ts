import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatTabPath, forgetLastChat, goTo, noteLastChat, onRouteChange, pathFor, pushedScreens, redirectFor, routeFor, sectionOf, type Route } from "./route";

const CHAT = "11111111-1111-4111-8111-111111111111";
const DOC = "22222222-2222-4222-8222-222222222222";
const TASK = "33333333-3333-4333-8333-333333333333";

/** Every place, with the address that names it. */
const PLACES: [string, Route][] = [
  ["/", { kind: "home" }],
  [`/?thread=${CHAT}&beside=diff:${CHAT}`, { kind: "home", review: { thread: CHAT, beside: { kind: "diff", id: CHAT } } }],
  [`/projects/${CHAT}`, { kind: "project", id: CHAT, view: "threads" }],
  [`/projects/${CHAT}?view=context`, { kind: "project", id: CHAT, view: "context" }],
  [`/projects/${CHAT}/settings`, { kind: "project-settings", id: CHAT, section: null }],
  [`/projects/${CHAT}/settings/danger`, { kind: "project-settings", id: CHAT, section: "danger" }],
  ["/new", { kind: "new" }],
  [`/c/${CHAT}`, { kind: "session", id: CHAT, beside: null }],
  [`/c/${CHAT}?beside=page:12.2`, { kind: "session", id: CHAT, beside: { kind: "page", seq: 12, n: 2 } }],
  [`/c/${CHAT}?beside=canvas:${DOC}`, { kind: "session", id: CHAT, beside: { kind: "canvas", id: DOC } }],
  [`/c/${CHAT}?beside=note:${DOC}`, { kind: "session", id: CHAT, beside: { kind: "note", id: DOC } }],
  [`/c/${CHAT}?beside=diff:${TASK}`, { kind: "session", id: CHAT, beside: { kind: "diff", id: TASK } }],
  [`/c/${CHAT}?beside=task:${TASK}`, { kind: "session", id: CHAT, beside: { kind: "task", id: TASK } }],
  ["/chats", { kind: "chats" }],
  ["/docs", { kind: "docs" }],
  [`/docs/${DOC}`, { kind: "doc", id: DOC, chat: null }],
  [`/docs/${DOC}?chat=${CHAT}`, { kind: "doc", id: DOC, chat: CHAT }],
  ["/tasks", { kind: "tasks" }],
  [`/tasks/${TASK}`, { kind: "task", id: TASK }],
  [`/tasks/${TASK}/review`, { kind: "task-review", id: TASK }],
  ["/search", { kind: "search", q: "", in: null }],
  ["/search?q=opaque+login&in=docs", { kind: "search", q: "opaque login", in: "docs" }],
  ["/spend", { kind: "spend" }],
  ["/notes", { kind: "notes", project: "me", item: null, lines: null }],
  [`/notes?project=${TASK}`, { kind: "notes", project: TASK, item: null, lines: null }],
  [`/notes?project=${TASK}&item=n-4444aaaa&lines=3-5`, { kind: "notes", project: TASK, item: "n-4444aaaa", lines: { from: 3, to: 5 } }],
  [`/notes?item=n-4444aaaa&at=Next+steps`, { kind: "notes", project: "me", item: "n-4444aaaa", lines: null, at: "Next steps" }],
  ["/settings", { kind: "settings", section: null, item: null }],
  ["/settings/models", { kind: "settings", section: "models", item: null }],
  ["/settings/general", { kind: "settings", section: "general", item: null }],
  ["/settings/past-work", { kind: "settings", section: "past-work", item: null }],
  ["/settings/about", { kind: "settings", section: "about", item: null }],
  ["/settings/integrations", { kind: "settings", section: "integrations", item: null }],
  ["/settings/integrations/openui", { kind: "settings", section: "integrations", item: "openui" }],
  ["/settings/integrations/~find", { kind: "settings", section: "integrations", item: "~find" }],
  ["/settings/models/openrouter", { kind: "settings", section: "models", item: "openrouter" }],
];

const read = (address: string) => {
  const url = new URL(address, "http://app");
  return routeFor(url.pathname, url.search);
};

describe("addresses", () => {
  it.each(PLACES)("%s is read, and written back the same", (address, route) => {
    expect(read(address)).toEqual(route);
    expect(pathFor(route)).toBe(address);
  });

  it("reads an address with a slash at its end as the same place", () => {
    expect(read("/tasks/")).toEqual({ kind: "tasks" });
    expect(read(`/c/${CHAT}/`)).toEqual({ kind: "session", id: CHAT, beside: null });
    expect(read("/settings/models/")).toEqual({ kind: "settings", section: "models", item: null });
  });

  it("takes an address it doesn't know for the bare one, and a beside it can't read for none", () => {
    expect(read("/nowhere")).toEqual({ kind: "home" });
    expect(read("/c/not-an-id")).toEqual({ kind: "home" });
    expect(read("/tasks/not-an-id")).toEqual({ kind: "home" });
    expect(read(`/c/${CHAT}?beside=film:${DOC}`)).toEqual({ kind: "session", id: CHAT, beside: null });
    expect(read(`/c/${CHAT}?beside=page:first`)).toEqual({ kind: "session", id: CHAT, beside: null });
    expect(read("/settings/nothing")).toEqual({ kind: "settings", section: null, item: null });
    // Only a model provider has a page of its own under Settings.
    expect(read("/settings/about/openrouter")).toEqual({ kind: "settings", section: "about", item: null });
  });

  it("puts each place under its section, and Search, Spend and Settings under none", () => {
    const under = (address: string) => sectionOf(read(address));
    for (const address of ["/", "/new", `/c/${CHAT}`, "/chats"]) expect(under(address)).toBe("chat");
    for (const address of ["/docs", `/docs/${DOC}?chat=${CHAT}`]) expect(under(address)).toBe("docs");
    for (const address of ["/tasks", `/tasks/${TASK}`, `/tasks/${TASK}/review`]) expect(under(address)).toBe("tasks");
    for (const address of ["/search?q=x", "/spend", "/settings", "/settings/about"]) expect(under(address)).toBeNull();
  });
});

describe("old addresses", () => {
  it.each([
    ["/library", "", "/docs"],
    ["/tasks/new", "", "/new"],
    ["/library/", "", "/docs"],
    ["/settings/updates", "", "/settings/about"],
    ["/settings/tasks", "", "/settings/connectors"],
    ["/settings/imports", "", "/settings/past-work"],
    ["/new", "?settings=providers&signin=connected", "/settings/models?signin=connected"],
    [`/c/${CHAT}`, "?settings=providers&signin=failed", "/settings/models?signin=failed"],
    ["/", "?settings=providers", "/settings/models"],
    ["/", "?settings=spend", "/spend"],
  ])("%s%s goes to %s", (path, search, to) => {
    expect(redirectFor(path, search)).toBe(to);
  });

  it("leaves today's addresses alone", () => {
    for (const [address] of PLACES) {
      const url = new URL(address, "http://app");
      expect(redirectFor(url.pathname, url.search)).toBeNull();
    }
  });
});

describe("going somewhere", () => {
  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => vi.restoreAllMocks());

  it("tells whoever listens, counts pushed screens, and adds no step for where it already is", () => {
    const heard = vi.fn();
    const stop = onRouteChange(heard);
    const before = window.history.length;
    expect(pushedScreens()).toBe(0);
    goTo("/tasks", "push");
    expect(window.location.pathname).toBe("/tasks");
    expect(pushedScreens()).toBe(1);
    expect(heard).toHaveBeenCalledTimes(1);
    goTo("/tasks", "push");
    expect(heard).toHaveBeenCalledTimes(1);
    expect(window.history.length).toBe(before + 1);
    // Standing in for another address: the same step, not a new one.
    goTo(`/tasks/${TASK}`, "replace");
    expect(window.history.length).toBe(before + 1);
    expect(pushedScreens()).toBe(1);
    expect(heard).toHaveBeenCalledTimes(2);
    goTo(`/tasks/${TASK}/review`, "push");
    expect(pushedScreens()).toBe(2);
    stop();
    goTo("/docs", "push");
    expect(heard).toHaveBeenCalledTimes(3);
  });
});

describe("the Chat tab (Warpcore 3)", () => {
  const ID = "11111111-1111-4111-8111-111111111111";
  it("goes back to the chat last open, past every other place, and to the newest before any", () => {
    expect(chatTabPath()).toBe("/");
    noteLastChat(routeFor(`/c/${ID}`, "?beside=task:22222222-2222-4222-8222-222222222222"));
    for (const elsewhere of ["/settings/models", "/spend", "/docs", "/tasks", "/search"]) noteLastChat(routeFor(elsewhere));
    expect(chatTabPath()).toBe(`/c/${ID}`);
    noteLastChat(routeFor("/new"));
    expect(chatTabPath()).toBe("/new");
  });

  it("forgets a chat that was archived or deleted, and goes to the newest instead", () => {
    noteLastChat(routeFor(`/c/${ID}`));
    forgetLastChat("33333333-3333-4333-8333-333333333333");
    expect(chatTabPath()).toBe(`/c/${ID}`);
    forgetLastChat(ID);
    expect(chatTabPath()).toBe("/");
  });
});
