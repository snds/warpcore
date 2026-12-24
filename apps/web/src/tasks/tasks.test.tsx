import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { TaskTraceEntry, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { ViewerProvider } from "../shell/status";
import { ConversationPanelProvider, type ConversationPanelState } from "../chat/panel-state";
import { askedBeyond, stepStatuses, TaskDetail } from "./task-detail";
import { TaskReview } from "./task-review";
import { TaskQuestion, timeLeftWords } from "./task-question";
import { FoldedRun, orbLabel, SpendBar, TaskOrb } from "./task-status";
import { activityOf, runOf, traceOf } from "./trace";
import { CancelTaskAsk, DeleteTaskAsk } from "./task-cancel";
import { countsOf, inProject, leadingFor, orderTasks, tasksOverline, TasksPlace } from "./tasks-place";
import { ALL_PROJECTS, chipOrder, openByProject, openWords, ProjectChips } from "./project-chips";
import { CANT_RUN, cantRun } from "./tasks-state";
import { EVERY_STEP_EMPTY, ONE_STEP, STEPS_AT_MOST, TaskPlan } from "./task-plan";

// TaskDetail's New task from this one is checked by what it hands the form; the form itself, further down, is the real one.
const newTaskOpened = vi.fn();
vi.mock("./new-task", () => ({
  NewTaskLayer: (props: { open: boolean; from?: { instructions: string; repo: { remote: string } } }) => {
    newTaskOpened(props);
    return props.open ? <div role="dialog" aria-label="New task" /> : null;
  },
}));

// The chat picker reads the app's chats.
const chats = vi.hoisted(() => ({ sessions: [] as import("@warpcore/contracts").Session[] }));
vi.mock("../chat/conversation-state", async (actual) => ({ ...(await actual<object>()), useConversation: () => ({ sessions: chats.sessions }) }));
// cmdk scrolls the chosen row into view, which jsdom can't.
Element.prototype.scrollIntoView = () => {};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const SESSION = "11111111-1111-4111-8111-111111111111";
const TASK = "22222222-2222-4222-8222-222222222222";
const DIFF = "diff --git a/hello.txt b/hello.txt\nnew file mode 100644\n--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1 @@\n+hi\n";

const task = (over: Partial<TaskView> = {}): TaskView => ({
  id: TASK,
  sessionId: SESSION,
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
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
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
  ...over,
});

const entry = (seq: number, event: TaskTraceEntry["event"]): TaskTraceEntry => ({ seq, at: new Date(0).toISOString(), event });

function withPanel(ui: React.ReactNode, over: Partial<ConversationPanelState> = {}) {
  const panel: ConversationPanelState = { placement: "beside", open: true, setOpen: () => {}, toggle: () => {}, taskId: null, setTaskId: () => {}, showTask: () => {}, pendingTask: null, clearPendingTask: () => {}, pendingCreate: null, requestCreate: () => {}, clearPendingCreate: () => {}, viewer: null, ...over };
  return <ConversationPanelProvider value={panel}>{ui}</ConversationPanelProvider>;
}

describe("status orb", () => {
  it("names the state, with progress and an honest stop", () => {
    expect(orbLabel("working", { step: 2, of: 5 })).toBe("Working 2/5");
    expect(orbLabel("working", { step: 2, of: 5 }, true)).toBe("Stopping");
    expect(orbLabel("needs_you")).toBe("Needs you");
    render(<TaskOrb state="failed" />);
    expect(screen.getByRole("img", { name: "Failed" })).toBeTruthy();
  });

  it("draws queued, stopped and needs-you with Unicron's own orbs, and only planned as idle", () => {
    render(
      <>
        <TaskOrb state="queued" />
        <TaskOrb state="stopped" />
        <TaskOrb state="needs_you" />
      </>,
    );
    expect(screen.getByRole("img", { name: "Queued" })).toHaveAttribute("data-state", "queued");
    expect(screen.getByRole("img", { name: "Stopped" })).toHaveAttribute("data-state", "stopped");
    expect(screen.getByRole("img", { name: "Needs you" })).toHaveAttribute("data-state", "needs-you");
  });

  it("shows spend against the cap as a solid budget bar (no segments: Unicron visual QA)", () => {
    render(<SpendBar spent={1.9} cap={2} />);
    const bar = screen.getByRole("progressbar", { name: "Spend" });
    expect(bar).toHaveAttribute("aria-valuetext", "$1.90 of $2.00");
    expect(bar).toHaveAttribute("data-variant", "bar");
    expect(bar).toHaveAttribute("data-level", "over");
  });
});

describe("agent prompt", () => {
  it("answers a yes-or-no question with allow once, always for the project, or deny", () => {
    const answers = (["Allow once", "Deny", "Always for warpcore"] as const).map((name) => {
      const onAnswer = vi.fn();
      render(<TaskQuestion question="Can I install vitest?" permission expiresInMs={90_000} scope="warpcore" onAnswer={onAnswer} />);
      expect(screen.getByRole("timer", { name: "Deny in 01:30" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name }));
      cleanup();
      return onAnswer.mock.calls[0]![0];
    });
    expect(answers).toEqual([{ how: "once" }, { how: "deny" }, { how: "always" }]);
  });

  it("puts Deny on N, so no single key allows for good", () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn();
    render(<TaskQuestion question="Can I?" permission expiresInMs={90_000} scope="warpcore" onAnswer={onAnswer} />);
    // Unicron's prompt hears no key for its first half second, so one already on its way down answers nothing.
    fireEvent.keyDown(document.body, { key: "n" });
    expect(onAnswer).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.keyDown(document.body, { key: "n" });
    expect(onAnswer).toHaveBeenCalledWith({ how: "deny" });
  });

  it("takes a reply to an open question, sent with Enter", () => {
    const onAnswer = vi.fn();
    render(<TaskQuestion question="Which colour?" permission={false} expiresInMs={60_000} scope="warpcore" onAnswer={onAnswer} />);
    expect(screen.queryByRole("button", { name: "Allow once" })).toBeNull();
    const box = screen.getByRole("textbox", { name: "Your answer" });
    fireEvent.change(box, { target: { value: "Teal" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onAnswer).toHaveBeenCalledWith({ how: "reply", text: "Teal" });
  });

  it("answers in one press with an answer the question offered", () => {
    const onAnswer = vi.fn();
    const choices = [{ label: "Postgres", recommended: true }, { label: "SQLite", recommended: false }];
    render(<TaskQuestion question="Which database?" choices={choices} permission={false} expiresInMs={60_000} scope="warpcore" onAnswer={onAnswer} />);
    fireEvent.click(screen.getByRole("button", { name: "SQLite" }));
    expect(onAnswer).toHaveBeenCalledWith({ how: "reply", text: "SQLite" });
    // A typed answer still works beside them.
    expect(screen.getByRole("textbox", { name: "Your answer" })).toBeInTheDocument();
  });

  it("counts down, and stops taking answers when time's up", () => {
    vi.useFakeTimers();
    const onAnswer = vi.fn();
    render(<TaskQuestion question="Can I?" permission expiresInMs={2_000} scope="warpcore" onAnswer={onAnswer} />);
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    // The server denies; the prompt shows it and doesn't answer twice.
    expect(screen.getByRole("timer", { name: "Timed out" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Allow once/ })).toBeDisabled();
    expect(onAnswer).not.toHaveBeenCalled();
  });
});

describe("trace", () => {
  it("turns events into steps, with files, answers and an honest stop", () => {
    const { steps, marks } = traceOf(
      [
        entry(1, { type: "started" }),
        entry(2, { type: "step_started", step: 0, title: "Look around" }),
        entry(3, { type: "file_changed", step: 0, path: "a.txt", change: "added" }),
        entry(4, { type: "command_output", step: 0, stream: "stdout", text: "one\ntwo\n" }),
        entry(5, { type: "needs_input", step: 0, question: "Which?" }),
        entry(6, { type: "answered", how: "reply", answer: "That one" }),
        entry(7, { type: "started" }),
        entry(8, { type: "step_started", step: 1, title: "Build" }),
        entry(9, { type: "stop_asked" }),
        entry(10, { type: "stopped" }),
      ],
      "stopped",
    );
    expect(steps.map((s) => [s.title, s.state])).toEqual([
      ["Look around", "done"],
      ["Build", "stopped"],
    ]);
    expect(steps[0]!.notes).toEqual([
      { icon: "add", text: "a.txt" },
      { icon: "terminal", text: "two" },
    ]);
    expect(marks.map((m) => m.text)).toEqual(["You: That one", "Picked up again", "Stop asked", "Stopped"]);
    const run = runOf(steps, marks);
    expect(run.steps.map((s) => [s.label, s.state, s.detail !== undefined])).toEqual([
      ["Look around", "done", true],
      ["Build", "stopped", false],
    ]);
    // Answers and stops sit between the steps, not inside a step's popover.
    expect(run.marks.map((m) => [m.label, m.after])).toEqual([
      ["You: That one", steps[0]!.id],
      ["Picked up again", steps[0]!.id],
      ["Stop asked", steps[1]!.id],
      ["Stopped", steps[1]!.id],
    ]);
  });

  it("keeps what came before the first step a mark, not a fake step", () => {
    const { steps, marks } = traceOf([entry(1, { type: "failed", step: null, message: "No sandbox", retryable: false })], "failed");
    const run = runOf(steps, marks);
    expect(run.steps).toEqual([]);
    expect(run.marks.map((m) => [m.label, m.icon, m.after])).toEqual([["No sandbox", "warning", undefined]]);
  });

  it("shows a step waiting on an answer as needs-you", () => {
    const { steps, marks } = traceOf(
      [entry(1, { type: "step_started", step: 0, title: "Install" }), entry(2, { type: "needs_input", step: 0, question: "May I?" })],
      "needs_you",
    );
    expect(runOf(steps, marks).steps.map((s) => s.state)).toEqual(["needs-you"]);
  });

  it("marks where a game paused, moved and let go of the run", () => {
    const { marks } = traceOf(
      [
        entry(1, { type: "started" }),
        entry(2, { type: "step_started", step: 0, title: "Look" }),
        entry(3, { type: "step_done", step: 0, summary: "Looked" }),
        entry(4, { type: "gaming", how: "paused" }),
        entry(5, { type: "gaming", how: "resumed" }),
        entry(6, { type: "started" }),
        entry(7, { type: "gaming", how: "migrated", alias: "coding-fallback" }),
      ],
      "queued",
    );
    expect(marks.map((mark) => [mark.icon, mark.text])).toEqual([
      ["pause--outline", "Paused for a game"],
      ["game--console", "Game over: going on"],
      ["play", "Picked up again"],
      ["arrows--horizontal", "Moved for a game to coding-fallback"],
    ]);
  });

  it("folds an ended run to one line that opens it", () => {
    const onOpen = vi.fn();
    render(<FoldedRun state="failed" title="Build it" elapsedMs={65_000} steps={3} failedSteps={1} onOpen={onOpen} />);
    expect(screen.getByText("1m 05s · 3 steps · 1 failed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button"));
    expect(onOpen).toHaveBeenCalled();
  });
});

const PROPOSAL = (over: Partial<Extract<NonNullable<TaskView["waiting"]>, { kind: "proposal" }>> = {}) =>
  task({ state: "needs_you", stepsDone: 1, waiting: { kind: "proposal", summary: "Added hello", files: [{ path: "hello.txt", change: "added" }], applyBlocked: null, applyAs: "push", ...over } });
const TWO_FILES =
  "diff --git a/hello.txt b/hello.txt\nnew file mode 100644\n--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1,2 @@\n+hi\n+there\n" +
  "diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1,2 +1,2 @@\n # Hello\n-old line\n+new line\n";

describe("task review, /tasks/<id>/review (Warpcore U-15)", () => {
  it("sums the changes from the diff, lists the files with their state words, and shows the chosen file's diff", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: PROPOSAL(), trace: [] });
    vi.spyOn(api, "taskDiff").mockResolvedValue(TWO_FILES);
    render(<TaskReview taskId={TASK} layout="page" />);
    expect(await screen.findByText("Review · 2 files · +3 \u22121")).toBeTruthy();
    expect(screen.getByText("Added hello")).toBeTruthy();
    const files = screen.getByRole("region", { name: "Changes" });
    const rows = within(files).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector("[data-slot=list-row-status]")?.textContent)).toEqual(["Added", "Modified"]);
    expect(rows[0]!.textContent).toContain("+2 \u22120");
    // The first file is chosen: selected, and its diff shown.
    expect(within(rows[0]!).getByRole("button", { name: "hello.txt" })).toHaveAttribute("aria-current");
    const diff = screen.getByRole("region", { name: /^Diff of / });
    expect(diff.textContent).toContain("hi");
    fireEvent.click(within(rows[1]!).getByRole("button", { name: "README.md" }));
    await waitFor(() => expect(screen.getByRole("region", { name: /^Diff of / }).textContent).toContain("new line"));
    expect(within(rows[1]!).getByRole("button", { name: "README.md" })).toHaveAttribute("aria-current");
  });

  it("marks added and removed lines by more than colour: a + or \u2212 on every changed line", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: PROPOSAL(), trace: [] });
    vi.spyOn(api, "taskDiff").mockResolvedValue(TWO_FILES);
    render(<TaskReview taskId={TASK} layout="beside" file="README.md" />);
    // The diff view loads lazily; under a full run on a laptop that can pass the 1 s default.
    const diff = await screen.findByRole("region", { name: /^Diff of / }, { timeout: 5_000 });
    await waitFor(() => expect(diff.querySelector("[data-kind=removed]")).toBeTruthy(), { timeout: 5_000 });
    const removed = diff.querySelector("[data-kind=removed]")!;
    const added = diff.querySelector("[data-kind=added]")!;
    expect(removed.textContent).toMatch(/^\u2212/);
    expect(added.textContent).toMatch(/^\+/);
  });

  it("names the one primary by what approving does: Push to the base branch, Open pull request, or Approve", async () => {
    for (const [applyAs, word] of [
      ["push", "Push to main"],
      ["pull_request", "Open pull request"],
      [null, "Approve"],
    ] as const) {
      vi.spyOn(api, "task").mockResolvedValue({ task: PROPOSAL({ applyAs }), trace: [] });
      vi.spyOn(api, "taskDiff").mockResolvedValue(DIFF);
      render(<TaskReview taskId={TASK} layout="beside" />);
      expect(await screen.findByRole("button", { name: word })).toHaveAttribute("data-variant", "default");
      expect(screen.getByRole("button", { name: "Reject" })).toHaveAttribute("data-variant", "secondary");
      expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
      cleanup();
    }
  });

  it("keeps a blocked approve in the tab order, off, with the server's reason as a line tied to it", async () => {
    const reason = "Approving needs a GitHub token on the server. Save the patch to apply it yourself.";
    vi.spyOn(api, "task").mockResolvedValue({ task: PROPOSAL({ applyBlocked: reason, applyAs: "pull_request" }), trace: [] });
    vi.spyOn(api, "taskDiff").mockResolvedValue(DIFF);
    const act = vi.spyOn(api, "approveTask");
    render(<TaskReview taskId={TASK} layout="beside" />);
    const primary = await screen.findByRole("button", { name: "Open pull request" });
    expect(primary).toHaveAttribute("aria-disabled", "true");
    expect(primary).not.toHaveAttribute("tabindex", "-1");
    const line = screen.getByText(reason);
    expect(line.closest(".sr-only")).toBeNull();
    expect(primary.getAttribute("aria-describedby")).toContain(line.id);
    primary.focus();
    expect(primary).toHaveFocus();
    fireEvent.click(primary);
    expect(act).not.toHaveBeenCalled();
  });

  it("asks before Reject, with focus on Cancel; the yes rejects, and the task takes the screen's place", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: PROPOSAL(), trace: [] });
    vi.spyOn(api, "taskDiff").mockResolvedValue(DIFF);
    const reject = vi.spyOn(api, "taskAction").mockResolvedValue(task({ state: "done", resolution: "rejected", outcome: "Changes rejected." }));
    render(<TaskReview taskId={TASK} layout="page" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Reject these changes?" }).catch(() => screen.getByRole("dialog", { name: "Reject these changes?" }));
    expect(dialog.textContent).toContain("The task ends and nothing lands. The patch can still be downloaded.");
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus());
    expect(reject).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(reject).toHaveBeenCalledWith(TASK, "reject"));
    await waitFor(() => expect(window.location.pathname).toBe(`/tasks/${TASK}`));
  });

  it("approves in one press, since this screen is the review", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: PROPOSAL(), trace: [] });
    vi.spyOn(api, "taskDiff").mockResolvedValue(DIFF);
    const approve = vi.spyOn(api, "approveTask").mockResolvedValue(task({ state: "done", resolution: "applied" }));
    render(<TaskReview taskId={TASK} layout="beside" />);
    fireEvent.click(await screen.findByRole("button", { name: "Push to main" }));
    await waitFor(() => expect(approve).toHaveBeenCalledWith(TASK, []));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says how far its branch moved since Start, and nothing when it hasn't", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: PROPOSAL(), trace: [] });
    vi.spyOn(api, "taskDiff").mockResolvedValue(DIFF);
    vi.spyOn(api, "taskBehind").mockResolvedValue(3);
    render(<TaskReview taskId={TASK} layout="beside" />);
    expect(await screen.findByText(/^main moved 3 commits since Start\./)).toBeInTheDocument();
    cleanup();
    vi.spyOn(api, "taskBehind").mockResolvedValue(0);
    const { container } = render(<TaskReview taskId={TASK} layout="beside" />);
    await screen.findByRole("button", { name: "Push to main" });
    expect(container.querySelector('[data-part="behind"]')).toBeNull();
  });

  it("leaves a file out of Accept and puts it back; one always stays in", async () => {
    const two = `${DIFF}diff --git a/README b/README\n--- a/README\n+++ b/README\n@@ -1 +1 @@\n-a\n+b\n`;
    vi.spyOn(api, "task").mockResolvedValue({ task: PROPOSAL(), trace: [] });
    vi.spyOn(api, "taskDiff").mockResolvedValue(two);
    const approve = vi.spyOn(api, "approveTask").mockResolvedValue(task({ state: "done", resolution: "applied" }));
    render(<TaskReview taskId={TASK} layout="beside" />);
    fireEvent.click(await screen.findByRole("button", { name: "Leave out README" }));
    expect(await screen.findByText("Left out")).toBeInTheDocument();
    // The other is the last one in, so it can't be left out too.
    expect(screen.getByRole("button", { name: "Leave out hello.txt" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "Put back README" }));
    fireEvent.click(screen.getByRole("button", { name: "Leave out hello.txt" }));
    fireEvent.click(screen.getByRole("button", { name: "Push to main" }));
    await waitFor(() => expect(approve).toHaveBeenCalledWith(TASK, ["hello.txt"]));
  });
});

