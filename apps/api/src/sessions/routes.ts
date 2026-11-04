import { Hono, type Context } from "hono";
import { z } from "zod";
import { CreateSessionRequest, MessagesQuery, SendMessageRequest, type ApiError } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { SessionStore } from "./store";

const SessionId = z.string().uuid();

const notFound = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "No such session." } }, 404);
const invalid = (c: Context, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);

/** Never parses a body it can't read: bad JSON gets the same answer as a bad shape. */
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

export function sessionRoutes(store: SessionStore) {
  const app = new Hono<{ Variables: AccessVariables }>();

  app.get("/", async (c) => c.json({ sessions: await store.list(c.get("identity").sub) }));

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
    const message = await store.append(c.get("identity").sub, id.data, { role: "user", content: body.data.content, alias: body.data.alias ?? null });
    return message ? c.json({ message }, 201) : notFound(c);
  });

  return app;
}
