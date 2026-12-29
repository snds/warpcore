import type { StatusDotKind, StatusStackItem, StatusStackPull } from "@unicron/ui";
import type { Automation, AutomationRun, Session, TaskView } from "@warpcore/contracts";
import type { WorkPull } from "@warpcore/contracts/pulls";
import { taskReviewPath } from "../chat/route";

/**
 * What each place in the sidebar is doing: its dots, its pull requests, and the lines of its card. One pass over what
 * the shell knows, by chat and by project. Loaded after the first paint, so a row starts with its name alone.
 */

/** One line of a row's card: something going on there, and where to go about it. */
export type PlaceLine = { kind: StatusDotKind | "pull"; pull?: StatusStackPull["state"]; title: string; detail?: string; href: string; act: "Answer" | "Look" | "Open" };
export type Place = { status: StatusStackItem[]; pulls: StatusStackPull[]; lines: PlaceLine[] };
export type Places = { chats: ReadonlyMap<string, Place>; projects: ReadonlyMap<string, Place>; automations: { count: number; status: StatusStackItem[] } };

export type Known = {
  sessions: readonly Session[];
  unread: ReadonlySet<string>;
  waiting: readonly TaskView[];
  running: readonly TaskView[];
  automations: readonly Automation[];
  runs: readonly AutomationRun[];
  pulls: readonly WorkPull[];
  /** When the person last looked at their automations here. */
  looked: number;
};

const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "today, 5:00 PM", "Monday, 8:40 AM", "Jan 12, 9:00 AM". */
export function dayWords(at: string, now = new Date()): string {
  const when = new Date(at);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(when) - midnight(now)) / 86_400_000);
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : days > 1 && days < 7 ? when.toLocaleDateString([], { weekday: "long" }) : when.toLocaleDateString([], { month: "short", day: "numeric" });
  return `${day}, ${when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

const PULL_WORDS: Record<WorkPull["state"], string> = { conflict: "can't merge yet", failed: "has failed checks", ready: "is ready to merge", checks: "has checks running", open: "is open", draft: "is a draft", merged: "merged", closed: "closed" };
export const pullWords = (it: Pick<WorkPull, "number" | "state" | "waits">) => `Pull request ${it.number} ${it.waits ? "needs your approval" : PULL_WORDS[it.state]}`;

const chatHref = (id: string, task?: string) => `/c/${id}${task ? `?beside=task:${task}` : ""}`;
const taskHref = (it: Pick<TaskView, "id" | "sessionId" | "asked">) => (it.sessionId ? chatHref(it.sessionId, it.asked ? undefined : it.id) : `/tasks/${it.id}`);

type Heap = { waiting: TaskView[]; running: TaskView[]; broken: AutomationRun[]; lost: Session[]; writing: number; planned: Automation[]; fresh: number; pulls: WorkPull[] };
const empty = (): Heap => ({ waiting: [], running: [], broken: [], lost: [], writing: 0, planned: [], fresh: 0, pulls: [] });

function needs(waiting: readonly TaskView[], approvals: number): string {
  const questions = waiting.filter((it) => it.waiting?.kind === "question").length;
  const rest = waiting.length - questions;
  return [questions > 0 && `${counted(questions, "question")} for you`, rest > 0 && `${rest} ready for you`, approvals > 0 && `${approvals} to approve`].filter(Boolean).join(", ");
}

function placeOf(heap: Heap, now: Date): Place {
  const status: StatusStackItem[] = [];
  const add = (kind: StatusDotKind, label: string) => status.push({ kind, label });
  const next = [...heap.planned].filter((it) => it.enabled && it.nextRunAt).sort((a, b) => a.nextRunAt!.localeCompare(b.nextRunAt!));
  const working = heap.running.length + heap.writing;
  const approvals = heap.pulls.filter((it) => it.waits).length;
  if (heap.waiting.length + approvals) add("needs-you", needs(heap.waiting, approvals));
  if (heap.broken.length + heap.lost.length) add("failed", [heap.broken.length > 0 && `${counted(heap.broken.length, "automation")} couldn't run`, heap.lost.length > 0 && (heap.lost.length === 1 ? "A reply didn't finish" : `${heap.lost.length} replies didn't finish`)].filter(Boolean).join(", "));
  if (working) {
    const only = heap.running.length === 1 && !heap.writing ? heap.running[0]!.progress : null;
    add("working", only ? `Working, step ${only.step} of ${only.of}` : working === 1 ? "Working" : `${working} working`);
  }
  if (next[0]) add("scheduled", `${next[0].kind === "reminder" ? "Reminds you" : "Runs"} ${dayWords(next[0].nextRunAt!, now)}`);
  else if (heap.planned.some((it) => !it.enabled)) add("paused", "Automation paused");
  if (heap.fresh) add("new", heap.fresh === 1 ? "New reply" : `${heap.fresh} chats with new replies`);
  const lines: PlaceLine[] = [
    ...heap.waiting.map((it): PlaceLine => ({ kind: "needs-you", title: it.waiting?.kind === "question" ? it.waiting.question : it.title, ...(it.waiting?.kind === "question" ? { detail: it.title } : { detail: "Ready for you" }), href: taskHref(it), act: it.waiting?.kind === "question" ? "Answer" : "Look" })),
    ...heap.pulls.filter((it) => it.waits).map((it): PlaceLine => ({ kind: "needs-you", title: pullWords(it), href: taskReviewPath(it.taskId), act: "Look" })),
    ...heap.pulls.filter((it) => it.state === "conflict" || it.state === "failed" || it.state === "ready").map((it): PlaceLine => ({ kind: "pull", pull: it.state, title: pullWords(it), href: it.url, act: "Open" })),
    ...heap.broken.map((it): PlaceLine => ({ kind: "failed", title: it.title, detail: it.message, href: "/automations", act: "Look" })),
    ...heap.running.map((it): PlaceLine => ({ kind: "working", title: it.title, ...(it.progress && { detail: `Step ${it.progress.step} of ${it.progress.of}` }), href: taskHref(it), act: "Look" })),
    ...next.map((it): PlaceLine => ({ kind: "scheduled", title: it.title, detail: dayWords(it.nextRunAt!, now).replace(/^t/, "T"), href: "/automations", act: "Open" })),
  ];
  return { status, pulls: heap.pulls.map((it) => ({ state: it.state, label: pullWords(it) })), lines };
}

