import type { Page, Request } from "@playwright/test";
import { chat, type ChatWorld } from "./chat";
import { docs, type DocsWorld } from "./docs";
import { projects, type ProjectsWorld } from "./projects";
import { Answer, type Area, type Handler } from "./kit";
import { settings, type SettingsWorld } from "./settings";
import { spend, type SpendWorld } from "./spend";
import { tasks, type TasksWorld } from "./tasks";

/**
 * A stand-in for the API, for the pictures in screens.shots.ts: one small world that is the same on every run.
 * Each area of the app keeps its part in its own file (chat, docs, tasks, settings, spend): its data, that data on a
 * first visit, and a handler for each call, keyed by method and path. This file only merges them, so adding a call
 * or a write never touches it. Everything is checked against @warpcore/contracts as it loads, so it can't drift
 * from what the server sends. It only ever answers a browser in a test: none of it ships.
 */

export { NOW } from "./kit";
export { SESSION } from "./chat";
export { DOC } from "./docs";
export { TASK } from "./tasks";

export type World = ChatWorld & DocsWorld & TasksWorld & SettingsWorld & SpendWorld & ProjectsWorld;

// Each area's handlers read only its own slice and what it names, all of which a World has.
const AREAS = [chat, docs, tasks, settings, spend, projects] as Area<object, World>[];

/** Conversations, docs and tasks in every state the app draws. */
export const WORLD = Object.assign({}, ...AREAS.map((area) => area.world)) as World;
/** A first visit: signed in, models connected, nothing made yet. */
export const EMPTY = Object.assign({}, ...AREAS.map((area) => area.empty ?? {})) as Partial<World>;

type Route = { key: string; method: string; pattern: RegExp; names: string[]; handle: Handler<World> };

/** Every area's handlers, the plain paths first, so "/sessions/search" is never read as a session's id. */
const ROUTES: Route[] = AREAS.flatMap((area) => Object.entries(area.handlers) as [string, Handler<World>][])
  .map(([key, handle]) => {
    const [method = "", path = ""] = key.split(" ");
    const names = [...path.matchAll(/:(\w+)/g)].map((m) => m[1]!);
    const pattern = new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:\w+/g, "([^/]+)")}$`);
    return { key, method, pattern, names, handle };
  })
  .filter((route, at, all) => {
    if (all.findIndex((other) => other.key === route.key) !== at) throw new Error(`Two areas of the stand-in answer ${route.key}.`);
    return true;
  })
  .sort((a, b) => a.names.length - b.names.length);

function bodyOf(request: Request): unknown {
  try {
    return request.postDataJSON();
  } catch {
    return request.postData();
  }
}

/** What the API would answer, or undefined for a call this world doesn't have. */
function respond(world: World, request: Request): object | undefined {
  const url = new URL(request.url());
  const path = url.pathname.replace(/^\/api/, "");
  for (const route of ROUTES) {
    if (route.method !== request.method()) continue;
    const found = route.pattern.exec(path);
    if (!found) continue;
    const params = Object.fromEntries(route.names.map((name, at) => [name, decodeURIComponent(found[at + 1]!)]));
    return route.handle({ world, params, query: url.searchParams, body: bodyOf(request) });
  }
  return undefined;
}

/**
 * Answers every API call the page makes from the world, with `changes` laid over it (a scene's own data, such as
 * EMPTY). Each picture gets its own copy, so a write it answers changes nothing for the next. A call it has no
 * answer for gets a 404 and is written down in `unanswered`, so a screen that starts asking for something new
 * fails its picture rather than drawing an error state by accident. The docs' sync connection closes at once, as
 * it does without a server.
 */
export async function standIn(page: Page, changes: Partial<World> = {}) {
  const world = structuredClone({ ...WORLD, ...changes });
  const unanswered: string[] = [];
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => {
      const request = route.request();
      const reply = respond(world, request);
      if (reply instanceof Answer) return route.fulfill(reply.json === undefined ? { status: reply.status } : { status: reply.status, json: reply.json });
      if (reply) return route.fulfill({ json: reply });
      const url = new URL(request.url());
      unanswered.push(`${request.method()} ${url.pathname}${url.search}`);
      return route.fulfill({ status: 404, json: { error: { code: "not_found", message: "Not in this world." } } });
    },
  );
  return { unanswered };
}
