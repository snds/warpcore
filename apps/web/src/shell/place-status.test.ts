import { describe, expect, it } from "vitest";
import type { Automation, AutomationRun, Session, TaskView } from "@warpcore/contracts";
import type { WorkPull } from "@warpcore/contracts/pulls";
import { dayWords, type Known, placesOf, pullWords, together } from "./place-status";

const NOW = new Date(2026, 11, 28, 9, 0);
const at = (days: number, hour = 8, minute = 40) => new Date(2026, 11, 28 + days, hour, minute).toISOString();
const known = (more: Partial<Known> = {}): Known => ({ sessions: [], unread: new Set(), waiting: [], running: [], automations: [], runs: [], pulls: [], looked: NOW.getTime(), ...more });
const chat = (id: string, more: Partial<Session> = {}) => ({ id, title: id, projectId: null, archivedAt: null, replyState: null, ...more }) as Session;
const work = (id: string, more: object = {}) => ({ id, title: id, sessionId: "chat", projectId: "project", waiting: null, progress: null, ...more }) as unknown as TaskView;
const plan = (id: string, more: Partial<Automation> = {}) => ({ id, title: id, kind: "task", projectId: null, enabled: true, nextRunAt: at(3), createdAt: at(-9), ...more }) as Automation;
const run = (id: string, more: Partial<AutomationRun> = {}) => ({ id: `run-${id}`, automationId: id, title: id, outcome: "started", message: "", at: at(-1), sessionId: null, seenAt: null, ...more }) as AutomationRun;
const pull = (number: number, state: WorkPull["state"], more: Partial<WorkPull> = {}): WorkPull => ({ taskId: "t", sessionId: "chat", projectId: "project", number, url: `https://github.com/a/b/pull/${number}`, state, waits: false, endedAt: null, ...more });
const labels = (place?: { status: { kind: string; label?: string }[] }) => place?.status.map((it) => `${it.kind}: ${it.label}`);

describe("what each place in the sidebar is doing", () => {
  it("says work on its chat and its project both", () => {
    const places = placesOf(known({ running: [work("a", { progress: { step: 2, of: 3 } })] }), NOW);
    expect(labels(places.chats.get("chat"))).toEqual(["working: Working, step 2 of 3"]);
    expect(labels(places.projects.get("project"))).toEqual(["working: Working, step 2 of 3"]);
  });

  it("tells questions from work that's ready, and puts what needs the person first", () => {
    const places = placesOf(known({ running: [work("c")], waiting: [work("a", { waiting: { kind: "question", question: "Which one?" } }), work("b", { waiting: { kind: "proposal", files: [] } })] }), NOW);
    const place = places.projects.get("project")!;
    expect(labels(place)).toEqual(["needs-you: 1 question for you, 1 ready for you", "working: Working"]);
    expect(place.lines.map((it) => [it.act, it.title])).toEqual([["Answer", "Which one?"], ["Look", "b"], ["Look", "c"]]);
  });

  it("counts a chat writing a reply once, and says one that failed or is new", () => {
    const sessions = [chat("chat", { replyState: "running", projectId: "project" }), chat("lost", { replyState: "failed" }), chat("read"), chat("old", { replyState: "failed", archivedAt: at(-2) })];
    const places = placesOf(known({ sessions, unread: new Set(["read"]), running: [work("a")] }), NOW);
    expect(labels(places.projects.get("project"))).toEqual(["working: Working"]);
    expect(labels(places.chats.get("lost"))).toEqual(["failed: A reply didn't finish"]);
    expect(labels(places.chats.get("read"))).toEqual(["new: New reply"]);
    expect(places.chats.has("old")).toBe(false);
  });

  it("shows an automation on its project, and on the chat it last ran in", () => {
    const places = placesOf(known({ automations: [plan("p", { projectId: "project" }), plan("r", { kind: "reminder", nextRunAt: at(0, 17, 0) }), plan("off", { enabled: false, nextRunAt: null })], runs: [run("r", { sessionId: "chat" }), run("off", { sessionId: "other" })] }), NOW);
    expect(labels(places.projects.get("project"))).toEqual(["scheduled: Runs Thursday, 8:40 AM"]);
    expect(labels(places.chats.get("chat"))).toEqual(["scheduled: Reminds you today, 5:00 PM"]);
    expect(labels(places.chats.get("other"))).toEqual(["paused: Automation paused"]);
    expect(places.automations).toEqual({ count: 3, status: [] });
  });

  it("marks Automations for one that couldn't run until it's seen, and for one just made", () => {
    const automations = [plan("a"), plan("b", { createdAt: new Date(NOW.getTime() + 1).toISOString() }), plan("done", { nextRunAt: null })];
    const places = (seenAt: string | null) => placesOf(known({ automations, runs: [run("a", { outcome: "failed", seenAt })] }), NOW).automations;
    expect(places(null)).toEqual({ count: 2, status: [{ kind: "failed", label: "a couldn't run" }, { kind: "new", label: "1 new: b" }] });
    expect(places(at(0)).status).toEqual([{ kind: "new", label: "1 new: b" }]);
  });

  it("gives a card line only to a pull request the person can do something about", () => {
    const place = placesOf(known({ pulls: [pull(1, "open"), pull(2, "failed"), pull(3, "merged"), pull(4, "ready")] }), NOW).chats.get("chat")!;
    expect(place.pulls).toHaveLength(4);
    expect(place.lines.map((it) => it.title)).toEqual(["Pull request 2 has failed checks", "Pull request 4 is ready to merge"]);
  });

  it("puts a pull request that waits for the person with what else needs them", () => {
    const place = placesOf(known({ pulls: [pull(1, "open", { waits: true, taskId: "t1" })] }), NOW).chats.get("chat")!;
    expect(labels(place)).toEqual(["needs-you: 1 to approve"]);
    expect(place.lines).toEqual([{ kind: "needs-you", title: "Pull request 1 needs your approval", href: "/tasks/t1/review", act: "Look" }]);
  });

  it("says a folded list's kinds once each", () => {
    const places = placesOf(known({ running: [work("a"), work("b", { sessionId: "two" })], pulls: [pull(1, "open")] }), NOW);
    expect(together([places.chats.get("chat"), places.chats.get("two"), undefined])).toEqual({ status: [{ kind: "working" }], pulls: [{ state: "open", label: pullWords({ number: 1, state: "open", waits: false }) }] });
  });

  it("names a day the short way", () => {
    expect([0, 1, 6, 7].map((days) => dayWords(at(days), NOW))).toEqual(["today, 8:40 AM", "tomorrow, 8:40 AM", "Sunday, 8:40 AM", "Jan 4, 8:40 AM"]);
  });
});