export function placesOf(known: Known, now = new Date()): Places {
  const chats = new Map<string, Heap>();
  const projects = new Map<string, Heap>();
  const chatOf = new Map(known.sessions.map((it) => [it.id, it]));
  const at = (map: Map<string, Heap>, id: string) => map.get(id) ?? map.set(id, empty()).get(id)!;
  /** Both the chat it's in and that chat's project say it. */
  const put = (sessionId: string | null, projectId: string | null, change: (heap: Heap) => void) => {
    if (sessionId) change(at(chats, sessionId));
    const project = projectId ?? (sessionId ? chatOf.get(sessionId)?.projectId : null);
    if (project) change(at(projects, project));
  };
  for (const it of known.waiting) put(it.sessionId, it.projectId, (h) => h.waiting.push(it));
  for (const it of known.running) put(it.sessionId, it.projectId, (h) => h.running.push(it));
  for (const it of known.pulls) put(it.sessionId, it.projectId, (h) => h.pulls.push(it));
  const busy = new Set(known.running.map((it) => it.sessionId));
  for (const it of known.sessions) {
    if (it.archivedAt) continue;
    if (it.replyState === "running" && !busy.has(it.id)) put(it.id, null, (h) => (h.writing += 1));
    if (it.replyState === "failed") put(it.id, null, (h) => h.lost.push(it));
    if (known.unread.has(it.id)) put(it.id, null, (h) => (h.fresh += 1));
  }
  const broken = known.runs.filter((it) => it.outcome === "failed" && !it.seenAt);
  const byId = new Map(known.automations.map((it) => [it.id, it]));
  for (const it of broken) put(it.sessionId, byId.get(it.automationId)?.projectId ?? null, (h) => h.broken.push(it));
  // An automation belongs to its project, and to the chat its last run was in.
  const lastIn = new Map<string, string>();
  for (const it of [...known.runs].sort((a, b) => a.at.localeCompare(b.at))) if (it.sessionId) lastIn.set(it.automationId, it.sessionId);
  for (const it of known.automations) if (it.nextRunAt || !it.enabled) put(lastIn.get(it.id) ?? null, it.projectId, (h) => h.planned.push(it));

  const kept = known.automations.filter((it) => it.nextRunAt || !it.enabled);
  const made = kept.filter((it) => Date.parse(it.createdAt) > known.looked);
  const status: StatusStackItem[] = [];
  if (broken.length) status.push({ kind: "failed", label: broken.length === 1 ? `${broken[0]!.title} couldn't run` : `${broken.length} couldn't run` });
  if (made.length) status.push({ kind: "new", label: made.length === 1 ? `1 new: ${made[0]!.title}` : `${made.length} new` });
  const done = (map: Map<string, Heap>) => new Map([...map].map(([id, heap]) => [id, placeOf(heap, now)]));
  return { chats: done(chats), projects: done(projects), automations: { count: kept.length, status } };
}

/** Several places said as one: a folded list's heading. Words are left to the kinds, since the counts are each row's. */
export function together(places: readonly (Place | undefined)[]): Pick<Place, "status" | "pulls"> {
  const kinds = new Set(places.flatMap((it) => it?.status.map((s) => s.kind) ?? []));
  return { status: [...kinds].map((kind) => ({ kind })), pulls: places.flatMap((it) => it?.pulls ?? []) };
}
