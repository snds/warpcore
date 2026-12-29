import { agUiTranslator } from "./ag-ui";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { AnswerAskRequest } from "@warpcore/contracts/connected-apps";
import { CreateSessionRequest, MessagesQuery, QueueMessageRequest, SendMessageRequest, type ApiError, type Identity, type Message } from "@warpcore/contracts";
import { AnswerNearMissRequest, type NearMissAnswer } from "@warpcore/contracts/near-miss";
import { AnswerQuestionRequest } from "@warpcore/contracts/question";
import { RewriteRequest, SearchQuery, SessionsQuery, StartReplyRequest, UpdateSessionRequest } from "@warpcore/contracts/session-requests";
import type { AccessVariables } from "../access";
import type { Replies } from "./replies";
import type { SessionStore } from "./store";

const SessionId = z.string().uuid();
const EventId = z.coerce.number().int().nonnegative();

/** Often enough to outlast Cloudflare's idle limit while a cold model loads. */
const HEARTBEAT_MS = 15_000;

const notFound = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "No such session." } }, 404);
const invalid = (c: Context, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);

/** Never parses a body it can't read: bad JSON gets the same answer as a bad shape. */
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

export type AnswerNearMiss = (identity: Identity, sessionId: string, callId: string, answer: NearMissAnswer) => Promise<Message | null | "gone">;

