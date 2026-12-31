import { recapOf, STATE_LOOK, type TaskView, workStateOf } from "@warpcore/contracts";

/**
 * What every area of the stand-in world shares: the fixed clock, the ids, and the shape of a handler. A leaf
 * module, so the area files can import it while index.ts imports them.
 */

/** Thursday afternoon, in UTC, for the page's clock too: "21m" and "Yesterday" then read the same on every run. */
export const NOW = Date.UTC(2026, 10, 12, 14, 26, 0);
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const ago = (ms: number) => new Date(NOW - ms).toISOString();

/** A UUID that says what it is when it turns up in an address: 1 a conversation, 2 a task, 3 a message, 4 a doc, 5 a download source, 6 a project. */
export const id = (kind: 1 | 2 | 3 | 4 | 5 | 6, n: number) =>
  `${String(kind).repeat(8)}-${String(kind).repeat(4)}-4${String(kind).repeat(3)}-8${String(kind).repeat(3)}-${String(n).padStart(12, "0")}`;

/** The task with its `work`, derived as the server derives it (apps/api/src/tasks/store.ts), and already opened: without it the Board has no groups, and rows no icon or recap. */
export const withWork = (view: TaskView): TaskView => {
  const state = workStateOf(view);
  return { ...view, work: { state, group: STATE_LOOK[state].group, recap: recapOf(view), unread: false } };
};

/** A reply other than a 200 with JSON: `answer(201, { session })`, `answer(204)`, `answer(409, { error })`. */
export class Answer {
  constructor(
    readonly status: number,
    readonly json?: object,
  ) {}
}
export const answer = (status: number, json?: object) => new Answer(status, json);

/** One call to the API, as a handler sees it. `world` is this picture's own copy, so a write may change it. */
export type Ask<W> = { world: W; params: Record<string, string>; query: URLSearchParams; body: unknown };

/** The JSON for a 200, an `answer(…)`, or undefined when this world doesn't have it: a 404 that fails the picture. */
export type Handler<W> = (ask: Ask<W>) => object | undefined;

/**
 * Keyed by method and the path after /api, with `:name` standing for one segment: "GET /tasks/:id/diff". A path
 * with no `:name` wins over one with, so "GET /sessions/search" is never taken for a session.
 */
export type Handlers<W> = Record<`${"GET" | "POST" | "PUT" | "PATCH" | "DELETE"} /${string}`, Handler<W>>;

/**
 * What an area adds to the stand-in. `world` is its slice of the world. `empty` is that slice on a first visit, with
 * nothing made yet. `handlers` answer its calls, and may read other areas' slices (`Reads`).
 */
export type Area<W extends object, Reads extends object = W> = { world: W; empty?: Partial<W>; handlers: Handlers<Reads> };
