import { Hono } from "hono";
import { z } from "zod";
import {
  type ApiError,
  type AutomationResponse,
  type AutomationRunResponse,
  type AutomationRunsResponse,
  type AutomationsResponse,
  CreateAutomationRequest,
  UpdateAutomationRequest,
} from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import { type AutomationRuntime, runAutomation, runnable } from "./scheduler";
import { type AutomationStore, toAutomation, toRun } from "./store";

const Id = z.string().uuid();

/** TH.6: a person's automations and their runs. Every route is the viewer's own. */
export function automationRoutes(store: AutomationStore, runtime: AutomationRuntime = {}) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = () => ({ error: { code: "not_found", message: "No such automation." } }) satisfies ApiError;
  const invalid = (message: string) => ({ error: { code: "invalid_request", message } }) satisfies ApiError;
  const noProject = invalid("That project isn't one of yours.");
  const noFactory = invalid("Its project doesn't have that factory any more.");
  const notYet = (kind: string) => invalid(`${kind[0]!.toUpperCase()}${kind.slice(1)} automations aren't available yet. Reminders, check-ins and scheduled work are.`);

  app.get("/", async (c) => {
    const rows = await store.list(c.get("identity").sub);
    return c.json<AutomationsResponse>({ automations: rows.map(toAutomation) });
  });

  app.post("/", async (c) => {
    const body = CreateAutomationRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json(invalid("Check the automation's title and schedule."), 400);
    if (!runnable(body.data.kind)) return c.json(notYet(body.data.kind), 400);
    const row = await store.create(c.get("identity").sub, body.data);
    if (row === "no_project") return c.json(noProject, 400);
    if (row === "no_factory") return c.json(noFactory, 400);
    return c.json<AutomationResponse>({ automation: toAutomation(row) }, 201);
  });

  // Before "/:id", so "runs" isn't read as an id.
  app.get("/runs", async (c) => {
    const unseen = c.req.query("unseen") === "true";
    const rows = await store.runs(c.get("identity").sub, { unseen });
    return c.json<AutomationRunsResponse>({ runs: rows.map((r) => toRun(r.run, r)) });
  });

  app.post("/runs/:id/seen", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const ok = id.success && (await store.markSeen(c.get("identity").sub, id.data));
    return ok ? c.body(null, 204) : c.json<ApiError>({ error: { code: "not_found", message: "No such run." } }, 404);
  });

  app.get("/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const row = id.success ? await store.get(c.get("identity").sub, id.data) : null;
    return row ? c.json<AutomationResponse>({ automation: toAutomation(row) }) : c.json(notFound(), 404);
  });

  app.patch("/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return c.json(notFound(), 404);
    const body = UpdateAutomationRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json(invalid("Check what you changed."), 400);
    const row = await store.update(c.get("identity").sub, id.data, body.data);
    if (row === "no_project") return c.json(noProject, 400);
    if (row === "no_factory") return c.json(noFactory, 400);
    return row ? c.json<AutomationResponse>({ automation: toAutomation(row) }) : c.json(notFound(), 404);
  });

  app.delete("/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const ok = id.success && (await store.remove(c.get("identity").sub, id.data));
    return ok ? c.body(null, 204) : c.json(notFound(), 404);
  });

  /** Approve: the person's OK for runs that spend money or change a repo. It runs once now, as the OK's proof. */
  app.post("/:id/approve", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const row = id.success ? await store.approve(c.get("identity").sub, id.data) : null;
    if (!row) return c.json(notFound(), 404);
    const result = await runAutomation(row, runtime);
    const done = await store.recordRun(row, result.outcome, result.message, undefined, result);
    if (!done) return c.json(notFound(), 404);
    return c.json<AutomationRunResponse>({ run: toRun(done.run, done.automation), automation: toAutomation(done.automation) });
  });

  /** Run now: runs it once without moving its schedule's slot, paused or not. */
  app.post("/:id/run", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const row = id.success ? await store.get(c.get("identity").sub, id.data) : null;
    if (!row) return c.json(notFound(), 404);
    if (!runnable(row.kind)) return c.json(notYet(row.kind), 400);
    const result = await runAutomation(row, runtime);
    const done = await store.recordRun(row, result.outcome, result.message, undefined, result);
    if (!done) return c.json(notFound(), 404);
    return c.json<AutomationRunResponse>({ run: toRun(done.run, done.automation), automation: toAutomation(done.automation) });
  });

  return app;
}
