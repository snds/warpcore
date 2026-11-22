import { describe, expect, it } from "vitest";
import { ATTENTION_ORDER, byAttention, recapOf, STATE_LOOK, WorkState, workStateOf } from "./states";
import type { TaskWaiting } from "./tasks";

const base = { title: "Fix the build", plan: ["Read the log", "Fix it", "Run the tests"], progress: null, stopping: false, outcome: null as string | null, resolution: null as "applied" | "rejected" | null, waiting: null as TaskWaiting | null, gaming: null };
const proposal: TaskWaiting = { kind: "proposal", summary: "s", files: [{ path: "a.ts", change: "modified" }, { path: "b.ts", change: "added" }], applyBlocked: null, applyAs: "push" };

describe("the one state set (T1.4, D.1)", () => {
  it("gives every state its own icon, so colour is never the only signal", () => {
    const icons = WorkState.options.map((s) => STATE_LOOK[s].icon);
    expect(new Set(icons).size).toBe(icons.length);
    expect(ATTENTION_ORDER[0]).toBe("waiting_on_you");
  });

  it("maps every task state in D.2's order", () => {
    expect(workStateOf({ ...base, state: "planned" })).toBe("draft");
    expect(workStateOf({ ...base, state: "queued" })).toBe("queued");
    expect(workStateOf({ ...base, state: "thinking" })).toBe("working");
    expect(workStateOf({ ...base, state: "working" })).toBe("working");
    expect(workStateOf({ ...base, state: "paused" })).toBe("waiting");
    expect(workStateOf({ ...base, state: "failed" })).toBe("failed");
    expect(workStateOf({ ...base, state: "needs_you", waiting: { kind: "question", question: "Which?", permission: false, expiresInMs: 1 } })).toBe("waiting_on_you");
    expect(workStateOf({ ...base, state: "needs_you", waiting: proposal })).toBe("ready_to_check");
    expect(workStateOf({ ...base, state: "done" })).toBe("quiet");
    expect(workStateOf({ ...base, state: "done", resolution: "applied" })).toBe("done");
    expect(workStateOf({ ...base, state: "stopped" })).toBe("done");
  });

  it("writes a recap line in plain words, within its limits (E.2)", () => {
    const allow = recapOf({ ...base, state: "needs_you", waiting: { kind: "question", question: "Allow registry.npmjs.org?", permission: true, expiresInMs: 1 } });
    expect(allow).toEqual({ state: "waiting_on_you", headline: "Fix the build", happened: "Asked a question", needsYou: "Allow registry.npmjs.org?" });
    expect(recapOf({ ...base, state: "needs_you", waiting: proposal })).toMatchObject({ happened: "Changed 2 files", needsYou: "Check the changes" });
    expect(recapOf({ ...base, state: "working", progress: { step: 2, of: 3 } })).toMatchObject({ happened: "Step 2 of 3: Fix it", needsYou: null });
    const long = recapOf({ ...base, state: "failed", title: "x ".repeat(80), outcome: "y ".repeat(120) });
    expect(long.headline.length).toBeLessThanOrEqual(60);
    expect(long.happened!.length).toBeLessThanOrEqual(100);
    expect(long.needsYou).toBe("Look at what failed");
  });

  it("orders the Board by group, then newest first", () => {
    const rows = [
      { id: "a", group: "quiet", updatedAt: "2026-11-21T10:00:00Z" },
      { id: "b", group: "waiting_on_you", updatedAt: "2026-11-20T10:00:00Z" },
      { id: "c", group: "working", updatedAt: "2026-11-21T09:00:00Z" },
      { id: "d", group: "waiting_on_you", updatedAt: "2026-11-21T08:00:00Z" },
    ] as const;
    expect([...rows].sort(byAttention).map((r) => r.id)).toEqual(["d", "b", "c", "a"]);
  });
});
