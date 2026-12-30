import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { tasksAmongMessages } from "../chat/context-panel/state";
import { ContextControlsProvider, ConversationPanelProvider, type ContextControls, type ConversationPanelState } from "../chat/panel-state";
import { ViewerProvider } from "../shell/status";
import { mostFirst } from "./changed-files";
import { WorkCard } from "./work-card";

const chat = vi.hoisted(() => ({ answer: vi.fn(), retry: vi.fn() }));
vi.mock("../chat/conversation-state", async (actual) => ({ ...(await actual<object>()), useConversation: () => chat }));
const showChanges = vi.fn();
const controls = (tab: "changes" | "about" = "about"): ContextControls => ({ state: "open", ask: vi.fn(), tab, setTab: vi.fn(), changes: { taskId: null, path: null, n: 0 }, showChanges, full: false, setFull: vi.fn() });
const beside = { placement: "beside", open: true } as ConversationPanelState;

const TASK = "22222222-2222-4222-8222-222222222222";
const at = (minute: number) => new Date(Date.UTC(2026, 11, 26, 18, minute)).toISOString();
const task = (over: Partial<TaskView> = {}): TaskView => ({
  id: TASK,
  sessionId: "11111111-1111-4111-8111-111111111111",
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
  asked: true,
  sessionTitle: "Settings",
  title: "Make the settings page easier to read",
  instructions: "Make the settings page easier to read",
  plan: ["Read the page", "Group the settings", "Check it on a phone"],
  state: "working",
  stopping: false,
  progress: { step: 2, of: 3 },
  stepsDone: 1,
  alias: "coding",
  policy: "auto",
  urgent: false,
  doneWhen: null,
  autonomy: "auto",
  gaming: null,
  spendCapUsd: 2,
  spentUsd: null,
  repo: { remote: "https://github.com/snds/dsa.git", baseRef: "main" },
  projectTag: null,
  waiting: null,
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: null,
  elapsedMs: 240_000,
  createdAt: at(0),
  updatedAt: at(0),
  ...over,
});
const FILES = ["pnpm-lock.yaml", "a.css", "b.tsx", "c.tsx", "d.tsx"].map((path) => ({ path, change: "modified" as const }));
/** Its first file is the lockfile, with the most lines, so the order has something to put last. */
const DIFF = FILES.map(({ path }, i) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1,${5 - i} @@\n-old\n${"+new\n".repeat(5 - i)}`).join("");
const ready = (over: Partial<Extract<NonNullable<TaskView["waiting"]>, { kind: "proposal" }>> = {}) =>
  task({ state: "needs_you", waiting: { kind: "proposal", summary: "", files: FILES as never, applyBlocked: null, applyAs: "pull_request", ...over } });

const show = (it: TaskView, viewer = "you@this-computer.local", tab?: "changes") => {
  const onChange = vi.fn();
  render(
    <ViewerProvider value={viewer}>
      <ConversationPanelProvider value={beside}>
        <ContextControlsProvider value={controls(tab)}>
          <WorkCard task={it} onChange={onChange} />
        </ContextControlsProvider>
      </ConversationPanelProvider>
    </ViewerProvider>,
  );
  return { onChange, card: screen.getByRole("region", { name: it.title }) };
};

beforeEach(() => void vi.spyOn(api, "taskDiff").mockResolvedValue(DIFF));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("work asked for in a chat", () => {
  it("says which repo it's copied, which step it's on, and stops in one press", async () => {
    const stopped = task({ stopping: true });
    const stop = vi.spyOn(api, "taskAction").mockResolvedValue(stopped);
    const { card, onChange } = show(task());
    expect(screen.getByText(/so your files stay as they are/)).toHaveTextContent("snds/dsa");
    expect(within(card).getByRole("status")).toHaveTextContent("Step 2 of 3");
    expect(within(card).getAllByRole("listitem")[1]).toHaveAttribute("aria-current", "step");
    fireEvent.click(within(card).getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(stopped));
    expect(stop).toHaveBeenCalledWith(TASK, "stop");
  });

  it("with one step, says how long instead; on a server, promises nothing about this computer", () => {
    const { card } = show(task({ plan: ["Do it"], progress: null }), "sean@example.com");
    expect(within(card).getByRole("status")).toHaveTextContent("Working · 4 min");
    expect(within(card).queryByRole("list")).toBeNull();
    expect(screen.queryByText(/your files stay|You can leave/)).toBeNull();
  });

  it("asks its question with its answers, the recommended one first in weight", () => {
    const { card } = show(task({ state: "needs_you", waiting: { kind: "question", question: "Keep the old theme too?", permission: false, expiresInMs: 60_000, choices: [{ label: "Remove it", recommended: false }, { label: "Keep both", recommended: true }] } }));
    expect(within(card).getByRole("status")).toHaveTextContent("Waiting for your answer");
    expect(within(card).getByRole("button", { name: "Keep both" })).toHaveAttribute("data-variant", "default");
    fireEvent.click(within(card).getByRole("button", { name: "Keep both" }));
    expect(chat.answer).toHaveBeenCalledWith("Keep both");
  });

  it("shows its changes when they're ready: three files, the rest counted, See the changes first", async () => {
    const { card } = show(ready());
    expect(await within(card).findByText(/Ready for you · 5 files · \+15/)).toBeTruthy();
    const files = within(card).getByRole("list", { name: "Changed files" });
    expect(within(files).getAllByRole("listitem")).toHaveLength(4);
    expect(within(files).getAllByRole("listitem")[0]).toHaveTextContent("a.css");
    expect(within(files).getByText("2 more files")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "See the changes" }));
    expect(showChanges).toHaveBeenCalledWith(TASK);
    fireEvent.click(within(files).getByRole("button", { name: /b\.tsx/ }));
    expect(showChanges).toHaveBeenLastCalledWith(TASK, "b.tsx");
  });

  it("says who reviewed the changes, and opens what they found", async () => {
    const waiting = ready().waiting!;
    const reviews = [{ by: "front_end", passes: true, words: "" }, { by: "back_end", passes: false, words: "a.ts: no check." }, { by: "checker", passes: null, words: "" }];
    const { card } = show(task({ ...ready(), waiting: { ...waiting, reviews } as typeof waiting }));
    const list = within(card).getByRole("list", { name: "Reviews" });
    expect(within(list).getAllByRole("listitem").map((it) => it.textContent)).toEqual(["Back end found problemsa.ts: no check.", "Front end passed it", "Not reviewed by Checker"]);
    expect(within(list).getByText("a.ts: no check.")).not.toBeVisible();
    fireEvent.click(within(list).getByRole("button", { name: "Back end found problems" }));
    expect(within(list).getByText("a.ts: no check.")).toBeVisible();
  });

  it("shows the small things the Checker fixed", () => {
    const reviews = [{ by: "checker", passes: true, words: "", fixed: [{ path: "a.md", was: "Teh notes", now: "The notes" }] }];
    const { card } = show(task({ ...ready(), waiting: { ...ready().waiting!, reviews } as TaskView["waiting"] }));
    expect(within(card).getByText("Teh notes")).not.toBeVisible();
    fireEvent.click(within(card).getByRole("button", { name: "Checker fixed one small thing" }));
    expect(within(card).getByText("The notes")).toBeVisible();
  });

  it("says only what it is and how far while its changes stand beside it", () => {
    const { card } = show(ready(), undefined, "changes");
    expect(within(card).getByRole("status")).toHaveTextContent("Ready for you · 5 files");
    expect(within(card).queryByRole("list")).toBeNull();
    expect(within(card).queryByRole("button", { name: /changes|pull request|Discard/ })).toBeNull();
  });

  it("opens the pull request in one press, and asks before Discard", async () => {
    const done = task({ state: "done", resolution: "applied", resultUrl: "https://github.com/snds/dsa/pull/9" });
    const approve = vi.spyOn(api, "approveTask").mockResolvedValue(done);
    const reject = vi.spyOn(api, "taskAction").mockResolvedValue(task({ state: "done", resolution: "rejected" }));
    const { card, onChange } = show(ready());
    fireEvent.click(within(card).getByRole("button", { name: "Open pull request" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(done));
    expect(approve).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(within(card).getByRole("button", { name: "Discard" })).toBeEnabled());
    fireEvent.click(within(card).getByRole("button", { name: "Discard" }));
    expect(reject).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Discard these changes?" })).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(reject).toHaveBeenCalledWith(TASK, "reject"));
  });

  it("links what it sent, and offers another go when it failed", () => {
    const { card } = show(task({ state: "done", resolution: "applied", resultUrl: "https://github.com/snds/dsa/pull/9" }));
    expect(within(card).getByRole("status")).toHaveTextContent("Pull request open");
    expect(within(card).getByRole("link", { name: /Open on GitHub/ })).toHaveAttribute("href", "https://github.com/snds/dsa/pull/9");
    cleanup();
    show(task({ state: "failed", outcome: "Claude Code isn't signed in." }));
    expect(screen.getByText("Claude Code isn't signed in.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(chat.retry).toHaveBeenCalled();
  });

  it("puts what a tool wrote last, however much of it changed", () => {
    const file = (path: string, additions: number) => ({ path, state: "modified" as const, additions, deletions: 0 }) as never;
    expect([file("pnpm-lock.yaml", 900), file("a.ts", 1), file("b.ts", 40)].sort(mostFirst).map((it: { path: string }) => it.path)).toEqual(["b.ts", "a.ts", "pnpm-lock.yaml"]);
  });
});

describe("where the work stands in the chat", () => {
  const said = (id: string, minute: number) => ({ id, createdAt: at(minute) });
  it("keeps the newest at the foot until it's settled, then where it ended", () => {
    const messages = [said("m1", 0), said("m2", 5), said("m3", 9)];
    expect(tasksAmongMessages(messages, [task({ createdAt: at(1), updatedAt: at(2) })]).after.get("m3")).toHaveLength(1);
    expect(tasksAmongMessages(messages, [task({ createdAt: at(1), updatedAt: at(6), state: "done", resolution: "applied" })]).after.get("m2")).toHaveLength(1);
  });
  it("shows no card for a question that was only answered", () => {
    expect(tasksAmongMessages([said("m1", 0)], [task({ state: "done", resolution: null, waiting: null })]).after.size).toBe(0);
  });
});
