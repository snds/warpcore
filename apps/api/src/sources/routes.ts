import { Hono, type Context } from "hono";
import { z } from "zod";
import { type ApiError, CreateSourceRequest, type SourcesResponse, UpdateSourceRequest } from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import { KeysNotAllowed, type SourceStore } from "./store";

const SourceId = z.string().uuid();
const notFound = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "No such source." } }, 404);
const invalid = (c: Context, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);
const NO_KEYS = "Keys can't be saved until SOURCES_KEY is set on the server.";
const BAD = "Check the name and address: http or https, a host outside this server, no query or login in it. A key needs https.";

/** Never returns a key. It goes in, and from then on only the header's name comes back. */
export function sourceRoutes(store: SourceStore) {
  const app = new Hono<{ Variables: AccessVariables }>();

  app.get("/", async (c) => c.json<SourcesResponse>({ sources: await store.list(c.get("identity").sub), keysAllowed: store.keysAllowed }));

  app.post("/", async (c) => {
    const body = CreateSourceRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, BAD);
    try {
      return c.json({ source: await store.create(c.get("identity").sub, body.data) }, 201);
    } catch (error) {
      if (error instanceof KeysNotAllowed) return invalid(c, NO_KEYS);
      throw error;
    }
  });

  app.patch("/:id", async (c) => {
    const id = SourceId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = UpdateSourceRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, BAD);
    try {
      const source = await store.update(c.get("identity").sub, id.data, body.data);
      return source ? c.json({ source }) : notFound(c);
    } catch (error) {
      if (error instanceof KeysNotAllowed) return invalid(c, NO_KEYS);
      if (error instanceof Error && /only sent over https/.test(error.message)) return invalid(c, BAD);
      throw error;
    }
  });

  app.delete("/:id", async (c) => {
    const id = SourceId.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    return (await store.remove(c.get("identity").sub, id.data)) ? c.body(null, 204) : notFound(c);
  });

  return app;
}