describe("the terminal log (pi-desktop, read-only)", () => {
  it("joins what the commands printed, oldest first, and keeps only the newest lines", async () => {
    const { terminalOf, TERMINAL_LINES } = await import("./trace");
    const at = "2026-11-27T12:00:00.000Z";
    const out = (seq: number, text: string) => ({ seq, at, event: { type: "command_output", step: 0, stream: "stdout", text } }) as never;
    expect(terminalOf([out(1, "$ pnpm test\n"), out(2, "ok 3 passed\n")])).toEqual({ text: "$ pnpm test\nok 3 passed", cut: 0 });
    const long = Array.from({ length: TERMINAL_LINES + 5 }, (_, n) => `line ${n}`).join("\n");
    const { text, cut } = terminalOf([out(1, long)]);
    expect(cut).toBe(5);
    expect(text.startsWith("line 5\n")).toBe(true);
  });
});

describe("task detail, ended (Warpcore U-15)", () => {
  const ENDED_TRACE = [
    entry(1, { type: "started" }),
    entry(2, { type: "step_started", step: 0, title: "Write it" }),
    entry(3, { type: "file_changed", step: 0, path: "hello.txt", change: "added" }),
    entry(4, { type: "proposal", step: 0, proposalId: "p", summary: "Added hello", diff: "" }),
    entry(5, { type: "step_done", step: 0, summary: "Wrote it." }),
  ];

  it("says what came of a done task's changes, links to the result in a new tab, and opens a file's diff read only", async () => {
    const applied = task({ state: "done", plan: ["Write it", "Test it"], resolution: "applied", outcome: "Opened a pull request.", resultUrl: "https://github.com/snds/warpcore/pull/12" });
    vi.spyOn(api, "task").mockResolvedValue({ task: applied, trace: [...ENDED_TRACE, entry(6, { type: "applied" })] });
    vi.spyOn(api, "taskDiff").mockResolvedValue(DIFF);
    render(withPanel(<TaskDetail taskId={TASK} layout="page" />));
    expect(await screen.findByText("Done · changes applied · snds/warpcore · main")).toBeTruthy();
    expect(screen.getByText("Opened a pull request.")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Pull request" });
    expect(link).toHaveAttribute("href", applied.resultUrl);
    expect(link).toHaveAttribute("target", "_blank");
    const changes = await screen.findByRole("region", { name: "Changes" });
    expect(within(changes).getByRole("button", { name: "Patch" })).toBeTruthy();
    const row = within(changes).getByRole("button", { name: "hello.txt" });
    expect(row).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(within(changes).getByLabelText("Diff of hello.txt").textContent).toContain("hi");
    expect(within(changes).queryByRole("button", { name: /Reject|Approve|Push/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Runs with/ })).toHaveAttribute("aria-expanded", "false");
    const steps = screen.getByRole("region", { name: "Steps" });
    expect(within(steps).getAllByRole("listitem").map((r) => r.querySelector("[data-slot=list-row-status]")?.textContent)).toEqual(["Done", "Not run"]);
    expect(screen.getByRole("button", { name: "Open chat" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New task from this one" })).toBeNull();
  });

  it("names a pushed result Commit", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "done", resolution: "applied", resultUrl: "https://github.com/snds/warpcore/commit/0123456789abcdef0123456789abcdef01234567" }), trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    expect(await screen.findByRole("link", { name: "Commit" })).toHaveAttribute("rel", "noreferrer noopener");
  });

  it("shows a failed task's outcome in a critical Banner titled Failed, with no Raise cap", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "failed", outcome: "The task reached its spend cap." }), trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    const banner = await screen.findByRole("alert");
    expect(banner.textContent).toContain("Failed");
    expect(banner.textContent).toContain("The task reached its spend cap.");
    expect(screen.queryByRole("button", { name: /Raise cap|Retry/ })).toBeNull();
    expect(screen.getByRole("button", { name: "New task from this one" })).toHaveAttribute("data-variant", "default");
    expect(screen.getByRole("button", { name: "Open chat" })).toHaveAttribute("data-variant", "secondary");
  });

  it("offers New task from this one on a stopped task, which opens the form filled from it", async () => {
    const stopped = task({ state: "stopped", instructions: "Say hello\n- Write it", plan: ["Write it"], outcome: "Stopped.", repo: { remote: "https://github.com/snds/hello.git", baseRef: "dev" } });
    vi.spyOn(api, "task").mockResolvedValue({ task: stopped, trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="page" />));
    expect(await screen.findByText("Stopped · snds/hello · dev")).toBeTruthy();
    // The head already says Stopped: an outcome that only repeats it isn't said again.
    expect(screen.queryByText("Stopped.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New task from this one" }));
    expect(await screen.findByRole("dialog", { name: "New task" })).toBeTruthy();
    expect(newTaskOpened).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, from: expect.objectContaining({ instructions: "Say hello\n- Write it", repo: stopped.repo, sessionId: SESSION }) }));
  });
});

