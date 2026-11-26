import { describe, expect, it } from "vitest";
import { TaskView } from "@warpcore/contracts";
import {
  artifactsCount,
  contextStrip,
  diffStats,
  pagesIn,
  sourcesForChat,
  changedByTask,
  filesCount,
  filesInDiff,
  listGivesWay,
  nextState,
  shownCount,
  stateAfterShowingList,
  storedState,
  shownTabFor,
  storedTab,
  tabsFor,
  tasksAmongMessages,
  tasksCount,
  tasksLive,
  tasksNeedingDiff,
  tasksTabRows,
} from "./state";

const HERE = "11111111-1111-4111-8111-111111111111";
const THERE = "22222222-2222-4222-8222-222222222222";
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

  it("remembers the tab, and starts on Threads", () => {
    expect(storedTab("files")).toBe("files");
    expect(storedTab(null)).toBe("threads");
    expect(storedTab("pages")).toBe("threads");
  });

  it("gives a project's chat Threads and Context, a thread Context and the four, and a chat the four (TH.5)", () => {
    expect(tabsFor("project")).toEqual(["threads", "overview"]);
    expect(tabsFor("thread")).toEqual(["overview", "tasks", "artifacts", "envs", "files"]);
    expect(tabsFor("chat")).toEqual(["tasks", "artifacts", "envs", "files"]);
  });

  it("shows the kept tab where the chat has it, else the nearest one", () => {
    expect(shownTabFor("threads", "project")).toBe("threads");
    expect(shownTabFor("tasks", "project")).toBe("threads");
    expect(shownTabFor("files", "project")).toBe("overview");
    expect(shownTabFor("threads", "thread")).toBe("overview");
    expect(shownTabFor("files", "thread")).toBe("files");
    expect(shownTabFor("threads", "chat")).toBe("tasks");
    expect(shownTabFor("overview", "chat")).toBe("tasks");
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

describe("the tabs' counts", () => {
  it("say nothing for none", () => {
    expect(shownCount(0)).toBeUndefined();
    expect(shownCount(null)).toBeUndefined();
    expect(shownCount(3)).toBe(3);
  });

  it("Tasks counts what hasn't ended, waiting and planned included", () => {
    const tasks = [task(), task({ state: "working" }), task({ state: "needs_you", waiting: question }), task({ state: "done" }), task({ state: "failed" })];
    expect(tasksCount(tasks)).toBe(3);
  });

  it("Tasks is live while one of this chat's tasks runs, not while it stops", () => {
    expect(tasksLive([task({ state: "working" })])).toBe(true);
    expect(tasksLive([task({ state: "working", stopping: true })])).toBe(false);
    expect(tasksLive([task({ state: "needs_you", waiting: question })])).toBe(false);
  });

  it("Artifacts counts canvases, notes and diffs, and never pages", () => {
    const tasks = [task({ state: "needs_you", waiting: proposal([{ path: "a.ts", change: "added" }]) }), task({ state: "done", resolution: "applied" }), task({ state: "working" })];
    expect(artifactsCount([{}, {}], tasks)).toBe(4);
    expect(artifactsCount(null, tasks)).toBeNull();
  });

  it("Files counts each path once, read or changed, and waits for every diff", () => {
    const read = task({ context: { state: "attached", skills: [], files: [{ path: "a.md", tokens: 900 }, { path: "b.ts", tokens: 10 }], tokens: 910, left: ["c.md"] } });
    const changing = task({ state: "needs_you", waiting: proposal([{ path: "b.ts", change: "modified" }, { path: "d.ts", change: "added" }]) });
    const decided = task({ state: "done", resolution: "rejected" });
    expect(filesCount([read, changing], {})).toBe(3);
    expect(filesCount([read, changing, decided], {})).toBeNull();
    expect(filesCount([read, changing, decided], { [decided.id]: "diff --git a/e.ts b/e.ts\n" })).toBe(4);
    // A diff that couldn't be read counts as none, so the count still arrives.
    expect(filesCount([decided], { [decided.id]: null })).toBe(0);
    expect(tasksNeedingDiff([read, changing, decided])).toEqual([decided]);
    expect(changedByTask(read, {})).toEqual([]);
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

describe("the Tasks tab", () => {
  it("gives the block to this chat's task that has waited longest, and lists the other waiting ones as rows", () => {
    const later = task({ state: "needs_you", waiting: question, updatedAt: "2026-11-12T14:20:00.000Z" });
    const first = task({ state: "needs_you", waiting: question, updatedAt: "2026-11-12T14:10:00.000Z" });
    const rows = tasksTabRows(HERE, [later, first], []);
    expect(rows.block?.id).toBe(first.id);
    expect(rows.waiting.map((t) => t.id)).toEqual([later.id]);
    expect(rows.here).toEqual([]);
  });

  it("orders this chat's own: planned, then running, then ended", () => {
    const ended = task({ state: "done", createdAt: "2026-11-12T14:30:00.000Z" });
    const running = task({ state: "working" });
    const planned = task({ state: "planned", createdAt: "2026-11-12T13:00:00.000Z" });
    const held = task({ state: "paused" });
    expect(tasksTabRows(HERE, [ended, running, planned, held], []).here.map((t) => t.state)).toEqual(["planned", "paused", "working", "done"]);
  });

  it("lists other chats' running and waiting tasks once each under Elsewhere, and none of this chat's", () => {
    const mine = task({ state: "working" });
    const runningThere = task({ sessionId: THERE, state: "working" });
    const waitingThere = task({ sessionId: THERE, state: "needs_you", waiting: question });
    const stopping = task({ sessionId: THERE, state: "working", stopping: true });
    const rows = tasksTabRows(HERE, [mine], [mine, runningThere, waitingThere, runningThere, stopping]);
    expect(rows.elsewhere.map((t) => t.id).sort()).toEqual([runningThere.id, waitingThere.id].sort());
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

describe("the Artifacts and Envs tabs, and the context strip (B4)", () => {
  it("reads a diff's size: files, lines added and taken out, headers not counted", () => {
    const diff = "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n-old\n+new\n+more\ndiff --git a/b.ts b/b.ts\nnew file mode 100644\n+++ b/b.ts\n+b\n";
    expect(diffStats(diff)).toEqual({ files: 2, added: 3, removed: 1 });
  });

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

  it("lists the sources for every project and for this chat's project", () => {
    const all = { name: "all", projects: [] };
    const mine = { name: "mine", projects: ["lockdown"] };
    const theirs = { name: "theirs", projects: ["vale"] };
    expect(sourcesForChat([all, mine, theirs], "lockdown").map((s) => s.name)).toEqual(["all", "mine"]);
    expect(sourcesForChat([all, mine, theirs], null).map((s) => s.name)).toEqual(["all"]);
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
