import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { TaskBlockHostProvider, TaskNeedsYouBlock } from "./task-block";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const task = (over: Partial<TaskView> = {}): TaskView => ({
  id: "22222222-2222-4222-8222-222222222222",
  sessionId: "11111111-1111-4111-8111-111111111111",
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
  asked: false,
  sessionTitle: "Repo work",
  title: "Explain the build",
  instructions: "Explain the build",
  plan: ["Read it"],
  state: "needs_you",
  stopping: false,
  progress: null,
  stepsDone: 1,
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
  waiting: { kind: "result", summary: "The build runs vite, then the bundle check." },
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: null,
  elapsedMs: null,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
  ...over,
});

describe("a result to check (D13, T1.7)", () => {
  it("shows what it said, and Mark done ends it", async () => {
    const done = task({ state: "done", waiting: null, outcome: "The build runs vite, then the bundle check." });
    const action = vi.spyOn(api, "taskAction").mockResolvedValue(done);
    const onChange = vi.fn();
    render(
      <TaskBlockHostProvider value={{ onChange, listen: true }}>
        <TaskNeedsYouBlock task={task()} />
      </TaskBlockHostProvider>,
    );
    expect(screen.getByText("Check the result")).toBeTruthy();
    expect(screen.getByText("The build runs vite, then the bundle check.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(done));
    expect(action).toHaveBeenCalledWith(task().id, "done");
  });
});