const RUNNING_TRACE = [
  entry(1, { type: "started" }),
  entry(2, { type: "step_started", step: 0, title: "Read the config" }),
  entry(3, { type: "step_done", step: 0, summary: "Read it." }),
  entry(4, { type: "step_started", step: 1, title: "Write drift.ts" }),
  entry(5, { type: "file_changed", step: 1, path: "drift.ts", change: "added" }),
];

describe("task detail, live and waiting (Warpcore U-15)", () => {
  it("beside a chat brings no head or way back of its own: the pane draws them", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "working", progress: { step: 2, of: 3 }, spentUsd: 0.42, elapsedMs: 252_000 }), trace: RUNNING_TRACE });
    const { container } = render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    await waitFor(() => expect(container.querySelector("[data-task-detail]")?.textContent).toContain("Write drift.ts"));
    expect(screen.queryByText("Working · snds/warpcore · main")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Say hello" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Back/ })).toBeNull();
  });

  it("heads a task with its state, repo and branch, never a made-up number", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "working", progress: { step: 2, of: 3 }, spentUsd: 0.42, elapsedMs: 252_000 }), trace: RUNNING_TRACE });
    render(withPanel(<TaskDetail taskId={TASK} layout="page" />));
    expect(await screen.findByText("Working · snds/warpcore · main")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Say hello" })).toBeTruthy();
  });

  it("shows a running task as its live row, Runs with, and its activity, with Stop and Open chat and no Pause", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "working", progress: { step: 2, of: 3 }, spentUsd: 0.42, elapsedMs: 252_000 }), trace: RUNNING_TRACE });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    const row = (await screen.findByText("Running · 4 min")).closest("[data-slot=list-row]")!;
    expect(row.textContent).toContain("$0.42 of $2.00 · step 2 of 3");
    expect(row.querySelector("[data-slot=list-row-status]")?.textContent).toBe("Live");
    expect(screen.getByRole("button", { name: /Runs with/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Coding · $2.00 cap")).toBeTruthy();
    const activity = screen.getByRole("region", { name: "Activity" });
    expect(within(activity).getAllByRole("listitem").map((li) => li.textContent?.replace(/^\d\d:\d\d/, "").trim())).toEqual(["Read the config", "Read it.", "Write drift.ts", "Added drift.ts"]);
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open chat" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Pause/ })).toBeNull();
  });

  it("stops in one press, and Stop keeps its word, working, until the run ends", async () => {
    const shown = vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "working", progress: { step: 1, of: 2 }, elapsedMs: 4000 }), trace: [] });
    const stopping = task({ state: "working", stopping: true, progress: { step: 1, of: 2 }, elapsedMs: 4000 });
    const stop = vi.spyOn(api, "taskAction").mockImplementation(async () => {
      shown.mockResolvedValue({ task: stopping, trace: [] });
      return stopping;
    });
    render(withPanel(<TaskDetail taskId={TASK} layout="page" />));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => expect(stop).toHaveBeenCalledWith(TASK, "stop"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop" })).toHaveAttribute("aria-busy", "true"));
    expect(screen.getAllByText(/^Stopping ·/).length).toBeGreaterThan(0);
    // A second press asks nothing more of the server.
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("shows a task paused for a game with a neutral badge named by its sentence, and no live colour", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "paused", progress: { step: 1, of: 2 }, elapsedMs: 4000, gaming: { how: "paused", fromAlias: "coding", since: new Date(0).toISOString() } }), trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    const badge = await screen.findByRole("img", { name: "Paused while the desktop games. It goes on when the game ends." });
    expect(badge.textContent).toBe("Paused for a game");
    expect(badge).toHaveAttribute("data-tone", "neutral");
    expect(document.querySelector("[data-part=run] [data-slot=list-row]")?.getAttribute("data-tone")).not.toBe("live");
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("puts a waiting proposal's card at the foot: Review changes primary, Stop task secondary, Open chat above it", async () => {
    vi.spyOn(api, "task").mockResolvedValue({
      task: task({ state: "needs_you", plan: ["Write it", "Test it"], spentUsd: 1.6, waiting: { kind: "proposal", summary: "Added hello.", files: [{ path: "hello.txt", change: "added" }], applyBlocked: null, applyAs: "push" } }),
      trace: [entry(1, { type: "step_started", step: 0, title: "Write it" }), entry(2, { type: "step_done", step: 0, summary: "Wrote it." })],
    });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    const block = await screen.findByRole("region", { name: "Waiting for your review" });
    expect(within(block).getByRole("button", { name: "Review changes" })).toHaveAttribute("data-variant", "default");
    expect(block).toHaveAttribute("data-look", "card");
    expect(within(block).getByRole("button", { name: "Stop task" })).toHaveAttribute("data-variant", "secondary");
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open chat" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    // Steps: the plan's own numbers, Done, then Next; a row opens its trace under it.
    const steps = screen.getByRole("region", { name: "Steps" });
    const rows = within(steps).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector("[data-slot=list-row-status]")?.textContent ?? "")).toEqual(["Done", "Next"]);
    fireEvent.click(within(rows[0]!).getByRole("button", { name: "Write it" }));
    expect(within(steps).getByText("Wrote it.")).toBeTruthy();
    // Spend: the bar warns past 70%.
    expect(screen.getByRole("progressbar", { name: "Spend" })).toHaveAttribute("data-level", "warning");
  });

  it("asks a question with Deny solid, Stop and Open chat above it", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "needs_you", waiting: { kind: "question", question: "Can I install vitest?", permission: true, expiresInMs: 28 * 60_000 } }), trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    const prompt = await screen.findByRole("group", { name: "Question from the task" });
    expect(prompt.textContent).toContain("Question · denies in 28:00");
    expect(within(prompt).getByRole("button", { name: "Deny" })).toHaveAttribute("data-safe");
    expect(within(prompt).getByRole("button", { name: "Allow once" })).toBeTruthy();
    expect(within(prompt).getByRole("button", { name: "Always for warpcore" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open chat" })).toBeTruthy();
  });

  it("holds for the monitor with Triage and Go on", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "needs_you", waiting: { kind: "monitor", issueId: "MON-0007", code: "BND-001", title: "A secret written to a log", triage: "claude://x", resumable: true } }), trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    const block = await screen.findByRole("region", { name: "Monitor · BND-001 · MON-0007" });
    expect(within(block).getByRole("button", { name: "Triage" })).toBeTruthy();
    expect(within(block).getByRole("button", { name: "Go on" })).toBeTruthy();
  });

  it("says when a task is gone", async () => {
    vi.spyOn(api, "task").mockRejectedValue(new Error("404"));
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    expect(await screen.findByText("That task isn't here any more")).toBeTruthy();
  });
});

