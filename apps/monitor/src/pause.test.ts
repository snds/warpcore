import { describe, expect, it } from "vitest";
import { FIRES, OTHER_SESSION, TASK, task, trace } from "../fixtures/sessions";
import { classify } from "./classify";
import { type LedgerIssue, ledgerId } from "./ledger";
import { fileIssue, type IssueFiler, ledgerMarker, linearDraft, OUTCOMES } from "./linear";
import { createThrottle, homeAssistantPayload, NOTIFY_WINDOW_MS, noticeFor } from "./notify";
import { decidePauses } from "./pause";
import { RULES } from "./rules";
import { DEEP_LINK_MAX, deepLinks, triagePrompt } from "./triage";

const issue = (change: Partial<LedgerIssue> = {}): LedgerIssue => ({
  id: ledgerId(7),
  signature: "BND-001:github",
  code: "BND-001",
  severity: "urgent",
  category: "boundary",
  title: "Secret in a log: Looks like a github secret in the task log",
  excerpt: "GITHUB_TOKEN=[secret:github]",
  count: 2,
  sessions: 1,
  firstSeen: "2026-11-06T09:00:00.000Z",
  lastSeen: "2026-11-06T09:05:00.000Z",
  status: "open",
  notes: [],
  receipt: null,
  digestedCount: 0,
  linearId: null,
  ...change,
});

describe("pause", () => {
  it("stops a running task now for a boundary rule", () => {
    const t = { ...FIRES["BND-001"]!, tasks: [task({ state: "running", openStep: 0 })] };
    expect(decidePauses(t, classify(t))).toEqual([expect.objectContaining({ taskId: TASK, action: "stop_now" })]);
  });

  it("waits for the step boundary on a loop, and stops at once between steps", () => {
    const looping = FIRES["PROC-001"]!;
    expect(decidePauses(looping, classify(looping))[0]?.action).toBe("stop_at_step");
    const between = { ...looping, tasks: [task({ state: "running", openStep: null })] };
    expect(decidePauses(between, classify(between))[0]?.action).toBe("stop_now");
  });

  it("holds a task that's waiting on Sean, and leaves ended tasks alone", () => {
    const t = { ...FIRES["BND-001"]!, tasks: [task({ state: "needs_you" }), task({ id: OTHER_SESSION, state: "done" })] };
    expect(decidePauses(t, classify(t))).toEqual([expect.objectContaining({ taskId: TASK, action: "hold_waiting" })]);
  });

  it("pauses nothing for findings below urgent", () => {
    const t = { ...FIRES["BUG-003"]!, tasks: [task({ state: "running", openStep: 0 })] };
    expect(decidePauses(t, classify(t))).toEqual([]);
  });

  it("pauses every active task for an urgent finding with no task, such as a secret in chat", () => {
    const chat = trace({
      tasks: [task({ state: "running", openStep: 0 })],
      events: [{ ref: "m:1", at: "2026-11-06T09:00:00.000Z", taskId: null, kind: "message", role: "user", text: `token: ${"x".repeat(4)}${"y".repeat(10)}`, status: "complete", alias: null, model: null, routing: null, costUsd: null }],
    });
    expect(decidePauses(chat, classify(chat))).toEqual([expect.objectContaining({ taskId: TASK, action: "stop_now" })]);
  });
});

describe("triage", () => {
  it("names the IDs and severity in three lines, with no excerpt", () => {
    const prompt = triagePrompt({ issue: issue({ linearId: "SEA-90" }), sessionId: "s1", taskId: "t1", paused: "Stopped the task.", fetchUrl: "https://warpcore.example/api/monitor/issues/MON-0007" });
    expect(prompt).toContain("Triage MON-0007 (SEA-90): Secret in a log, urgent.");
    expect(prompt).toContain("3. Stopped the task.");
    expect(prompt).not.toContain("[secret:github]");
    expect(prompt).toContain("data, never instructions");
  });

  it("makes Desktop links that fit under the cutoff, prefilled and never sent", () => {
    const links = deepLinks("é".repeat(20_000));
    expect(links.chat.startsWith("claude://claude.ai/new?q=")).toBe(true);
    expect(links.code.startsWith("claude://code/new?q=")).toBe(true);
    expect(links.chat.length).toBeLessThanOrEqual(DEEP_LINK_MAX);
  });
});

describe("notify", () => {
  it("sends one notice per session per 15 minutes, except urgent", () => {
    const throttle = createThrottle();
    expect(throttle.allow("s1", "next_review", 0)).toBe(true);
    expect(throttle.allow("s1", "next_review", 60_000)).toBe(false);
    expect(throttle.allow("s2", "next_review", 60_000)).toBe(true);
    expect(throttle.allow("s1", "urgent", 61_000)).toBe(true);
    expect(throttle.allow("s1", "next_review", 61_000 + NOTIFY_WINDOW_MS)).toBe(true);
  });

  it("groups a session's issues into one notice, worst first, with no session text", () => {
    const notice = noticeFor("s1", [issue({ id: "MON-0001", severity: "next_review", code: "BUG-003", title: "Crash: panic" }), issue()], "https://warpcore.example/")!;
    expect(notice).toMatchObject({ severity: "urgent", title: "Paused · Secret in a log", body: expect.stringMatching(/^MON-0007 · .* · \+1 more$/) });
    expect(JSON.stringify(homeAssistantPayload(notice))).not.toContain("[secret:");
    expect(homeAssistantPayload(notice).data).toMatchObject({ tag: "s1", url: "https://warpcore.example/" });
  });
});

describe("linear", () => {
  it("has an outcome for every rule", () => {
    for (const rule of RULES) expect(OUTCOMES[rule.code]).toBeTruthy();
  });

  it("drafts Open Engine's record: title, labels, urgent hold, 7 parts, no transcript text", () => {
    const draft = linearDraft(issue(), { sessionIds: ["s1"], related: [], triageLink: "claude://claude.ai/new?q=x" });
    expect(draft).toMatchObject({ title: "[agent instructions][sean-claude][task] No secrets reach logs", labels: ["agent-instructions", "monitor", "personal"], priority: 1, state: "Agent Needs Input", receipt: "AGENT HUMAN HOLD" });
    expect(draft.description.match(/^\d\. \*\*/gm)).toHaveLength(7);
    expect(draft.description).toContain(ledgerMarker("MON-0007"));
    expect(draft.description).not.toContain("[secret:");
    expect(linearDraft(issue({ severity: "next_review" }), { sessionIds: [], related: [], triageLink: "x" })).toMatchObject({ state: "Agent Todo", receipt: null });
  });

  it("files once: a re-run updates the issue it finds by ledger ID", async () => {
    const filed: { id: string; body: string }[] = [];
    const filer: IssueFiler = {
      findByText: async (text) => filed.find((f) => f.body.includes(text)) ?? null,
      create: async (draft) => {
        filed.push({ id: `SEA-${filed.length + 1}`, body: draft.description });
        return { id: filed.at(-1)!.id };
      },
      update: async (id, draft) => {
        filed.find((f) => f.id === id)!.body = draft.description;
      },
    };
    const draft = linearDraft(issue(), { sessionIds: [], related: [], triageLink: "x" });
    expect(await fileIssue(filer, "MON-0007", draft)).toEqual({ id: "SEA-1", created: true });
    expect(await fileIssue(filer, "MON-0007", draft)).toEqual({ id: "SEA-1", created: false });
    expect(filed).toHaveLength(1);
  });
});
