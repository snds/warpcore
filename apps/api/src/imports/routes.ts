import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { AgentApp, type ApiError, type ImportChatsResponse, type ImportPreview, ImportPlan, type ImportResponse, type ImportsResponse, type ImportSuggestionsResponse } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { Imports } from "./service";
import { AgentAppsUnavailable } from "./agent-apps";

const Id = z.string().uuid();
/** The biggest export taken: claude.ai's grow with history, and a few GB is a lot of chats. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024;
/**
 * One piece of a chunked upload. Cloudflare's free plan refuses a request over 100 MB, so a bigger export
 * comes in pieces this size, each appended in order; a dropped piece is sent again from where the server stopped.
 */
export const CHUNK_BYTES = 64 * 1024 * 1024;

/** Imports (import canvas): the person's own, every one. Big ones run on the server (decision 14). */
export function importRoutes(imports: Imports) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = () => ({ error: { code: "not_found", message: "No such import." } }) satisfies ApiError;
  const invalid = (message: string) => ({ error: { code: "invalid_request", message } }) satisfies ApiError;

  app.get("/", async (c) => {
    const sub = c.get("identity").sub;
    const list = await imports.list(sub);
    return c.json<ImportsResponse>({ imports: list, sources: await imports.totals(sub, list), synapse: imports.hasAgents() });
  });

  // Agent apps on the Mac (Claude Code, Codex), read through Synapse there: only personal repositories' chats answer.
  app.post("/agents", async (c) => {
    const body = z.object({ app: AgentApp }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json(invalid("Say which app to read."), 400);
    try {
      const preview = await imports.previewAgents(c.get("identity").sub, body.data.app);
      if (!preview) return c.json<ApiError>({ error: { code: "gateway_unavailable", message: "Connect Synapse on your Mac to read its agent apps." } }, 503);
      return c.json<ImportPreview>(preview, 201);
    } catch (err) {
      if (err instanceof AgentAppsUnavailable) return c.json<ApiError>({ error: { code: "gateway_unavailable", message: err.message } }, 503);
      throw err;
    }
  });

  // A chunked upload of the claude.ai export, for one past Cloudflare's 100 MB limit: start, send pieces, finish.
  const partOf = (sub: string, upload: string) => join(imports.dirFor(sub), `${upload}.part`);
  const received = (path: string) => stat(path).then((s) => s.size, () => null);

  app.post("/claude/uploads", async (c) => {
    const sub = c.get("identity").sub;
    const body = z.object({ size: z.number().int().positive() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json(invalid("Say how big the file is."), 400);
    if (body.data.size > MAX_UPLOAD_BYTES) return c.json(invalid("That file is bigger than 4 GB."), 413);
    await mkdir(imports.dirFor(sub), { recursive: true });
    const upload = randomUUID();
    await writeFile(partOf(sub, upload), "");
    return c.json({ upload, chunkBytes: CHUNK_BYTES, received: 0 }, 201);
  });

  // How much has arrived, so a page that lost a piece carries on from there.
  app.get("/claude/uploads/:upload", async (c) => {
    const upload = Id.safeParse(c.req.param("upload"));
    const size = upload.success ? await received(partOf(c.get("identity").sub, upload.data)) : null;
    return size === null ? c.json(notFound(), 404) : c.json({ received: size });
  });

  // One piece, at ?offset= (what has arrived so far). Any other offset is refused, so pieces can't land out of order.
  app.put("/claude/uploads/:upload", async (c) => {
    const upload = Id.safeParse(c.req.param("upload"));
    if (!upload.success) return c.json(notFound(), 404);
    const path = partOf(c.get("identity").sub, upload.data);
    const size = await received(path);
    if (size === null) return c.json(notFound(), 404);
    const offset = Number(c.req.query("offset"));
    if (offset !== size) return c.json<ApiError & { received: number }>({ error: { code: "conflict", message: "That piece isn't next." }, received: size }, 409);
    const body = c.req.raw.body;
    if (!body) return c.json(invalid("Send a piece of the file."), 400);
    let seen = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _enc, done) {
        seen += chunk.length;
        done(seen > CHUNK_BYTES || size + seen > MAX_UPLOAD_BYTES ? new Error("too_big") : null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(body as never), limit, createWriteStream(path, { flags: "a" }));
    } catch (err) {
      // Cut back to where this piece started, so sending it again lines up.
      await truncate(path, size).catch(() => {});
      if (err instanceof Error && err.message === "too_big") return c.json(invalid("That piece is too big."), 413);
      throw err;
    }
    return c.json({ received: size + seen });
  });

  // Every piece is in: read it like a one-request upload.
  app.post("/claude/uploads/:upload/done", async (c) => {
    const sub = c.get("identity").sub;
    const upload = Id.safeParse(c.req.param("upload"));
    if (!upload.success) return c.json(notFound(), 404);
    const part = partOf(sub, upload.data);
    if ((await received(part)) === null) return c.json(notFound(), 404);
    const path = join(imports.dirFor(sub), `${upload.data}.zip`);
    await rename(part, path);
    const preview = await imports.preview(sub, path);
    if (preview === "not_export") return c.json(invalid("That file isn't a Claude export. Pick the .zip Claude emailed you."), 400);
    return c.json<ImportPreview>(preview, 201);
  });

  // The claude.ai export, as the request's body. It's written to the person's imports folder, read, then removed.
  app.post("/claude", async (c) => {
    const sub = c.get("identity").sub;
    const body = c.req.raw.body;
    if (!body) return c.json(invalid("Add the .zip Claude emailed you."), 400);
    const dir = imports.dirFor(sub);
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${randomUUID()}.zip`);
    let seen = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _enc, done) {
        seen += chunk.length;
        done(seen > MAX_UPLOAD_BYTES ? new Error("too_big") : null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(body as never), limit, createWriteStream(path));
    } catch (err) {
      await rm(path, { force: true });
      if (err instanceof Error && err.message === "too_big") return c.json(invalid("That file is bigger than 4 GB."), 413);
      throw err;
    }
    const preview = await imports.preview(sub, path);
    if (preview === "not_export") return c.json(invalid("That file isn't a Claude export. Pick the .zip Claude emailed you."), 400);
    return c.json<ImportPreview>(preview, 201);
  });

  app.get("/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const view = id.success ? await imports.view(c.get("identity").sub, id.data) : null;
    return view ? c.json<ImportResponse>({ import: view }) : c.json(notFound(), 404);
  });

  // The preview again, from the kept upload: the dialog reopened, or Import again.
  app.get("/:id/preview", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const preview = id.success ? await imports.previewAgain(c.get("identity").sub, id.data) : null;
    return preview ? c.json<ImportPreview>(preview) : c.json(notFound(), 404);
  });

  app.get("/:id/chats", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const chats = id.success ? await imports.chats(c.get("identity").sub, id.data) : null;
    return chats ? c.json<ImportChatsResponse>({ chats }) : c.json(notFound(), 404);
  });

  app.post("/:id/stop", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const done = id.success && (await imports.stop(c.get("identity").sub, id.data));
    return done ? c.body(null, 204) : c.json<ApiError>({ error: { code: "conflict", message: "It isn't running." } }, 409);
  });

  // What didn't come in, again, from what was read then.
  app.post("/:id/retry", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const started = id.success ? await imports.retry(c.get("identity").sub, id.data) : null;
    return started ? c.json<ImportResponse>({ import: started }, 202) : c.json(notFound(), 404);
  });

  // Suggest projects for its loose chats (decision 9), on the local model. Slow, so asked for on its own.
  app.post("/:id/suggest", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const found = id.success ? await imports.suggest(c.get("identity").sub, id.data) : null;
    return found ? c.json<ImportSuggestionsResponse>({ suggestions: found }) : c.json(notFound(), 404);
  });

  // Remove (decision 13): its chats and the projects it made, with Undo for ten minutes. Files stay unless asked.
  app.post("/:id/remove", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return c.json(notFound(), 404);
    const body = z.object({ files: z.boolean().default(false) }).safeParse((await c.req.json().catch(() => ({}))) ?? {});
    const done = await imports.remove(c.get("identity").sub, id.data, body.success ? body.data.files : false);
    if (done === "not_found") return c.json(notFound(), 404);
    if (done === "busy") return c.json<ApiError>({ error: { code: "conflict", message: "This import is still running." } }, 409);
    return c.json(done);
  });

  app.post("/:id/undo-remove", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const done = id.success && (await imports.undoRemove(c.get("identity").sub, id.data));
    return done ? c.body(null, 204) : c.json<ApiError>({ error: { code: "conflict", message: "It's too late to undo that." } }, 409);
  });

  app.post("/:id/run", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return c.json(notFound(), 404);
    const plan = ImportPlan.safeParse(await c.req.json().catch(() => null));
    if (!plan.success) return c.json(invalid("Pick where each project goes."), 400);
    const started = await imports.start(c.get("identity").sub, id.data, plan.data);
    if (started === "not_found") return c.json(notFound(), 404);
    if (started === "busy") return c.json<ApiError>({ error: { code: "conflict", message: "This import is already running." } }, 409);
    return c.json<ImportResponse>({ import: started }, 202);
  });

  return app;
}