describe("detail parts", () => {
  it("leaves the title and the plan's lines out of what was asked", () => {
    expect(askedBeyond({ title: "Say hello", instructions: "Say hello\n- add hello.txt", plan: ["add hello.txt"] })).toBeNull();
    expect(askedBeyond({ title: "Say hello", instructions: "Say hello\nKeep it short.\n- add hello.txt", plan: ["add hello.txt"] })).toBe("Keep it short.");
  });

  it("names each step's status from the trace, with Next only on the first not begun", () => {
    const { steps } = traceOf([entry(1, { type: "step_started", step: 0, title: "A" }), entry(2, { type: "step_done", step: 0, summary: "" }), entry(3, { type: "step_started", step: 1, title: "B" })], "working");
    expect(stepStatuses(["A", "B", "C", "D"], steps, { state: "working" })).toEqual([
      { word: "Done", live: false, orb: "done" },
      { word: "Running", live: true, orb: "working" },
      { word: "Next", live: false, orb: "queued" },
      { live: false, orb: "idle" },
    ]);
  });

  it("logs a question that ran out of time as denied", () => {
    expect(activityOf([entry(1, { type: "answered", how: "timeout", answer: "" })]).map((line) => line.text)).toEqual(["No answer in time: denied"]);
  });

  it("says the time left on arrival, at five minutes and at one", () => {
    expect(timeLeftWords(28 * 60_000)).toBe("28 minutes to answer before it denies.");
    expect(timeLeftWords(60_000)).toBe("1 minute to answer before it denies.");
    expect(timeLeftWords(45_000)).toBe("Under a minute to answer before it denies.");
  });
});

