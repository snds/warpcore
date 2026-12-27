import { describe, expect, it } from "vitest";
import { TaskView } from "@warpcore/contracts";
import { changesOf, contextStrip, filesInDiff, listGivesWay, nextState, pagesIn, shownTabFor, stateAfterShowingList, storedState, storedTab, tabsFor, tasksAmongMessages } from "./state";

const HERE = "11111111-1111-4111-8111-111111111111";
let n = 0;
const task = (over: Partial<TaskView> = {}) =>
  TaskView.parse({
    id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, "0")}`,
    sessionId: HERE,
    projectId: "33333333-3333-4333-8333-333333333333",
    engine: "claude-code",
    sessionTitle: "Here",
    title: `Task ${n}`,
    instructions: "Do it",
    plan: ["one"],
    state: "planned",
    stopping: false,
    progress: null,
    stepsDone: 0,
    alias: "coding",
    spendCapUsd: 2,
    spentUsd: null,
    repo: { remote: "https://github.com/snds/hello.git", baseRef: "main" },
    projectTag: null,
    waiting: null,
    outcome: null,
    resolution: null,
    context: null,
    elapsedMs: null,
    createdAt: "2026-11-12T14:00:00.000Z",
    updatedAt: "2026-11-12T14:00:00.000Z",
    ...over,
  });
const proposal = (files: { path: string; change: "added" | "modified" | "deleted" | "renamed" }[]) => ({ kind: "proposal" as const, summary: "", files, applyBlocked: null, applyAs: null });
const question = { kind: "question" as const, question: "May I?", permission: true, expiresInMs: 60_000 };

describe("the panel's state", () => {
  it("starts hidden, comes back as it was left, and a rail kept from before comes back hidden (TH.5)", () => {
    expect(storedState(null, null)).toBe("hidden");
    expect(storedState("rail", null)).toBe("hidden");
    expect(storedState("hidden", null)).toBe("hidden");
    expect(storedState("open", "0")).toBe("open");
    expect(storedState("nonsense", null)).toBe("hidden");
  });

  it("brings a panel left open before the chat workspace back open, and a closed one hidden", () => {
    expect(storedState(null, "1")).toBe("open");
    expect(storedState(null, "0")).toBe("hidden");
  });

  it("remembers the tab, starts on Changes, and brings a former tab to what took its place", () => {
    expect(storedTab("files")).toBe("files");
    expect(storedTab(null)).toBe("changes");
    expect(storedTab("pages")).toBe("changes");
    expect(storedTab("tasks")).toBe("changes");
    expect(storedTab("envs")).toBe("about");
    expect(storedTab("overview")).toBe("about");
  });

  it("has Changes only once something changed, and starts a project's own chat with its threads", () => {
    expect(tabsFor("chat", false)).toEqual(["files", "artifacts", "about"]);
    expect(tabsFor("thread", true)).toEqual(["changes", "files", "artifacts", "about"]);
    expect(tabsFor("project", false)).toEqual(["threads", "files", "artifacts", "about"]);
  });

  it("shows the kept tab where the chat has it, else its first", () => {
    expect(shownTabFor("about", tabsFor("chat", true))).toBe("about");
    expect(shownTabFor("changes", tabsFor("chat", false))).toBe("files");
    expect(shownTabFor("threads", tabsFor("chat", true))).toBe("changes");
  });

  it("goes open to hidden and back to open, by the controls' own asks", () => {
    expect(nextState("open", "collapse")).toBe("hidden");
    expect(nextState("rail", "expand")).toBe("open");
    expect(nextState("rail", "hide")).toBe("hidden");
    expect(nextState("hidden", "show")).toBe("open");
    // Collapse belongs to the open panel's head; it never shows a hidden one.
    expect(nextState("hidden", "collapse")).toBe("hidden");
  });

  it("under 1280 px, an open panel takes the list's room; the rail doesn't", () => {
    expect(listGivesWay({ crowded: true, state: "open" })).toBe(true);
    expect(listGivesWay({ crowded: true, state: "rail" })).toBe(false);
    expect(listGivesWay({ crowded: false, state: "open" })).toBe(false);
  });

  it("bringing the list back where it gave way hides the panel", () => {
    expect(stateAfterShowingList({ crowded: true, state: "open" })).toBe("hidden");
    expect(stateAfterShowingList({ crowded: false, state: "open" })).toBe("open");
    expect(stateAfterShowingList({ crowded: true, state: "hidden" })).toBe("hidden");
  });
});

describe("a diff's files", () => {
  it("reads each file and what happened to it", () => {
    const diff = [
      "diff --git a/new.ts b/new.ts",
      "new file mode 100644",
      "diff --git a/old.ts b/old.ts",
      "deleted file mode 100644",
      "diff --git a/same.ts b/same.ts",
      "--- a/same.ts",
      "+++ b/same.ts",
      "diff --git a/from.ts b/to.ts",
      "similarity index 90%",
      "rename from from.ts",
      "rename to to.ts",
    ].join("\n");
    expect(filesInDiff(diff)).toEqual([
      { path: "new.ts", change: "added" },
      { path: "old.ts", change: "deleted" },
      { path: "same.ts", change: "modified" },
      { path: "to.ts", change: "renamed" },
    ]);
    expect(filesInDiff("")).toEqual([]);
  });
});

describe("whose changes show", () => {
  const ready = (over: Partial<TaskView> = {}) => task({ state: "needs_you", waiting: proposal([{ path: "a.ts", change: "added" }]), ...over });
  const sent = (over: Partial<TaskView> = {}) => task({ state: "done", resolution: "applied", ...over });

  it("the work asked for, else what waits to be sent, else the newest that was", () => {
    const waiting = ready();
    const older = sent({ updatedAt: "2026-11-12T10:00:00.000Z" });
    const newer = sent({ updatedAt: "2026-11-12T12:00:00.000Z" });
    expect(changesOf([older, waiting, newer], older.id)?.id).toBe(older.id);
    expect(changesOf([older, waiting, newer], null)?.id).toBe(waiting.id);
    expect(changesOf([older, newer], null)?.id).toBe(newer.id);
  });

  it("none for a question, for work under way, or for changes thrown away", () => {
    expect(changesOf([task({ state: "working" }), task({ state: "needs_you", waiting: question }), task({ state: "done", resolution: "rejected" })], null)).toBeNull();
  });

  it("keeps showing the same work while the agent goes back to it", () => {
    const again = task({ state: "working" });
    expect(changesOf([again, sent()], null, again.id)?.id).toBe(again.id);
  });
});

describe("tasks among the messages", () => {
  const message = (id: string, at: string) => ({ id, createdAt: at });
  it("puts each task after the last message sent before it was made", () => {
    const messages = [message("m1", "2026-11-12T14:00:00.000Z"), message("m2", "2026-11-12T14:05:00.000Z"), message("m3", "2026-11-12T14:10:00.000Z")];
    const early = task({ createdAt: "2026-11-12T13:00:00.000Z" });
    const middle = task({ createdAt: "2026-11-12T14:06:00.000Z" });
    const last = task({ createdAt: "2026-11-12T14:30:00.000Z" });
    const placed = tasksAmongMessages(messages, [last, middle, early]);
    expect(placed.before.map((t) => t.id)).toEqual([early.id]);
    expect(placed.after.get("m2")?.map((t) => t.id)).toEqual([middle.id]);
    expect(placed.after.get("m3")?.map((t) => t.id)).toEqual([last.id]);
    expect(placed.after.has("m1")).toBe(false);
  });
});

describe("the pages in a chat, and the context strip (B4)", () => {
  it("finds the pages in loaded replies, each with its title (or Page), its lines and its place", () => {
    const at = "2026-11-12T14:06:00.000Z";
    const pages = pagesIn([
      { id: "m1", seq: 1, role: "user", content: "```html\n<p>mine</p>\n```", createdAt: at },
      { id: "m2", seq: 2, role: "assistant", content: "A.\n\n```html\n<title>Login flow</title>\n<p>1</p>\n<p>2</p>\n```\n\n```html\n<p>untitled</p>\n```\n\n```ts\nnot a page\n```", createdAt: at },
    ]);
    expect(pages).toEqual([
      { at: "2.1", messageId: "m2", title: "Login flow", lines: 3, createdAt: at },
      { at: "2.2", messageId: "m2", title: "Page", lines: 1, createdAt: at },
    ]);
  });

  it("the strip: running tasks first, else tasks and artifacts; nothing for a chat with neither", () => {
    expect(contextStrip([], [])).toBeNull();
    const running = task({ state: "working", title: "Full test suite", createdAt: "2026-11-12T14:00:00.000Z" });
    const done = task({ state: "done", title: "Older", createdAt: "2026-11-12T13:00:00.000Z" });
    expect(contextStrip([running, done], [{ title: "Plan", at: "2026-11-12T14:20:00.000Z" }])).toEqual({ live: true, running: 1, tasks: 1, artifacts: 1, title: "Full test suite" });
    // Open tasks only, as the Tasks chip counts them (Warpcore 11): an ended task isn't counted.
    expect(contextStrip([done], [{ title: "Plan", at: "2026-11-12T14:20:00.000Z" }])).toEqual({ live: false, running: 0, tasks: 0, artifacts: 1, title: "Plan" });
    const planned = task({ state: "planned", title: "Next", createdAt: "2026-11-12T12:00:00.000Z" });
    expect(contextStrip([planned, done], [])?.tasks).toBe(1);
    expect(contextStrip([], [{ title: "Plan", at: "2026-11-12T14:20:00.000Z" }])?.title).toBe("Plan");
    // Ended tasks alone are no context: no strip, and never an ended task's title.
    expect(contextStrip([done], [])).toBeNull();
    const newerDone = task({ state: "done", title: "Just ended", createdAt: "2026-11-12T15:00:00.000Z" });
    expect(contextStrip([planned, newerDone], [])?.title).toBe("Next");
  });
});
