import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { recapOf, STATE_LOOK, workStateOf, type TaskView } from "@warpcore/contracts";
import { BoardRow } from "./board-row";
import { TaskRow, taskStatusWord } from "./task-row";
import { rowTime } from "../shell/format";

afterEach(cleanup);

const TASK = "22222222-2222-4222-8222-222222222222";
const HOURS = 3_600_000;
// Read once, so every task in a test is from the same minute.
const NOW = Date.now();

const task = (over: Partial<TaskView> = {}): TaskView => ({
  id: TASK,
  sessionId: "11111111-1111-4111-8111-111111111111",
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
  asked: false,
  sessionTitle: "Repo work",
  title: "Say hello",
  instructions: "Say hello",
  plan: ["Say hello"],
  state: "planned",
  stopping: false,
  progress: null,
  stepsDone: 0,
  alias: "coding",
  policy: "auto",
  urgent: false,
  doneWhen: null,
  autonomy: "ask",
  gaming: null,
  spendCapUsd: 2,
  spentUsd: null,
  repo: { remote: "https://github.com/snds/warpcore.git", baseRef: "main" },
  projectTag: "warpcore",
  waiting: null,
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: null,
  elapsedMs: null,
  createdAt: new Date(NOW - 5 * HOURS).toISOString(),
  updatedAt: new Date(NOW - 3 * HOURS - 60_000).toISOString(),
  ...over,
});

const row = () => screen.getByRole("listitem");