describe("the Board (Warpcore U-15, canvas Board)", () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 10, 12, 14, 0) - minutes * 60_000).toISOString();
  const n = (i: number) => `22222222-2222-4222-8222-${String(i).padStart(12, "0")}`;
  const MIX: TaskView[] = [
    task({ id: n(1), title: "Done one", state: "done", updatedAt: at(1) }),
    task({ id: n(2), title: "Waited long", state: "needs_you", waiting: { kind: "proposal", summary: "", files: [], applyBlocked: null, applyAs: null }, updatedAt: at(50) }),
    task({ id: n(3), title: "Running", state: "working", progress: { step: 1, of: 2 }, elapsedMs: 1000, updatedAt: at(2) }),
    task({ id: n(4), title: "Paused", state: "paused", updatedAt: at(3) }),
    task({ id: n(5), title: "Planned", state: "planned", updatedAt: at(4) }),
    task({ id: n(6), title: "Failed", state: "failed", updatedAt: at(5) }),
    task({ id: n(7), title: "Waited less", state: "needs_you", waiting: { kind: "question", question: "Can I?", permission: true, expiresInMs: 60_000 }, updatedAt: at(10) }),
    task({ id: n(8), title: "Queued", state: "queued", updatedAt: at(6) }),
  ];
  const place = (tasks: TaskView[] | null, over: { project?: string; failed?: boolean } = {}) => {
    const read = { tasks, failed: over.failed ?? false, load: vi.fn(() => Promise.resolve()), put: vi.fn() };
    render(<TasksPlace read={read} project={over.project ?? ALL_PROJECTS} onProject={() => {}} selectedId={null} />);
    return read;
  };
  const NOW = new Date(0).toISOString();
  const project = (id: string, name: string) => ({ id, name, folder: name, unsorted: false, partition: "personal" as const, createdAt: NOW, updatedAt: NOW, archived: false });
  const P = ["33333333-3333-4333-8333-000000000001", "33333333-3333-4333-8333-000000000002", "33333333-3333-4333-8333-000000000003", "33333333-3333-4333-8333-000000000004", "33333333-3333-4333-8333-000000000005"];
  const PROJECTS = [project(P[0]!, "Legion"), project(P[1]!, "Warpcore"), project(P[2]!, "Synapse"), project(P[3]!, "Unicron"), project(P[4]!, "Workspace")];
  const SPREAD: TaskView[] = [
    task({ id: n(31), state: "needs_you", projectId: P[1]! }),
    task({ id: n(32), state: "working", projectId: P[1]! }),
    task({ id: n(33), state: "working", projectId: P[2]! }),
    task({ id: n(34), state: "planned", projectId: P[3]! }),
    task({ id: n(35), state: "done", projectId: P[0]! }),
  ];

  it("counts its four groups so they add up to all: running covers queued, thinking, working and paused", () => {
    const counts = countsOf(MIX);
    expect(counts).toEqual({ all: 8, planned: 1, running: 3, waiting: 2, done: 2 });
    expect(counts.planned + counts.running + counts.waiting + counts.done).toBe(counts.all);
  });

  it("orders the project chips pinned, then by what waits on you, then by what's open; ended tasks don't count", () => {
    const counts = openByProject(SPREAD);
    expect(counts.get(P[1]!)).toEqual({ open: 2, waiting: 1 });
    expect(counts.get(P[0]!)).toBeUndefined();
    expect(chipOrder(PROJECTS, counts, []).map((p) => p.name)).toEqual(["Warpcore", "Synapse", "Unicron", "Legion", "Workspace"]);
    expect(chipOrder(PROJECTS, counts, [P[4]!]).map((p) => p.name)).toEqual(["Workspace", "Warpcore", "Synapse", "Unicron", "Legion"]);
    expect(openWords(3)).toBe("3 open");
    expect(openWords(0)).toBe("Quiet");
    expect(inProject(ALL_PROJECTS, SPREAD[0]!)).toBe(true);
    expect(inProject(P[2]!, SPREAD[0]!)).toBe(false);
  });

  it("stands three projects as chips with their waiting counts, the rest behind N more, where a pin keeps one standing", async () => {
    localStorage.clear();
    const onValueChange = vi.fn();
    render(<ProjectChips projects={PROJECTS} tasks={SPREAD} value={ALL_PROJECTS} onValueChange={onValueChange} />);
    const chips = screen.getByRole("radiogroup", { name: "Project" });
    expect(within(chips).getAllByRole("radio").map((r) => r.textContent)).toEqual(["All projects", "Warpcore 1", "Synapse", "Unicron"]);
    fireEvent.click(screen.getByRole("button", { name: "2 more projects" }));
    const list = await screen.findByRole("list", { name: "Projects" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    fireEvent.change(screen.getByRole("searchbox", { name: "Find a project" }), { target: { value: "w" } });
    expect(within(list).getAllByRole("listitem").map((r) => r.getAttribute("data-project"))).toEqual([P[1], P[4]]);
    fireEvent.click(within(list).getByRole("button", { name: "Pin Workspace" }));
    expect(JSON.parse(localStorage.getItem("warpcore.board.pinned")!)).toEqual([P[4]]);
    expect(within(chips).getAllByRole("radio").map((r) => r.textContent)).toEqual(["All projects", "Workspace", "Warpcore 1", "Synapse"]);
    localStorage.clear();
  });

  it("puts what needs you first, the longest waiting at the top, then the newest change", () => {
    expect(orderTasks(MIX).map((t) => t.title)).toEqual(["Waited long", "Waited less", "Done one", "Running", "Paused", "Planned", "Failed", "Queued"]);
  });

  it("heads the list with its counts, and planned only when there is one", () => {
    expect(tasksOverline(countsOf(MIX))).toBe("3 running · 2 waiting on you · 1 planned");
    expect(tasksOverline(countsOf(MIX.filter((t) => t.state !== "planned")))).toBe("3 running · 2 waiting on you");
    // A phone leaves planned out, so the line fits.
    expect(tasksOverline(countsOf(MIX), false, true)).toBe("3 running · 2 needs you");
    expect(tasksOverline(countsOf([]), false, true)).toBe("Quiet");
  });

  it("at the server's cap, the title carries no count and the list ends with the newest 200", { timeout: 30_000 }, () => {
    const many = Array.from({ length: 200 }, (_, i) => task({ id: n(100 + i), title: `T${i}`, state: "done" }));
    place(many);
    expect(screen.queryByText("/200+")).toBeNull();
    expect(screen.getByText("Showing the newest 200.")).toBeTruthy();
  });

  it("has an empty state for no tasks at all, and one for a project with nothing in it", () => {
    place([]);
    expect(screen.queryByText("Board · 0")).toBeNull();
    expect(screen.getByRole("button", { name: "New task" })).toBeTruthy();
    cleanup();
    place(MIX, { project: P[4] });
    expect(screen.getByText("Nothing here yet")).toBeTruthy();
  });

  it("keeps the last list under a critical Banner when a read fails, and says so plainly when there's nothing", () => {
    const read = place(MIX, { failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent("Tasks couldn't be loaded");
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(read.load).toHaveBeenCalled();
    cleanup();
    place(null, { failed: true });
    expect(screen.getByText("Tasks couldn't be loaded")).toBeTruthy();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("loads as skeleton rows, under the real head", () => {
    place(null);
    expect(screen.getByRole("heading", { name: "Board" })).toBeTruthy();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("opens a right swipe's screen only, and only on a task that waits or is planned", () => {
    const [done, review, , , planned, , question] = MIX;
    expect(leadingFor(done!)).toBeNull();
    // Neutral: the strip for the same task is the one yellow shape (decisions §1).
    expect(leadingFor(review!)).toMatchObject({ label: "Review", tone: "neutral", to: `/tasks/${n(2)}/review` });
    expect(leadingFor(question!)).toMatchObject({ label: "Answer", to: `/tasks/${n(7)}` });
    expect(leadingFor(planned!)).toMatchObject({ label: "Plan", tone: "neutral" });
  });

  it("asks before Cancel task, with focus on Cancel; the yes ends the plan and says so in a toast", async () => {
    const plan = task({ title: "Rotate the token" });
    const stop = vi.spyOn(api, "taskAction").mockResolvedValue({ ...plan, state: "stopped" });
    const done = vi.fn();
    render(<CancelTaskAsk task={plan} onOpenChange={() => {}} onCancelled={done} />);
    const ask = await screen.findByRole("alertdialog", { name: "Cancel this task?" }).catch(() => screen.getByRole("dialog", { name: "Cancel this task?" }));
    await waitFor(() => expect(within(ask).getByRole("button", { name: "Cancel" })).toHaveFocus());
    expect(stop).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel task" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(stop).toHaveBeenCalledWith(plan.id, "stop");
  });

  it("asks before Delete task, with focus on Cancel; the yes deletes it", async () => {
    const ended = task({ title: "Check the chili", state: "stopped" });
    const remove = vi.spyOn(api, "deleteTask").mockResolvedValue(undefined);
    const done = vi.fn();
    render(<DeleteTaskAsk task={ended} onOpenChange={() => {}} onDeleted={done} />);
    const ask = await screen.findByRole("alertdialog", { name: "Delete this task?" }).catch(() => screen.getByRole("dialog", { name: "Delete this task?" }));
    await waitFor(() => expect(within(ask).getByRole("button", { name: "Cancel" })).toHaveFocus());
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Delete task" }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(remove).toHaveBeenCalledWith(ended.id);
  });

  it("offers Delete on an ended task, and not on one still going", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "done" }), trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    expect(await screen.findByRole("button", { name: "Delete" })).toBeTruthy();
    cleanup();
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "working" }), trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    expect(await screen.findByRole("button", { name: "Stop" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });
});

describe("New task (Warpcore U-11)", () => {
  type Real = typeof import("./new-task");
  const real = () => vi.importActual<Real>("./new-task");
  const ALIASES = [
    { alias: "general", description: "Everyday", model: "a", fallback: "b" },
    { alias: "coding", description: "Code", model: "a", fallback: "b" },
    { alias: "strongest", description: "Strong", model: "a", fallback: "b" },
  ];
  const CHAT = { id: SESSION, title: "Repo work", projectTag: null, projectId: null, kind: "conversation" as const, namedBy: null, movedToId: null, partition: "personal" as const, lastSeq: 0, createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(), pinnedAt: null, archivedAt: null, replyState: null, needsYou: false };

  async function openForm(props: { sessionId?: string; from?: Parameters<Real["NewTaskLayer"]>[0]["from"] } = {}, cap = "3.00") {
    const { NewTaskLayer, resetNewTaskDraft } = await real();
    resetNewTaskDraft();
    localStorage.clear();
    chats.sessions = [CHAT];
    vi.spyOn(api, "aliases").mockResolvedValue(ALIASES);
    vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 3 });
    vi.spyOn(api, "tasks").mockResolvedValue({ tasks: [], available: true });
    const onOpenChange = vi.fn();
    const view = render(<NewTaskLayer open onOpenChange={onOpenChange} {...props} />);
    const dialog = await screen.findByRole("dialog", { name: "New task" });
    await waitFor(() => expect(within(dialog).getByRole("textbox", { name: "Budget cap" })).toHaveValue(cap));
    return { dialog, onOpenChange, view, NewTaskLayer };
  }
  const field = (dialog: HTMLElement, name: string) => within(dialog).getByRole("textbox", { name });
  const openRepos = async (dialog: HTMLElement) => {
    fireEvent.click(within(dialog).getByRole("button", { name: /^Repo / }));
    return screen.findByRole("dialog", { name: "Repo" });
  };
  /** Types or pastes a repo in the picker's list, and picks it. */
  const useRepo = async (dialog: HTMLElement, address: string) => {
    const list = await openRepos(dialog);
    fireEvent.change(within(list).getByRole("combobox"), { target: { value: address } });
    fireEvent.click(within(list).getByRole("option", { name: /^Use / }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Repo" })).toBeNull());
  };

  it("asks for the task first, then the chat, the repo and branch, the alias, the cap and the fixed review, and Plan with no task says so on the field", async () => {
    const { dialog } = await openForm();
    await waitFor(() => expect(field(dialog, "Task")).toHaveFocus());
    const names = within(dialog).getAllByRole("textbox").map((el) => el.getAttribute("aria-label") ?? document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.textContent ?? (el as HTMLInputElement).labels?.[0]?.textContent);
    expect(names).toEqual(["Task", "Budget cap"]);
    // Without a repo there's no branch to say.
    expect(within(dialog).getByRole("button", { name: "Repo No repo" })).toHaveAccessibleDescription("Optional. Without one, it starts in an empty folder.");
    expect(within(dialog).getByRole("button", { name: "Chat New chat" })).toHaveAccessibleDescription("The plan, questions and changes stay with this chat.");
    const alias = within(dialog).getByRole("radiogroup", { name: "Alias" });
    expect(within(alias).getByRole("radio", { name: /coding/i })).toHaveAttribute("aria-checked", "true");
    // The helper is under the chips. (FilterChipGroup puts aria-describedby on its wrapper, not the radio group: a Unicron gap.)
    expect(within(dialog).getByText("Tasks never use a provider that may train on prompts.")).toBeTruthy();
    expect(within(dialog).getByRole("group", { name: "Review" }).textContent).toContain("Always");
    expect(within(dialog).queryByRole("switch")).toBeNull();
    const plan = screen.getByRole("button", { name: "Plan" });
    expect(field(dialog, "Task")).not.toHaveAttribute("aria-invalid");
    fireEvent.click(plan);
    expect(field(dialog, "Task")).toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).getByText("Enter a task.")).toBeTruthy();
  });

  it("mirrors the task's first line in the title, and names only the repo above it, so New task is said once", async () => {
    const { dialog } = await openForm();
    expect(within(dialog).getAllByText("New task")).toHaveLength(1);
    fireEvent.change(field(dialog, "Task"), { target: { value: "Rotate the Vale IMAP token\n- find it" } });
    expect(within(dialog).getByText("Rotate the Vale IMAP token")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "New task" })).toBeTruthy();
    await useRepo(dialog, "https://github.com/snds/lockdown.git");
    expect(within(dialog).getAllByText("snds/lockdown")).toHaveLength(2);
    expect(field(dialog, "Branch")).toHaveValue("main");
  });

  it("takes a repo that isn't listed as an address, and refuses one with a login or inside this server", async () => {
    const { dialog } = await openForm();
    const list = await openRepos(dialog);
    const find = within(list).getByRole("combobox");
    for (const bad of ["http://github.com/snds/x.git", "https://localhost/x.git", "https://me:secret@github.com/x.git"]) {
      fireEvent.change(find, { target: { value: bad } });
      expect(within(list).getByRole("status").textContent).toContain("https address outside this server");
      expect(within(list).queryByRole("option")).toBeNull();
    }
    fireEvent.change(find, { target: { value: "nothing here" } });
    expect(within(list).getByRole("status").textContent).toBe("No match. Paste its address to use it.");
    const { typedRepo } = await vi.importActual<typeof import("./repo-picker")>("./repo-picker");
    for (const typed of ["snds/x", "github.com/snds/x", "git@github.com:snds/x"]) expect(typedRepo(typed), typed).toBe("https://github.com/snds/x");
    expect(typedRepo("https://gitlab.com/a/b.git")).toBe("https://gitlab.com/a/b.git");
    expect(typedRepo("lockdown")).toBeNull();
  });

  describe("on one computer", () => {
    const here = { repos: [{ repo: "acme/app", branch: "trunk", folder: "~/Work/app", kind: "work" }, { repo: "ana/site", branch: "main", folder: "~/Projects/site", kind: "personal" }], accounts: [{ login: "ana", kind: "personal" }, { login: "ana-acme", kind: "work" }] };
    const sent: unknown[] = [];
    let refuse = false;
    beforeEach(() => {
      sent.length = 0;
      refuse = false;
      vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        if (!url.endsWith("/this-computer/tools/repos")) return Response.json({ projects: [] });
        if (init?.method !== "POST") return Response.json(here);
        sent.push(JSON.parse(String(init.body)));
        return refuse ? Response.json({ error: { code: "conflict", message: "GitHub didn't take that name." } }, { status: 409 }) : Response.json({ repo: "ana-acme/new-thing", branch: "main" }, { status: 201 });
      }));
    });
    afterEach(() => vi.unstubAllGlobals());
    const onThisComputer = async (ui: (Layer: Real["NewTaskLayer"]) => ReactNode) => {
      const { NewTaskLayer, resetNewTaskDraft } = await real();
      resetNewTaskDraft();
      localStorage.clear();
      vi.spyOn(api, "aliases").mockResolvedValue(ALIASES);
      vi.spyOn(api, "spendCaps").mockResolvedValue({ dailyUsd: 10, taskUsd: 3 });
      vi.spyOn(api, "tasks").mockResolvedValue({ tasks: [task({ repo: { remote: "https://github.com/ana/site.git", baseRef: "dev" } })], available: true });
      render(<ViewerProvider value="you@this-computer.local">{ui(NewTaskLayer)}</ViewerProvider>);
      return screen.findByRole("dialog", { name: "New task" });
    };

    it("lists the repos found here once each, and picking one fills in its branch", async () => {
      const dialog = await onThisComputer((Layer) => <Layer open onOpenChange={() => {}} />);
      const list = await openRepos(dialog);
      expect(await within(list).findByRole("option", { name: /acme\/app.*Work/ })).toBeTruthy();
      await waitFor(() => expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["New repo", "No repo", "ana/site", "acme/appWork"]));
      fireEvent.click(within(list).getByRole("option", { name: /acme\/app/ }));
      expect(await within(dialog).findByRole("button", { name: "Repo acme/app" })).toBeTruthy();
      expect(field(dialog, "Branch")).toHaveValue("trunk");
    });

    it("makes a new repo, private in the personal account unless told otherwise, and picks it without planning", async () => {
      const dialog = await onThisComputer((Layer) => <Layer open onOpenChange={() => {}} />);
      const createTask = vi.spyOn(api, "createTask");
      fireEvent.change(field(dialog, "Task"), { target: { value: "Say hello" } });
      const list = await openRepos(dialog);
      await within(list).findByRole("option", { name: "New repo" });
      fireEvent.change(within(list).getByRole("combobox"), { target: { value: "new thing" } });
      fireEvent.click(within(list).getByRole("option", { name: "New repo “new thing”" }));
      const form = await screen.findByRole("dialog", { name: "New repo" });
      expect(within(form).getByRole("textbox", { name: "Name" })).toHaveValue("new-thing");
      expect(within(form).getByRole("radio", { name: "Private" })).toHaveAttribute("aria-checked", "true");
      expect(within(form).getByRole("radio", { name: /ana · Personal/ })).toHaveAttribute("aria-checked", "true");
      expect(sent).toEqual([]);
      refuse = true;
      fireEvent.click(within(form).getByRole("button", { name: "Create" }));
      expect(await within(form).findByText("GitHub didn't take that name.")).toBeTruthy();
      refuse = false;
      fireEvent.click(within(form).getByRole("radio", { name: /ana-acme/ }));
      fireEvent.click(within(form).getByRole("button", { name: "Create" }));
      expect(await within(dialog).findByRole("button", { name: "Repo ana-acme/new-thing" })).toBeTruthy();
      expect(sent.at(-1)).toEqual({ login: "ana-acme", name: "new-thing", private: true });
      expect(createTask).not.toHaveBeenCalled();
    });
  });

  it("refuses a cap out of range before sending anything", async () => {
    const { dialog } = await openForm({ sessionId: SESSION });
    const make = vi.spyOn(api, "createTask");
    fireEvent.change(field(dialog, "Task"), { target: { value: "Say hello" } });
    await useRepo(dialog, "https://github.com/snds/x.git");
    for (const bad of ["12", "1.234", "-1", "two"]) {
      fireEvent.change(field(dialog, "Budget cap"), { target: { value: bad } });
      fireEvent.click(screen.getByRole("button", { name: "Plan" }));
      expect(field(dialog, "Budget cap")).toHaveAccessibleDescription(/From \$0 to \$10, in whole cents\./);
      fireEvent.keyDown(field(dialog, "Task"), { key: "Enter", ctrlKey: true });
    }
    fireEvent.blur(field(dialog, "Budget cap"));
    expect(field(dialog, "Budget cap")).toHaveAttribute("aria-invalid", "true");
    expect(make).not.toHaveBeenCalled();
  });

  it("makes the new chat first and keeps it chosen, so a task refused after New chat leaves exactly one chat", async () => {
    const { dialog } = await openForm();
    chats.sessions = [];
    const made = { ...CHAT, title: "Say hello" };
    const createSession = vi.spyOn(api, "createSession").mockResolvedValue(made);
    const createTask = vi.spyOn(api, "createTask").mockRejectedValueOnce(new (await import("../chat/api")).ApiFailure(400, "Check the task: what to do, and an https repo with a branch.")).mockResolvedValueOnce(task());
    fireEvent.change(field(dialog, "Task"), { target: { value: "Say hello" } });
    await useRepo(dialog, "https://github.com/snds/x.git");
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    expect(await within(dialog).findByText("Check the task: what to do, and an https repo with a branch.")).toBeTruthy();
    expect(field(dialog, "Task")).toHaveValue("Say hello");
    expect(within(dialog).getByRole("button", { name: "Chat Say hello" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    await waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(createSession).toHaveBeenCalledWith("Say hello", "personal");
    expect(createTask).toHaveBeenLastCalledWith(SESSION, { instructions: "Say hello", repo: { remote: "https://github.com/snds/x.git", baseRef: "main" }, policy: "auto", urgent: false });
  });

  it("plans a task with no repo: the field is optional, and it sends none", async () => {
    const { dialog } = await openForm({ sessionId: SESSION });
    const createTask = vi.spyOn(api, "createTask").mockResolvedValue(task({ repo: null }));
    expect(within(dialog).getByText("Optional. Without one, it starts in an empty folder.")).toBeTruthy();
    fireEvent.change(field(dialog, "Task"), { target: { value: "Write a haiku about trash day" } });
    expect(screen.getByRole("button", { name: "Plan" })).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    expect(createTask).toHaveBeenCalledWith(SESSION, { instructions: "Write a haiku about trash day", repo: null, policy: "auto", urgent: false });
  });

  it("sends the alias and the cap when they differ from what the server would choose", async () => {
    const { dialog } = await openForm({ sessionId: SESSION });
    const createTask = vi.spyOn(api, "createTask").mockResolvedValue(task());
    fireEvent.change(field(dialog, "Task"), { target: { value: "Say hello" } });
    await useRepo(dialog, "https://github.com/snds/x.git");
    fireEvent.click(within(dialog).getByRole("radio", { name: /strongest/i }));
    fireEvent.change(field(dialog, "Budget cap"), { target: { value: "4.5" } });
    fireEvent.keyDown(field(dialog, "Task"), { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    expect(createTask).toHaveBeenCalledWith(SESSION, expect.objectContaining({ alias: "strongest", spendCapUsd: 4.5 }));
  });

  it("fills every field from New task from this one, sends its plan, and Clear drops the plan", async () => {
    const earlier = task({ state: "stopped", title: "Migrate vault login", instructions: "Migrate vault login", plan: ["a", "b", "c", "d"], alias: "strongest", spendCapUsd: 5, repo: { remote: "https://github.com/snds/lockdown.git", baseRef: "dev" } });
    const { dialog } = await openForm({ from: earlier }, "5.00");
    expect(field(dialog, "Task")).toHaveValue("Migrate vault login");
    expect(field(dialog, "Branch")).toHaveValue("dev");
    expect(field(dialog, "Budget cap")).toHaveValue("5.00");
    expect(within(dialog).getByRole("button", { name: "Chat Repo work" })).toBeTruthy();
    expect(within(dialog).getByText("4 steps · from Migrate vault login")).toBeTruthy();
    const createTask = vi.spyOn(api, "createTask").mockResolvedValue(task());
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    expect(createTask).toHaveBeenCalledWith(SESSION, expect.objectContaining({ plan: ["a", "b", "c", "d"], alias: "strongest", spendCapUsd: 5 }));
  });

  it("drops the earlier plan on Clear, so the server plans afresh", async () => {
    const earlier = task({ state: "failed", title: "Migrate", plan: ["a", "b"], id: "22222222-2222-4222-8222-000000000009" });
    const { dialog } = await openForm({ from: earlier }, "2.00");
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear" }));
    expect(within(dialog).queryByText(/steps · from/)).toBeNull();
    const createTask = vi.spyOn(api, "createTask").mockResolvedValue(task());
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    await waitFor(() => expect(createTask).toHaveBeenCalled());
    expect(createTask.mock.calls[0]![1]).not.toHaveProperty("plan");
  });

  it("keeps the draft when closed another way, and Cancel discards it", async () => {
    const { dialog, onOpenChange, view, NewTaskLayer } = await openForm();
    fireEvent.change(field(dialog, "Task"), { target: { value: "Half a thought" } });
    view.rerender(<NewTaskLayer open={false} onOpenChange={onOpenChange} />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New task" })).toBeNull());
    view.rerender(<NewTaskLayer open onOpenChange={onOpenChange} />);
    const again = await screen.findByRole("dialog", { name: "New task" });
    expect(field(again, "Task")).toHaveValue("Half a thought");
    fireEvent.click(within(again).getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    view.rerender(<NewTaskLayer open={false} onOpenChange={onOpenChange} />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New task" })).toBeNull());
    view.rerender(<NewTaskLayer open onOpenChange={onOpenChange} />);
    expect(field(await screen.findByRole("dialog", { name: "New task" }), "Task")).toHaveValue("");
  });
});

describe("plan review (Warpcore U-12)", () => {
  const renderPlan = (over: Partial<TaskView> = {}, blocked: string | null = null) => {
    const onChange = vi.fn();
    const openChat = vi.fn();
    render(<TaskPlan task={task({ plan: ["Find it", "Fix it", "Test it"], ...over })} blocked={blocked} chrome={false} inset={false} onChange={onChange} onBack={() => {}} onOpenChat={openChat} />);
    return { onChange, openChat, plan: screen.getByRole("list", { name: "Plan" }) };
  };
  const step = (n: number) => screen.getByRole("textbox", { name: `Step ${n}` });

  it("lists the steps as fields with their number and Remove, under Plan with its count, with Runs with open", () => {
    const { plan } = renderPlan();
    expect(within(plan).getAllByRole("textbox").map((el) => (el as HTMLTextAreaElement).value)).toEqual(["Find it", "Fix it", "Test it"]);
    expect(within(plan).getAllByRole("listitem")[0]!.textContent).toContain("1");
    expect(screen.getByRole("button", { name: "Remove step 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Runs with/ })).toHaveAttribute("aria-expanded", "true");
    const start = screen.getByRole("button", { name: "Start" });
    expect(start).toHaveAttribute("data-variant", "default");
    expect(screen.getByRole("button", { name: "Cancel task" })).toHaveAttribute("data-variant", "secondary");
    expect(screen.getByRole("button", { name: "Open chat" })).toHaveAttribute("data-variant", "secondary");
  });

  it("edits, adds and removes steps; after a remove, focus moves to the step that took its place", async () => {
    renderPlan();
    fireEvent.change(step(2), { target: { value: "Fix it well" } });
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    await waitFor(() => expect(step(4)).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "Remove step 1" }));
    await waitFor(() => expect(step(1)).toHaveFocus());
    expect(step(1)).toHaveValue("Fix it well");
    fireEvent.click(screen.getByRole("button", { name: "Remove step 3" }));
    await waitFor(() => expect(step(2)).toHaveFocus());
  });

  it("moves to the next step on Enter", () => {
    renderPlan();
    step(1).focus();
    fireEvent.keyDown(step(1), { key: "Enter" });
    expect(step(2)).toHaveFocus();
  });

  it("keeps Remove focusable and off at one step, and Add step off at 30, each with its reason", () => {
    renderPlan({ plan: ["Only"] });
    const remove = screen.getByRole("button", { name: "Remove step 1" });
    expect(remove).toHaveAttribute("aria-disabled", "true");
    expect(remove).toHaveAccessibleDescription(ONE_STEP);
    cleanup();
    renderPlan({ plan: Array.from({ length: 30 }, (_, n) => `Step ${n + 1}`) });
    const add = screen.getByRole("button", { name: "Add step" });
    expect(add).toHaveAttribute("aria-disabled", "true");
    expect(add).toHaveAccessibleDescription(STEPS_AT_MOST);
  });

  it("saves changed steps, empty ones dropped, then starts", async () => {
    const save = vi.spyOn(api, "updateTask").mockResolvedValue(task());
    const start = vi.spyOn(api, "startTask").mockResolvedValue(task({ state: "queued" }));
    const { onChange } = renderPlan();
    fireEvent.change(step(3), { target: { value: "  " } });
    fireEvent.change(step(2), { target: { value: "Fix it twice" } });
    fireEvent.keyDown(step(1), { key: "Enter", metaKey: true });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ state: "queued" })));
    expect(save).toHaveBeenCalledWith(TASK, { plan: ["Find it", "Fix it twice"] });
    expect(start).toHaveBeenCalledWith(TASK, "ask");
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(start.mock.invocationCallOrder[0]!);
  });

  it("starts without saving when nothing changed", async () => {
    const save = vi.spyOn(api, "updateTask");
    const start = vi.spyOn(api, "startTask").mockResolvedValue(task({ state: "queued" }));
    renderPlan();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(start).toHaveBeenCalledWith(TASK, "ask"));
    expect(save).not.toHaveBeenCalled();
  });

  it("saves Done when, and starts without asking once that's picked, which this device keeps", async () => {
    localStorage.removeItem("warpcore.taskAutonomy");
    const save = vi.spyOn(api, "updateTask").mockResolvedValue(task());
    const start = vi.spyOn(api, "startTask").mockResolvedValue(task({ state: "queued" }));
    renderPlan();
    fireEvent.change(screen.getByRole("textbox", { name: "Done when" }), { target: { value: "The tests pass" } });
    fireEvent.click(screen.getByRole("button", { name: "How it runs" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Don't ask" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start, don't ask" }));
    await waitFor(() => expect(start).toHaveBeenCalledWith(TASK, "auto"));
    expect(save).toHaveBeenCalledWith(TASK, { doneWhen: "The tests pass" });
    expect(localStorage.getItem("warpcore.taskAutonomy")).toBe("auto");
    localStorage.removeItem("warpcore.taskAutonomy");
  });

  it("holds Start, focusable, when every step is empty or the server can't run tasks", () => {
    renderPlan({ plan: ["", " "] });
    expect(screen.getByRole("button", { name: "Start" })).toHaveAccessibleDescription(EVERY_STEP_EMPTY);
    cleanup();
    const start = vi.spyOn(api, "startTask");
    renderPlan({}, CANT_RUN);
    const off = screen.getByRole("button", { name: "Start" });
    expect(off).toHaveAttribute("aria-disabled", "true");
    expect(off).toHaveAccessibleDescription(CANT_RUN);
    fireEvent.click(off);
    expect(start).not.toHaveBeenCalled();
  });

  it("gives the server's own reason when there's something to do about it", () => {
    expect(cantRun({ tasks: [], available: true })).toBeNull();
    expect(cantRun({ tasks: [], available: false })).toBe(CANT_RUN);
    expect(cantRun({ tasks: [], available: false, unavailable: "Sign in to Claude Code." })).toBe("Sign in to Claude Code.");
  });

  it("says a failed start in the server's words, and keeps the steps", async () => {
    vi.spyOn(api, "startTask").mockRejectedValue(new (await import("../chat/api")).ApiFailure(409, "It has already started, so its plan is set."));
    renderPlan();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect((await screen.findByRole("alert")).textContent).toBe("It has already started, so its plan is set.");
    expect(step(1)).toHaveValue("Find it");
  });

  it("asks before Cancel task, with focus on Cancel; Cancel decides nothing", async () => {
    const stop = vi.spyOn(api, "taskAction");
    renderPlan();
    fireEvent.click(screen.getByRole("button", { name: "Cancel task" }));
    const ask = await screen.findByRole("alertdialog", { name: "Cancel this task?" }).catch(() => screen.getByRole("dialog", { name: "Cancel this task?" }));
    await waitFor(() => expect(within(ask).getByRole("button", { name: "Cancel" })).toHaveFocus());
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(stop).not.toHaveBeenCalled();
  });

  it("is TaskDetail's planned state, headed Planned with its repo and branch, and never yellow", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ instructions: "Say hello\nand mean it" }), trace: [] });
    vi.spyOn(api, "tasks").mockResolvedValue({ tasks: [], available: true });
    const { container } = render(withPanel(<TaskDetail taskId={TASK} layout="page" />));
    expect(await screen.findByText("Planned · snds/warpcore · main")).toBeTruthy();
    expect(screen.getByText("and mean it")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Plan" })).toBeTruthy();
    expect(container.querySelector("[data-needs-you], [data-slot=needs-you]")).toBeNull();
  });
});
