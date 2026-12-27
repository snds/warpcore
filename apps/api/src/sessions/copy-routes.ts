import type { ApiError } from "@warpcore/contracts";
import { PutChatRequest, type ChatHeadsResponse } from "@warpcore/contracts/sync";
import { Hono } from "hono";
import { z } from "zod";
import type { AccessVariables } from "../access";
import type { ChatCopies } from "./copies";

const Id = z.string().uuid();
const After = z.coerce.number().int().nonnegative().catch(0);

/** `busy`: a reply is being written in it. The app fills it in, as it starts the replies. */
export type ChatCopying = { copies: ChatCopies; busy: (sub: string, id: string) => boolean };

/** The person's chats, whole, for their desktop app to keep the same ones. Each is the viewer's own. */
export function chatCopyRoutes({ copies, ...chats }: ChatCopying, { off }: { off: boolean }) {
  const busy = chats.busy;
  const gone = { error: { code: "not_found", message: "No such chat." } } satisfies ApiError;
  return new Hono<{ Variables: AccessVariables }>()
    .use("*", async (c, next) => (off ? c.json(gone, 404) : next()))
    .get("/chats", async (c) => {
      const { sub } = c.get("identity");
      return c.json<ChatHeadsResponse>({ chats: (await copies.heads(sub)).map((it) => ({ ...it, busy: busy(sub, it.id) })) });
    })
    .get("/chats/:id/marks", async (c) => {
      const id = Id.safeParse(c.req.param("id"));
      const marks = id.success ? await copies.marks(c.get("identity").sub, id.data) : null;
      return marks ? c.json({ marks }) : c.json(gone, 404);
    })
    .get("/chats/:id/messages", async (c) => {
      const id = Id.safeParse(c.req.param("id"));
      const some = id.success ? await copies.messages(c.get("identity").sub, id.data, After.parse(c.req.query("after"))) : null;
      return some ? c.json(some) : c.json(gone, 404);
    })
    .put("/chats/:id", async (c) => {
      const body = PutChatRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success || body.data.chat.id !== c.req.param("id")) return c.json<ApiError>({ error: { code: "invalid_request", message: "That chat can't be read." } }, 400);
      const { sub } = c.get("identity");
      if (busy(sub, body.data.chat.id) || !(await copies.put(sub, body.data))) return c.json<ApiError>({ error: { code: "conflict", message: "That chat changed meanwhile." } }, 409);
      return c.body(null, 204);
    });
}
