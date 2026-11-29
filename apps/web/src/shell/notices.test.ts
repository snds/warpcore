import { describe, expect, it } from "vitest";
import type { TaskView } from "@warpcore/contracts";
import { pickTopNeedsYou, screenTaskOf, waitingKind } from "./needs-you";
import { BANNER_ORDER, DISMISSABLE_STRIPS, pickBanner, pickStrip, STRIP_ORDER, type StripKind } from "./notices";

/** Warpcore U-04: which strip, which banner, and the one yellow shape. */

const ALL_STRIPS = Object.fromEntries(STRIP_ORDER.map((kind) => [kind, true])) as Record<StripKind, boolean>;

const task = (n: number, waiting: TaskView["waiting"]): TaskView =>
  ({
    id: `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`,
    sessionId: "11111111-1111-4111-8111-111111111111",
    title: `Task ${n}`,
    state: "needs_you",
    waiting,
    updatedAt: new Date(Date.UTC(2026, 10, 12, 14, n)).toISOString(),
  }) as TaskView;

const QUESTION = task(1, { kind: "question", question: "Can I add a dev dependency?", permission: true, expiresInMs: 60_000 });
const REVIEW = task(2, { kind: "proposal", summary: "Six files", files: [], applyBlocked: null, applyAs: null });
const HOLD = task(3, { kind: "monitor", issueId: "MON-0007", code: "BND-001", title: "Secret in a log", triage: "claude://x", resumable: true });

describe("the phone's one strip", () => {
  it("is picked in the brief's order: offline, near the cap, new activity, finished, running, chat context", () => {
    // Paid models paused left the strips for a critical banner in Unicron 1.1, where a strip is never critical. Needs you
    // left them for Home's rows and the Home tab's mark (page review, shared fix 10).
    expect(STRIP_ORDER).toEqual(["offline", "spend-near-cap", "new-activity", "finished", "running", "chat-context"]);
    // With everything at once, each kind in turn wins once those above it have gone.
    const left = { ...ALL_STRIPS };
    const picked: StripKind[] = [];
    for (;;) {
      const kind = pickStrip(left);
      if (!kind) break;
      picked.push(kind);
      left[kind] = false;
    }
    expect(picked).toEqual([...STRIP_ORDER]);
  });

  it("each one beats every kind below it, and loses to every kind above it", () => {
    STRIP_ORDER.forEach((kind, at) => {
      for (const lower of STRIP_ORDER.slice(at + 1)) expect(pickStrip({ [kind]: true, [lower]: true })).toBe(kind);
    });
  });

  it("shows nothing while the keyboard is open, not even what waits on the person", () => {
    expect(pickStrip({ ...ALL_STRIPS, keyboard: true })).toBeNull();
    expect(pickStrip({ "needs-you": true, keyboard: true })).toBeNull();
    expect(pickStrip({})).toBeNull();
  });

  it("can only be put away near the cap, for new activity, and for a finished task", () => {
    expect([...DISMISSABLE_STRIPS].sort()).toEqual(["finished", "new-activity", "spend-near-cap"]);
    // What waits on the person is never dismissable (nor swiped: Unicron's Accessory refuses onDismiss on needs-you too).
    expect(DISMISSABLE_STRIPS.has("needs-you")).toBe(false);
    for (const stays of ["offline", "running", "chat-context"] as const) expect(DISMISSABLE_STRIPS.has(stays)).toBe(false);
  });
});

describe("the one banner", () => {
  it("is sign-in, then paid models paused, then the Monitor, then a copy too old, then a connector sign-in running out (G1)", () => {
    expect(BANNER_ORDER).toEqual(["sign-in", "spend-paused", "monitor", "too-old", "connector"]);
    expect(pickBanner({ "sign-in": true, "spend-paused": true, monitor: true, "too-old": true })).toBe("sign-in");
    expect(pickBanner({ "spend-paused": true, monitor: true, "too-old": true })).toBe("spend-paused");
    expect(pickBanner({ monitor: true, "too-old": true })).toBe("monitor");
    expect(pickBanner({ "too-old": true })).toBe("too-old");
    expect(pickBanner({})).toBeNull();
  });

  it("with the keyboard open, only the sign-in banner stays", () => {
    expect(pickBanner({ "sign-in": true, monitor: true, keyboard: true })).toBe("sign-in");
    expect(pickBanner({ monitor: true, "too-old": true, keyboard: true })).toBeNull();
  });
});

describe("needs you at the top of the content", () => {
  const none = { own: [], screenTask: null, signInShowing: false };

  it("shows the task that has waited longest, and how many more wait", () => {
    expect(pickTopNeedsYou({ ...none, waiting: [QUESTION, REVIEW, HOLD] })).toEqual({ task: QUESTION, more: 2 });
    expect(pickTopNeedsYou({ ...none, waiting: [REVIEW] })).toEqual({ task: REVIEW, more: 0 });
    expect(pickTopNeedsYou({ ...none, waiting: [] })).toBeNull();
  });

  it("shows nothing while a task's own block is on screen: that block is the one needs-you", () => {
    expect(pickTopNeedsYou({ ...none, waiting: [QUESTION, REVIEW], own: [REVIEW.id] })).toBeNull();
    expect(pickTopNeedsYou({ ...none, waiting: [QUESTION, REVIEW], own: [QUESTION.id] })).toBeNull();
  });

  it("shows nothing on a waiting task's own page", () => {
    expect(pickTopNeedsYou({ ...none, waiting: [QUESTION, REVIEW], screenTask: REVIEW.id })).toBeNull();
    // Another task's page still shows the block.
    expect(pickTopNeedsYou({ ...none, waiting: [QUESTION], screenTask: REVIEW.id })).toEqual({ task: QUESTION, more: 0 });
  });

  it("counts a task or its diff open beside a chat as that task's own screen", () => {
    expect(screenTaskOf({ kind: "session", id: "c", beside: { kind: "diff", id: REVIEW.id } })).toBe(REVIEW.id);
    expect(screenTaskOf({ kind: "session", id: "c", beside: { kind: "task", id: QUESTION.id } })).toBe(QUESTION.id);
    expect(screenTaskOf({ kind: "session", id: "c", beside: null })).toBeNull();
  });

  it("leaves out the chat on screen's own tasks: its thread already shows them", () => {
    const here = QUESTION.sessionId;
    const elsewhere = { ...REVIEW, sessionId: "22222222-2222-4222-8222-222222222222" };
    expect(pickTopNeedsYou({ ...none, waiting: [QUESTION], screenSession: here })).toBeNull();
    expect(pickTopNeedsYou({ ...none, waiting: [QUESTION, elsewhere], screenSession: here })).toEqual({ task: elsewhere, more: 0 });
  });

  it("shows nothing yellow while the sign-in banner shows", () => {
    expect(pickTopNeedsYou({ ...none, waiting: [QUESTION, REVIEW], signInShowing: true })).toBeNull();
  });

  it("names what each waits for: a question, a review, a hold", () => {
    expect([QUESTION, REVIEW, HOLD].map(waitingKind)).toEqual(["question", "review", "hold"]);
  });
});