export function sessionRoutes(store: SessionStore, replies: Replies, answerNearMiss: AnswerNearMiss | null = null) {
  const app = new Hono<{ Variables: AccessVariables }>();

  /** A quote's link, kept only to a message of this chat; the quoted words stay either way. */
  const linkFor = async (sessionId: string, replyTo: { id: string; excerpt: string } | undefined) =>
    replyTo ? { replyToId: await store.messageIn(sessionId, replyTo.id), replyExcerpt: replyTo.excerpt } : {};

  app.get("/", async (c) => {
    const query = SessionsQuery.safeParse(c.req.query());
    if (!query.success) return invalid(c, "`archived` must be true or false.");
    const sub = c.get("identity").sub;
    const sessions = await store.list(sub, { archived: query.data.archived === "true" });
    return c.json({ sessions: sessions.map((s) => replies.withState(sub, s)) });
  });

  // Before `/:id`, which would otherwise take "search" for an id.
  app.get("/search", async (c) => {
    const query = SearchQuery.safeParse(c.req.query());
    if (!query.success) return invalid(c, "A search needs words, up to 200 characters.");
    const sub = c.get("identity").sub;
    const results = await store.search(sub, query.data.q);
    return c.json({ results: results.map((r) => ({ ...r, session: replies.withState(sub, r.session) })) });
  });

  app.post("/", async (c) => {
    const body = CreateSessionRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "That session can't be created. Check its title, tag and partition.");
    return c.json({ session: await store.create(c.get("identity").sub, body.data) }, 201);
  });

  app.get("/:id", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const session = await store.get(c.get("identity").sub, id.data);
    return session ? c.json({ session }) : notFound(c);
  });

  app.patch("/:id", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = UpdateSessionRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "That change can't be made. Check the title and project.");
    const session = await store.update(c.get("identity").sub, id.data, body.data);
    return session ? c.json({ session }) : notFound(c);
  });

  app.delete("/:id", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const sub = c.get("identity").sub;
    replies.abandon(sub, id.data);
    return (await store.remove(sub, id.data)) ? c.body(null, 204) : notFound(c);
  });

  app.get("/:id/messages", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const query = MessagesQuery.safeParse(c.req.query());
    if (!query.success) return invalid(c, "`after` and `limit` must be whole numbers in range.");
    const messages = await store.messages(c.get("identity").sub, id.data, query.data);
    return messages ? c.json({ messages }) : notFound(c);
  });

  /** A person's turn. Assistant turns, and their model and cost, only ever come from the server. */
  app.post("/:id/messages", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = SendMessageRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "That message can't be sent. It needs text, within the size limit.");
    const replyTo = await linkFor(id.data, body.data.replyTo);
    const message = await store.append(c.get("identity").sub, id.data, { role: "user", content: body.data.content, alias: body.data.alias ?? null, about: body.data.about ?? null, ...replyTo });
    return message ? c.json({ message }, 201) : notFound(c);
  });

  /** The answer to the question the chat waits on, from any screen that shows it. Its reply starts at once. */
  app.post("/:id/answers", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = AnswerQuestionRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "An answer is one of the choices, or your own words.");
    const result = await replies.answer(c.get("identity").sub, id.data, body.data, c.get("identity"));
    if (result === null) return notFound(c);
    if (result === "gone") return c.json<ApiError>({ error: { code: "conflict", message: "That was already answered." } }, 409);
    // Kept, but nothing could go on from it: the chat shows that, with Try again.
    const { message, started } = result;
    return c.json({ message, reply: started && "reply" in started ? started.reply : null, ...(started && "work" in started && { work: started.work }) }, 201);
  });

  /** Whether a term meant an integration. Nothing waits on it, so no reply starts. */
  app.post("/:id/near-miss", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success || !answerNearMiss) return notFound(c);
    const body = AnswerNearMissRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "An answer is always, once or no.");
    const message = await answerNearMiss(c.get("identity"), id.data, body.data.callId, body.data.answer);
    if (message === null) return notFound(c);
    if (message === "gone") return c.json<ApiError>({ error: { code: "conflict", message: "That was already answered." } }, 409);
    return c.json({ message });
  });

  /**
   * Takes back the newest person's message and its reply, to edit and send again. A reply still being
   * written is stopped first, and anything it saved goes too.
   */
  app.delete("/:id/turns/last", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const sub = c.get("identity").sub;
    if (!(await store.get(sub, id.data))) return notFound(c);
    await replies.stopAndWait(sub, id.data);
    const message = await store.removeLastTurn(sub, id.data);
    if (!message) return invalid(c, "There's no message of yours to take back.");
    return c.json({ message });
  });

  /** Starts answering the session's newest message. Follow it at the events route below. */
  app.post("/:id/replies", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    if (!replies.available()) {
      return c.json<ApiError>({ error: { code: "gateway_unavailable", message: "No model gateway is connected." } }, 503);
    }
    const body = StartReplyRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "A reply needs an alias.");
    const result = await replies.start(c.get("identity").sub, id.data, body.data.alias, c.get("identity"), { resume: body.data.resume === true, budgetId: body.data.budgetId });
    if ("reply" in result) return c.json({ reply: result.reply }, 202);
    if ("work" in result) return c.json({ reply: null, work: result.work }, 202);
    switch (result.refused) {
      case "not_found":
        return notFound(c);
      case "unknown_alias":
        return invalid(c, "There's no such alias.");
      case "nothing_to_answer":
        return invalid(c, "The newest message in this session isn't from a person.");
      case "not_local":
        return invalid(c, "Work conversations can only use a local model.");
      case "work_unavailable":
        return c.json<ApiError>({ error: { code: "conflict", message: result.message } }, 409);
      case "conflict":
        return c.json<ApiError>({ error: { code: "conflict", message: "This session already has a reply in progress." } }, 409);
    }
  });

  /**
   * pi-desktop's follow-up queue: messages sent while a reply is written wait here, and run in order when it
   * ends well. Stop and failures leave them. Every answer is the queue as it now stands, plus `next` when
   * nothing was answering and the first one has gone.
   */
  app.get("/:id/queue", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const queue = await store.queue(c.get("identity").sub, id.data);
    return queue ? c.json({ queue }) : notFound(c);
  });

  app.post("/:id/queue", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = QueueMessageRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "A queued message needs its words and an alias.");
    const identity = c.get("identity");
    const quoted = body.data.replyTo;
    const replyTo = quoted ? { id: await store.messageIn(id.data, quoted.id), excerpt: quoted.excerpt } : undefined;
    const queued = await store.enqueue(identity.sub, id.data, { ...body.data, replyTo });
    if (queued === null) return notFound(c);
    if (queued === "full") return invalid(c, "This chat's queue is full.");
    const next = replies.available() ? await replies.drainIdle(identity.sub, id.data, identity) : null;
    return c.json({ queue: next ? ((await store.queue(identity.sub, id.data)) ?? []) : queued, next }, 201);
  });

  app.delete("/:id/queue/:itemId", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    const item = SessionId.safeParse(c.req.param("itemId"));
    if (!id.success || !item.success) return notFound(c);
    const queue = await store.dequeue(c.get("identity").sub, id.data, item.data);
    return queue ? c.json({ queue }) : notFound(c);
  });

  /** Send now: first in line, and read by the reply at its next step. */
  app.post("/:id/queue/:itemId/now", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    const item = SessionId.safeParse(c.req.param("itemId"));
    if (!id.success || !item.success) return notFound(c);
    const identity = c.get("identity");
    const queue = await store.steerQueued(identity.sub, id.data, item.data);
    if (!queue) return notFound(c);
    const next = replies.available() ? await replies.drainIdle(identity.sub, id.data, identity) : null;
    return c.json({ queue: next ? ((await store.queue(identity.sub, id.data)) ?? []) : queue, next });
  });

  /** The budget the chat's next reply would use, or why it would stop. */
  app.get("/:id/budget", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const alias = c.req.query("alias");
    if (!alias) return invalid(c, "`alias` says which job.");
    const budget = await replies.budget(c.get("identity").sub, id.data, alias);
    return budget ? c.json(budget) : notFound(c);
  });

  /** How full the chat's memory is, as an estimate, and what its last reply used (pi-desktop's context meter). */
  app.get("/:id/context", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const context = await replies.context(c.get("identity").sub, id.data);
    return context ? c.json({ context }) : notFound(c);
  });

  /**
   * pi-desktop's suggested next steps for a reply: written just after it, so this waits a few seconds for them
   * when they're still on their way. Empty when there are none.
   */
  app.get("/:id/messages/:messageId/next-steps", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    const messageId = SessionId.safeParse(c.req.param("messageId"));
    if (!id.success || !messageId.success) return notFound(c);
    const steps = await replies.nextSteps(c.get("identity").sub, id.data, messageId.data);
    return steps ? c.json({ suggestions: steps }) : notFound(c);
  });

  /** Start again from the brief (decision 20): a new chat holding only an imported chat's brief. */
  app.post("/:id/restart-from-brief", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const made = await store.restartFromBrief(c.get("identity").sub, id.data);
    return made ? c.json({ session: made }, 201) : notFound(c);
  });

  /** A new chat that goes on from one with limits, without the locked part that brought them. */
  app.post("/:id/continue-without", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const made = await store.continueWithout(c.get("identity").sub, id.data);
    return made ? c.json(made, 201) : notFound(c);
  });

  /** pi-desktop's rewrite-my-prompt: a clearer draft, to show as one the person can undo. Nothing is sent. */
  app.post("/:id/rewrite", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = RewriteRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "A draft to rewrite, up to 8,000 characters, and the alias to do it.");
    const rewritten = await replies.rewrite(c.get("identity").sub, id.data, body.data.alias, body.data.draft);
    if (rewritten === "not_local") return c.json<ApiError>({ error: { code: "conflict", message: "A work chat rewrites only with a local model." } }, 409);
    return c.json({ draft: rewritten });
  });

  /** How a device that opens a session finds out a reply is already underway. */
  app.get("/:id/replies/active", async (c) => {
    const id = SessionId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    return c.json({ reply: replies.active(c.get("identity").sub, id.data) });
  });

  app.post("/:id/replies/:replyId/cancel", (c) => {
    const reply = replies.cancel(c.get("identity").sub, c.req.param("id"), c.req.param("replyId"));
    return reply ? c.json({ reply }) : notFound(c);
  });

  /** Allow, or don't, something the reply wants to do in another app. */
  app.post("/:id/replies/:replyId/asks/:toolCallId", async (c) => {
    const body = AnswerAskRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "`allow` must be true or false.");
    return replies.answerAsk(c.get("identity").sub, c.req.param("id"), c.req.param("replyId"), c.req.param("toolCallId"), body.data.allow) ? c.json({ ok: true }) : notFound(c);
  });

  /**
   * SSE. Resumes after `Last-Event-ID`, which a browser's EventSource sends by itself, or `after`, for
   * a device reopening the stream later. A 404 means the reply finished a while ago or the API has
   * restarted, and its message, if there is one, is in `/messages`.
   */
  app.get("/:id/replies/:replyId/events", (c) => {
    const reply = replies.follow(c.get("identity").sub, c.req.param("id"), c.req.param("replyId"));
    if (!reply) return notFound(c);
    const lastSeen = EventId.safeParse(c.req.header("last-event-id") ?? 0);
    const after = EventId.safeParse(c.req.query("after") ?? 0);
    if (!lastSeen.success || !after.success) return invalid(c, "`after` must be a whole number.");
    // Pick 5: `format=ag-ui` gives the same reply as AG-UI events, for anything that speaks it.
    const format = c.req.query("format");
    if (format !== undefined && format !== "ag-ui") return invalid(c, "`format` can only be ag-ui.");
    const translate = format === "ag-ui" ? agUiTranslator(c.req.param("id"), c.req.param("replyId")) : null;

    const response = streamSSE(c, async (stream) => {
      let wait: { stop: () => void } | null = null;
      stream.onAbort(() => wait?.stop());

      let sent = Math.max(lastSeen.data, after.data);
      // Resuming in AG-UI: the earlier events set the translator's state, and what they'd say was already sent.
      if (translate) for (const event of reply.eventsAfter(0).slice(0, sent)) translate(event);
      while (!stream.aborted) {
        for (const event of reply.eventsAfter(sent)) {
          sent += 1;
          if (translate) {
            for (const out of translate(event)) await stream.writeSSE({ id: String(sent), data: JSON.stringify(out) });
          } else {
            await stream.writeSSE({ id: String(sent), data: JSON.stringify(event) });
          }
        }
        // More may have come while those were being written. Nothing would wake a wait for those.
        if (reply.eventsAfter(sent).length > 0) continue;
        if (reply.finished()) return;
        const next = reply.waitForChange(HEARTBEAT_MS);
        wait = next;
        await next.changed;
        if (reply.eventsAfter(sent).length === 0 && !reply.finished() && !stream.aborted) await stream.write(": heartbeat\n\n");
      }
    });
    // `no-transform` keeps Cloudflare from compressing, which would hold events back. These go on
    // afterwards because streamSSE sets its own Cache-Control.
    response.headers.set("Cache-Control", "no-cache, no-transform");
    response.headers.set("X-Accel-Buffering", "no");
    return response;
  });

  return app;
}
