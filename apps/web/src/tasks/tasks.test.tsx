import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskTraceEntry, TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { ConversationPanelProvider, type ConversationPanelState } from "../chat/panel-state";
import { askedBeyond, stepStatuses, TaskDetail } from "./task-detail";
import { TaskReview } from "./task-review";
import { TaskPane } from "./task-pane";
import { TaskQuestion, timeLeftWords } from "./task-question";
import { FoldedRun, orbLabel, SpendBar, TaskOrb } from "./task-status";
import { activityOf, runOf, traceOf } from "./trace";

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
  const panel: ConversationPanelState = { placement: "beside", open: true, setOpen: () => {}, docId: null, setDocId: () => {}, showDoc: () => {}, pendingDoc: null, clearPendingDoc: () => {}, taskId: null, setTaskId: () => {}, showTask: () => {}, pendingTask: null, clearPendingTask: () => {}, requestDoc: () => {}, pendingCreate: null, requestCreate: () => {}, clearPendingCreate: () => {}, viewer: null, ...over };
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

  it("shows spend against the cap as a budget bar", () => {
    render(<SpendBar spent={1.9} cap={2} />);
    const bar = screen.getByRole("progressbar", { name: "Spend" });
    expect(bar).toHaveAttribute("aria-valuetext", "$1.90 of $2.00");
    expect(bar).toHaveAttribute("data-variant", "segmented");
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

describe("task pane", () => {
  it("shows the plan to edit, and starts only when asked", async () => {
    vi.spyOn(api, "tasks").mockResolvedValue({ tasks: [task()], available: true });
    vi.spyOn(api, "updateTaskPlan").mockResolvedValue(task({ plan: ["Say hello", "Say goodbye"] }));
    const start = vi.spyOn(api, "taskAction").mockResolvedValue(task({ state: "queued" }));
    render(withPanel(<TaskPane sessionId={SESSION} />));
    const plan = await screen.findByRole("list", { name: "Plan" });
    expect(within(plan).getByRole("textbox", { name: "Step 1" })).toHaveValue("Say hello");
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Step" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Step 2" }), { target: { value: "Say goodbye" } });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(start).toHaveBeenCalledWith(TASK, "start"));
    expect(api.updateTaskPlan).toHaveBeenCalledWith(TASK, ["Say hello", "Say goodbye"]);
  });

  it("puts a question inside the task, and answers it there", async () => {
    vi.spyOn(api, "tasks").mockResolvedValue({ tasks: [task({ state: "needs_you", elapsedMs: 4000, waiting: { kind: "question", question: "Can I install vitest?", permission: true, expiresInMs: 600_000 } })], available: true });
    const answer = vi.spyOn(api, "answerTask").mockResolvedValue(task({ state: "queued" }));
    render(withPanel(<TaskPane sessionId={SESSION} />));
    fireEvent.click(await screen.findByRole("button", { name: "Always for warpcore" }));
    await waitFor(() => expect(answer).toHaveBeenCalledWith(TASK, { how: "always" }));
  });

  it("shows a task held for a game as paused, and one moved for a game with where it went", async () => {
    const since = new Date(0).toISOString();
    vi.spyOn(api, "tasks").mockResolvedValue({
      tasks: [
        task({ state: "paused", stepsDone: 1, gaming: { how: "paused", fromAlias: "coding", since } }),
        task({ id: "33333333-3333-4333-8333-333333333333", title: "Fix the build", state: "working", progress: { step: 2, of: 3 }, alias: "coding-fallback", urgent: true, gaming: { how: "migrated", fromAlias: "coding", since } }),
      ],
      available: true,
    });
    render(withPanel(<TaskPane sessionId={SESSION} />));
    expect(await screen.findByRole("img", { name: "Paused" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Paused while the desktop games. It goes on when the game ends." })).toBeTruthy();
    const moved = screen.getByRole("img", { name: "Moved from coding to coding-fallback for a game. It finishes there." });
    expect(moved.textContent).toContain("coding-fallback");
    // Held, it can still be stopped.
    expect(screen.getAllByRole("button", { name: "Stop task" })).toHaveLength(2);
  });

  it("shows a running task's progress, and a stop that waits for the run", async () => {
    vi.spyOn(api, "tasks").mockResolvedValue({ tasks: [task({ state: "working", progress: { step: 2, of: 3 }, elapsedMs: 42_000, stopping: true })], available: true });
    render(withPanel(<TaskPane sessionId={SESSION} />));
    expect(await screen.findByRole("img", { name: "Stopping" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stopping" })).toBeDisabled();
  });
});

describe("task review (moved from the detail: approving happens at /tasks/<id>/review)", () => {
  it("lists the changes, opens a diff, and explains why Accept is off", async () => {
    vi.spyOn(api, "task").mockResolvedValue({
      task: task({ state: "needs_you", stepsDone: 1, waiting: { kind: "proposal", summary: "Added hello", files: [{ path: "hello.txt", change: "added" }], applyBlocked: "Accept needs a GitHub token on the server. Save the patch to apply it yourself.", applyAs: "pull_request" } }),
      trace: [entry(1, { type: "proposal", step: 0, proposalId: "p", summary: "Added hello", diff: "" })],
    });
    vi.spyOn(api, "taskDiff").mockResolvedValue(DIFF);
    const reject = vi.spyOn(api, "taskAction").mockResolvedValue(task({ state: "done", resolution: "rejected" }));
    render(<TaskReview taskId={TASK} layout="page" />);
    const changes = await screen.findByRole("region", { name: "Changes" });
    fireEvent.click(await within(changes).findByRole("button", { name: /hello\.txt/ }));
    expect(within(changes).getByLabelText("Diff").textContent).toContain("+hi");
    expect(within(changes).getByRole("button", { name: "Accept" })).toBeDisabled();
    expect(within(changes).getByText("Accept needs a GitHub token on the server. Save the patch to apply it yourself.", { selector: ".sr-only" })).toBeTruthy();
    fireEvent.click(within(changes).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(reject).toHaveBeenCalledWith(TASK, "reject"));
  });

  it("accepts when it can, saying where the changes go; the ended task then links to them", async () => {
    const waiting = task({ state: "needs_you", waiting: { kind: "proposal", summary: "Added hello", files: [{ path: "hello.txt", change: "added" }], applyBlocked: null, applyAs: "push" } });
    const applied = task({ state: "done", resolution: "applied", outcome: "Pushed to main.", resultUrl: "https://github.com/snds/warpcore/commit/0123456789abcdef0123456789abcdef01234567" });
    const shown = vi.spyOn(api, "task").mockResolvedValue({ task: waiting, trace: [entry(1, { type: "proposal", step: 0, proposalId: "p", summary: "Added hello", diff: "" })] });
    vi.spyOn(api, "taskDiff").mockResolvedValue(DIFF);
    const approve = vi.spyOn(api, "taskAction").mockResolvedValue(applied);
    render(<TaskReview taskId={TASK} layout="page" />);
    const changes = await screen.findByRole("region", { name: "Changes" });
    expect(within(changes).getByText("Push to main")).toBeTruthy();
    fireEvent.click(within(changes).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(approve).toHaveBeenCalledWith(TASK, "approve"));
    cleanup();
    shown.mockResolvedValue({ task: applied, trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    expect(await screen.findByRole("link", { name: "Commit" })).toHaveAttribute("href", applied.resultUrl);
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
  it("heads a task with its state, repo and branch, never a made-up number", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "working", progress: { step: 2, of: 3 }, spentUsd: 0.42, elapsedMs: 252_000 }), trace: RUNNING_TRACE });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    expect(await screen.findByText("Working // snds/warpcore // main")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Say hello" })).toBeTruthy();
  });

  it("shows a running task as its live row, Runs with, and its activity, with Stop and Open chat and no Pause", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "working", progress: { step: 2, of: 3 }, spentUsd: 0.42, elapsedMs: 252_000 }), trace: RUNNING_TRACE });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    const row = (await screen.findByText(/^Running 04:1\d$/)).closest("[data-slot=list-row]")!;
    expect(row.textContent).toContain("$0.42 of $2.00 // step 2 of 3");
    expect(row.querySelector("[data-slot=list-row-status]")?.textContent).toBe("Live");
    expect(screen.getByRole("button", { name: /Runs with/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Coding // $2.00 cap")).toBeTruthy();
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
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    await waitFor(() => expect(stop).toHaveBeenCalledWith(TASK, "stop"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop" })).toHaveAttribute("aria-busy", "true"));
    expect(screen.getByText(/^Stopping \/\//)).toBeTruthy();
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

  it("puts a waiting proposal's block at the foot: Review diff solid, Stop task quiet, Open chat above it", async () => {
    vi.spyOn(api, "task").mockResolvedValue({
      task: task({ state: "needs_you", plan: ["Write it", "Test it"], spentUsd: 1.6, waiting: { kind: "proposal", summary: "Added hello.", files: [{ path: "hello.txt", change: "added" }], applyBlocked: null, applyAs: "push" } }),
      trace: [entry(1, { type: "step_started", step: 0, title: "Write it" }), entry(2, { type: "step_done", step: 0, summary: "Wrote it." })],
    });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    const block = await screen.findByRole("region", { name: "Awaiting your review // 01 file" });
    expect(within(block).getByRole("button", { name: "Review diff" })).toHaveAttribute("data-variant", "needs-you");
    expect(within(block).getByRole("button", { name: "Stop task" })).toHaveAttribute("data-variant", "needs-you-text");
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
    expect(prompt.textContent).toContain("Question // denies in 28:00");
    expect(within(prompt).getByRole("button", { name: "Deny" })).toHaveAttribute("data-safe");
    expect(within(prompt).getByRole("button", { name: "Allow once" })).toBeTruthy();
    expect(within(prompt).getByRole("button", { name: "Always for warpcore" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open chat" })).toBeTruthy();
  });

  it("holds for the monitor with Triage and Go on", async () => {
    vi.spyOn(api, "task").mockResolvedValue({ task: task({ state: "needs_you", waiting: { kind: "monitor", issueId: "MON-0007", code: "BND-001", title: "A secret written to a log", triage: "claude://x", resumable: true } }), trace: [] });
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    const block = await screen.findByRole("region", { name: "Monitor // BND-001 // MON-0007" });
    expect(within(block).getByRole("button", { name: "Triage" })).toBeTruthy();
    expect(within(block).getByRole("button", { name: "Go on" })).toBeTruthy();
  });

  it("says when a task is gone", async () => {
    vi.spyOn(api, "task").mockRejectedValue(new Error("404"));
    render(withPanel(<TaskDetail taskId={TASK} layout="beside" />));
    expect(await screen.findByText("That task isn't here any more.")).toBeTruthy();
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
      { word: "Done", live: false },
      { word: "Running", live: true },
      { word: "Next", live: false },
      { live: false },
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
