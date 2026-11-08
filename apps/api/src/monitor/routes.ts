import { Hono, type Context } from "hono";
import { z } from "zod";
import type { ApiError } from "@warpcore/contracts";
import { ReceiptRequired } from "@warpcore/monitor";
import type { AccessVariables } from "../access";
import type { Ledger } from "./ledger";
import type { Monitor } from "./service";

const Id = z.string().uuid();
const LedgerId = z.string().regex(/^MON-\d{1,9}$/);
const Note = z.object({ text: z.string().trim().min(1).max(2_000) });
const Close = z.object({ kind: z.enum(["check", "confirmed"]), detail: z.string().trim().min(1).max(2_000) });
const notFound = (c: Context, message: string) => c.json<ApiError>({ error: { code: "not_found", message } }, 404);
const invalid = (c: Context, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

/** `/monitor`: what it found, its ledger, reviews and digests. Everything is the viewer's own and personal only. */
export function monitorRoutes(monitor: Monitor, ledger: Ledger) {
  const app = new Hono<{ Variables: AccessVariables }>();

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

  return app;
}
