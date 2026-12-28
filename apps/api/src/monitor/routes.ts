import { Hono, type Context } from "hono";
import { z } from "zod";
import type { ApiError } from "@warpcore/contracts";
import { crossPartition, forPartition, linearDraft, ReceiptRequired } from "@warpcore/monitor";
import { triageFor } from "./attention";
import { TaskConflict } from "../tasks/runner";
import type { AccessVariables } from "../access";
import type { Ledger } from "./ledger";
import type { Pauser } from "./pause";
import type { Monitor } from "./service";
import type { WeeklyStore } from "./weekly";

const Id = z.string().uuid();
const LedgerId = z.string().regex(/^MON-\d{1,9}$/);
const WorkId = z.string().regex(/^WRK-\d{1,9}$/);
const AnyId = z.union([LedgerId, WorkId]);
const Note = z.object({ text: z.string().trim().min(1).max(2_000) });
const Close = z.object({ kind: z.enum(["check", "confirmed"]), detail: z.string().trim().min(1).max(2_000) });
const notFound = (c: Context, message: string) => c.json<ApiError>({ error: { code: "not_found", message } }, 404);
const invalid = (c: Context, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

/** `/monitor`: what it found, its ledger, reviews and digests. Everything is the viewer's own and personal only. */
export function monitorRoutes(monitor: Monitor, ledger: Ledger, pauser: Pauser | null, appUrl: string, m4: { workLedger: Ledger | null; weekly: WeeklyStore | null } = { workLedger: null, weekly: null }) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const { workLedger, weekly } = m4;

  app.get("/digest", async (c) => {
    const digest = await monitor.latestDigest(c.get("identity").sub);
    return digest ? c.json({ digest }) : notFound(c, "No digest yet.");
  });

  app.get("/sessions/:id/findings", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c, "No such session.");
    const findings = await monitor.findings(c.get("identity").sub, id.data);
    return findings ? c.json({ findings }) : notFound(c, "No such session.");
  });

  app.get("/sessions/:id/review", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c, "No review.");
    const review = await ledger.latestReview(c.get("identity").sub, id.data);
    return review ? c.json({ review }) : notFound(c, "No review.");
  });

  app.get("/issues", async (c) => {
    const status = c.req.query("status");
    if (status !== undefined && status !== "open" && status !== "closed") return invalid(c, "Status is open or closed.");
    return c.json({ issues: await ledger.list(c.get("identity").sub, status) });
  });

  /** The fetch tool's way in: a finding and the turns behind it, by ref. */
  app.get("/issues/:id", async (c) => {
    const id = LedgerId.safeParse(c.req.param("id"));
    const found = id.success ? await ledger.get(c.get("identity").sub, id.data) : null;
    return found ? c.json(found) : notFound(c, "No such issue.");
  });

  app.post("/issues/:id/notes", async (c) => {
    const id = LedgerId.safeParse(c.req.param("id"));
    const body = Note.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "A note is up to 2,000 characters.");
    const identity = c.get("identity");
    const issue = id.success ? await ledger.note(identity.sub, id.data, { at: new Date().toISOString(), by: identity.email, text: body.data.text }) : null;
    return issue ? c.json({ issue }) : notFound(c, "No such issue.");
  });

  /** Closes only with a receipt: the check that passed, or Sean's confirmation. */
  app.post("/issues/:id/close", async (c) => {
    const id = LedgerId.safeParse(c.req.param("id"));
    const body = Close.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "Closing takes a receipt: a check that passed, or a confirmation, with what it was.");
    const identity = c.get("identity");
    try {
      const issue = id.success ? await ledger.close(identity.sub, id.data, { ...body.data, by: identity.email, at: new Date().toISOString() }) : null;
      return issue ? c.json({ issue }) : notFound(c, "No such issue.");
    } catch (error) {
      if (error instanceof ReceiptRequired) return invalid(c, error.message);
      throw error;
    }
  });

  /** A triage session's prompt and Claude Desktop links: prefilled for Sean to read and send, never sent. */
  app.get("/issues/:id/triage", async (c) => {
    const id = LedgerId.safeParse(c.req.param("id"));
    const found = id.success ? await ledger.get(c.get("identity").sub, id.data) : null;
    if (!found) return notFound(c, "No such issue.");
    return c.json(triageFor(found.issue, found.links[0], appUrl));
  });

  /** w6-03: Sean opened the triage session from the banner, so the banner marks it as under way. */
  app.post("/issues/:id/triage/opened", async (c) => {
    const id = AnyId.safeParse(c.req.param("id"));
    const done = id.success && (await ledger.triageOpened(c.get("identity").sub, id.data, new Date(), workLedger !== null));
    return done ? c.json({ opened: true }) : notFound(c, "No such issue.");
  });

  /** w6-03: what the banner shows: paused tasks, and open issues above batch with their triage sessions. */
  app.get("/attention", async (c) => c.json(await ledger.attention(c.get("identity").sub, appUrl, workLedger !== null)));

  /**
   * M4: the work store. Issues by `WRK-` ID, opened for their owner only. Nothing here exists without
   * MONITOR_WORK_KEY. Work findings file in the employer lane, never in SEA.
   */
  app.get("/work/issues", async (c) => {
    if (!workLedger) return notFound(c, "No work store.");
    const status = c.req.query("status");
    if (status !== undefined && status !== "open" && status !== "closed") return invalid(c, "Status is open or closed.");
    return c.json({ issues: await workLedger.list(c.get("identity").sub, status) });
  });

  app.get("/work/issues/:id", async (c) => {
    const id = WorkId.safeParse(c.req.param("id"));
    const found = id.success && workLedger ? await workLedger.get(c.get("identity").sub, id.data) : null;
    return found ? c.json(found) : notFound(c, "No such issue.");
  });

  app.post("/work/issues/:id/close", async (c) => {
    const id = WorkId.safeParse(c.req.param("id"));
    const body = Close.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "Closing takes a receipt: a check that passed, or a confirmation, with what it was.");
    const identity = c.get("identity");
    try {
      const issue = id.success && workLedger ? await workLedger.close(identity.sub, id.data, { ...body.data, by: identity.email, at: new Date().toISOString() }) : null;
      return issue ? c.json({ issue }) : notFound(c, "No such issue.");
    } catch (error) {
      if (error instanceof ReceiptRequired) return invalid(c, error.message);
      throw error;
    }
  });

  app.get("/work/issues/:id/triage", async (c) => {
    const id = WorkId.safeParse(c.req.param("id"));
    const found = id.success && workLedger ? await workLedger.get(c.get("identity").sub, id.data) : null;
    return found ? c.json(triageFor(found.issue, found.links[0], appUrl)) : notFound(c, "No such issue.");
  });

  app.get("/work/issues/:id/linear", async (c) => {
    const id = WorkId.safeParse(c.req.param("id"));
    const found = id.success && workLedger ? await workLedger.get(c.get("identity").sub, id.data) : null;
    if (!found) return notFound(c, "No such issue.");
    const { links } = triageFor(found.issue, found.links[0], appUrl);
    return c.json({ draft: forPartition(linearDraft(found.issue, { sessionIds: [...new Set(found.links.map((l) => l.sessionId))], related: [], triageLink: links.chat }), "work") });
  });

  /** M4: the latest weekly report for a partition: velocity, open fixes by age, batch, shared patterns. */
  app.get("/weekly", async (c) => {
    const partition = c.req.query("partition") ?? "personal";
    if (partition !== "personal" && partition !== "work") return invalid(c, "Partition is personal or work.");
    const report = weekly ? await weekly.latest(c.get("identity").sub, partition) : null;
    return report ? c.json({ report }) : notFound(c, "No weekly report yet.");
  });

  /** M4: codes open in both ledgers. Codes only; the transcripts behind them stay put. */
  app.get("/patterns", async (c) => {
    const sub = c.get("identity").sub;
    return c.json({ codes: workLedger ? crossPartition(await ledger.list(sub, "open"), await workLedger.list(sub, "open")) : [] });
  });

  /** The Linear issue the monitor would file: IDs and summaries, no transcript text. Filing is Sean's to connect. */
  app.get("/issues/:id/linear", async (c) => {
    const id = LedgerId.safeParse(c.req.param("id"));
    const found = id.success ? await ledger.get(c.get("identity").sub, id.data) : null;
    if (!found) return notFound(c, "No such issue.");
    const { links } = triageFor(found.issue, found.links[0], appUrl);
    return c.json({ draft: linearDraft(found.issue, { sessionIds: [...new Set(found.links.map((l) => l.sessionId))], related: [], triageLink: links.chat }) });
  });

  /** Go on: the held question or changes come back. */
  app.post("/holds/:taskId/release", async (c) => {
    const id = Id.safeParse(c.req.param("taskId"));
    if (!id.success || !pauser) return notFound(c, "That work isn't here.");
    try {
      return (await pauser.release(c.get("identity").sub, id.data)) ? c.json({ released: true }) : notFound(c, "That work isn't here.");
    } catch (error) {
      if (error instanceof TaskConflict) return c.json<ApiError>({ error: { code: "conflict", message: error.message } }, 409);
      throw error;
    }
  });

  return app;
}