describe("a task row", () => {
  it("marks a task held or moved for a game, with where it went", () => {
    const since = new Date(0).toISOString();
    render(
      <>
        <TaskRow task={task({ state: "paused", gaming: { how: "paused", fromAlias: "coding", since } })} href={`/tasks/${TASK}`} />
        <TaskRow task={task({ id: "33333333-3333-4333-8333-333333333333", state: "working", progress: { step: 2, of: 3 }, alias: "coding-fallback", gaming: { how: "migrated", fromAlias: "coding", since } })} href="/tasks/x" />
      </>,
    );
    expect(screen.getByRole("img", { name: "Paused while the desktop games. It goes on when the game ends." })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Moved from coding to coding-fallback for a game. It finishes there." }).textContent).toContain("coding-fallback");
  });

  it("is a link to the task, named by its title alone, with no number in front", () => {
    render(<TaskRow task={task()} href={`/tasks/${TASK}`} />);
    const link = screen.getByRole("link", { name: "Say hello" });
    expect(link).toHaveAttribute("href", `/tasks/${TASK}`);
    expect(row().querySelector("[data-slot=list-row-index]")).toBeNull();
  });

  it("says its chat, its alias and when it last moved, with · between them", () => {
    render(<TaskRow task={task()} href="/tasks/x" />);
    expect(row().querySelector("[data-slot=list-row-meta]")).toHaveTextContent(`Repo work · Coding · ${rowTime(task().updatedAt)}`);
    expect(screen.getByRole("link")).toHaveAccessibleDescription(`Repo work · Coding · ${rowTime(task().updatedAt)} Planned`);
  });

  it("says the state's word", () => {
    const words = { planned: "Planned", paused: "Paused", needs_you: "Needs you", done: "Done", stopped: "Stopped", failed: "Failed" } as const;
    for (const [state, word] of Object.entries(words)) {
      expect(taskStatusWord({ state: state as TaskView["state"], stopping: false, elapsedMs: 9_000 })).toBe(word);
    }
    expect(taskStatusWord({ state: "working", stopping: true, elapsedMs: 9_000 })).toBe("Stopping");
  });

  it("shows a running task with how long it has run in minutes and one bar for its steps", () => {
    render(<TaskRow task={task({ state: "working", elapsedMs: 252_000, progress: { step: 3, of: 4 } })} href="/tasks/x" />);
    expect(row()).toHaveAttribute("data-tone", "neutral");
    expect(row().querySelector("[data-slot=list-row-status]")).toHaveTextContent("Running · 4 min");
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "2");
    expect(bar).toHaveAttribute("aria-valuemax", "4");
  });

  it("says Running without a clock before the run has one, for a thinking task too", () => {
    expect(taskStatusWord({ state: "thinking", stopping: false, elapsedMs: null })).toBe("Running");
    expect(taskStatusWord({ state: "thinking", stopping: false, elapsedMs: 61_000 })).toBe("Running · 1 min");
  });

  it("says Queued for a task that hasn't started, quiet and with no bar (Warpcore 23, M06)", () => {
    expect(taskStatusWord({ state: "queued", stopping: false, elapsedMs: null })).toBe("Queued");
    render(<TaskRow task={task({ state: "queued", progress: { step: 1, of: 4 } })} href="/tasks/x" />);
    expect(row().querySelector("[data-slot=list-row-status]")).toHaveTextContent("Queued");
    expect(row()).toHaveAttribute("data-tone", "neutral");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("is quiet, with no bar, once it is not running", () => {
    render(<TaskRow task={task({ state: "needs_you", progress: { step: 3, of: 4 } })} href="/tasks/x" />);
    expect(row()).toHaveAttribute("data-tone", "neutral");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("marks the one that's open", () => {
    render(<TaskRow task={task()} selected href="/tasks/x" />);
    expect(row()).toHaveAttribute("data-selected");
    expect(screen.getByRole("link")).toHaveAttribute("aria-current", "true");
  });

  it("falls back to a plain name when its chat has no title", () => {
    render(<TaskRow task={task({ sessionTitle: null })} href="/tasks/x" />);
    expect(row().querySelector("[data-slot=list-row-meta]")).toHaveTextContent(`Untitled chat · Coding · ${rowTime(task().updatedAt)}`);
  });
});

describe("a row on the Board (T1.5)", () => {
  const withWork = (over: Partial<TaskView> = {}, unread = false): TaskView => {
    const base = task(over);
    const state = workStateOf(base);
    return { ...base, work: { state, group: STATE_LOOK[state].group, recap: recapOf(base), unread } };
  };

  it("leads with the state's icon, named, and carries the one thing it needs", () => {
    render(<TaskRow task={withWork({ state: "needs_you", waiting: { kind: "question", question: "Which branch?", permission: false, expiresInMs: 60_000 } })} href="/tasks/x" />);
    expect(row().querySelector('[data-slot="list-row-leading"] [aria-label="Needs you"]')).not.toBeNull();
    expect(row().querySelector('[data-slot="list-row-detail"]')?.textContent).toBe("Answer: Which branch?");
    expect(row().getAttribute("data-work")).toBe("waiting_on_you");
  });

  it("says what happened when it needs nothing, and shows unread apart from the state", () => {
    render(<TaskRow task={withWork({ state: "done", outcome: "Pushed to main." }, true)} href="/tasks/x" />);
    expect(row().querySelector('[data-slot="list-row-leading"] [aria-label="Quiet"]')).not.toBeNull();
    expect(row().querySelector('[data-slot="list-row-detail"]')?.textContent).toBe("Pushed to main.");
    expect(row().querySelector('[data-slot="list-row-badge"]')?.textContent).toBe("New");
  });

  it("looks as it always did for a task from before T1.4", () => {
    render(<TaskRow task={task()} href="/tasks/x" />);
    expect(row().querySelector('[data-slot="list-row-leading"]')).toBeNull();
    expect(row().querySelector('[data-slot="list-row-detail"]')).toBeNull();
  });
});

describe("a Board row says what happened (design check decision 3)", () => {
  const withWork = (over: Partial<TaskView>): TaskView => {
    const base = task(over);
    const state = workStateOf(base);
    return { ...base, work: { state, group: STATE_LOOK[state].group, recap: recapOf(base), unread: false } };
  };
  const lineOf = (over: Partial<TaskView>) => {
    render(<BoardRow task={withWork(over)} project="warpcore" phone={false} href="/tasks/x" />);
    const text = row().querySelector('[data-slot="list-row-meta"]')?.textContent;
    cleanup();
    return text;
  };

  it("with the reason, the question, the changes, the step, or the plan", () => {
    expect(lineOf({ state: "failed", outcome: "It reached its spend cap." })).toBe("It reached its spend cap.");
    expect(lineOf({ state: "needs_you", waiting: { kind: "question", question: "Which branch?", permission: false, expiresInMs: 60_000 } })).toBe("Which branch?");
    expect(lineOf({ state: "needs_you", waiting: { kind: "proposal", summary: "", files: [{ path: "a", change: "added" }], applyBlocked: null, applyAs: null } })).toBe("Changed 1 file");
    expect(lineOf({ state: "working", plan: ["Read", "Test"], progress: { step: 2, of: 2 } })).toBe("Step 2 of 2: Test");
    expect(lineOf({ state: "planned" })).toBe("Planned in 1 step");
    expect(lineOf({ state: "working", stopping: true })).toBe("Stopping");
  });

  it("names its project and when at the row's end, and on a line of its own on a phone", () => {
    const { rerender } = render(<BoardRow task={withWork({ state: "working", elapsedMs: 252_000 })} project="warpcore" phone={false} href="/tasks/x" />);
    expect(row().querySelector('[data-slot="list-row-status"]')).toHaveTextContent("warpcore · 4 min");
    rerender(<BoardRow task={withWork({ state: "working", elapsedMs: 252_000 })} project="warpcore" phone href="/tasks/x" />);
    expect(row().querySelector('[data-slot="list-row-status"]')).toBeNull();
    expect(row().querySelector('[data-slot="list-row-detail"]')).toHaveTextContent("warpcore · 4 min");
  });
});

describe("recapLine", () => {
  it("drops a line that only repeats the state", async () => {
    const { recapLine } = await import("./task-row");
    expect(recapLine("Stopped.", "Stopped")).toBeUndefined();
    expect(recapLine("Running", "+ Running 04:12")).toBe("Running");
    expect(recapLine("Stopped by you after 2 minutes.", "Stopped")).toBe("Stopped by you after 2 minutes.");
    expect(recapLine(null, "Stopped")).toBeUndefined();
  });
});
