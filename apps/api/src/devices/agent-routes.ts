import type { ApiError } from "@warpcore/contracts";
import { AskServerAgent, type ServerAgentPiece, type ServerAgents } from "@warpcore/contracts/sync";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { streamSSE } from "hono/streaming";
import type { AccessVariables } from "../access";
import { type Gateway, GatewayError } from "../gateway";
import type { Providers } from "../providers";

/** Cloudflare gives up on an answer that says nothing for 100 seconds, and a model can think for longer. */
const STILL_HERE_MS = 15_000;
/** As much as nginx lets through (deploy/nginx.conf, /api/sync/). */
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * This server's agents, for the person's own desktop app. It asks for a job and the server's gateway answers, within the
 * server's caps: the keys stay here, and so does nothing of what was said.
 */
export function agentRoutes(gateway: Gateway | null, providers: Pick<Providers, "list"> | null, { off, stillHereMs = STILL_HERE_MS }: { off: boolean; stillHereMs?: number }) {
  const none = { error: { code: "not_found", message: "No agents are connected here." } } satisfies ApiError;
  return new Hono<{ Variables: AccessVariables }>()
    .use("*", async (c, next) => (off || !gateway ? c.json(none, 404) : next()))
    .get("/", async (c) => {
      const connected = ((await providers?.list().catch(() => null))?.providers ?? []).filter((it) => it.connected && it.aliases.length > 0);
      return c.json<ServerAgents>({
        names: connected.map((it) => it.label),
        trains: connected.some((it) => it.trains),
        aliases: gateway!.aliases().map(({ alias, model }) => ({ alias, model })),
      });
    })
    .use("/ask", bodyLimit({ maxSize: MAX_BYTES }))
    .post("/ask", async (c) => {
      const body = AskServerAgent.safeParse(await c.req.json().catch(() => null));
      if (!body.success || !gateway!.aliases().some((it) => it.alias === body.data.alias)) return c.json<ApiError>({ error: { code: "invalid_request", message: "That can't be asked here." } }, 400);
      const { alias, messages, thinking, tools } = body.data;
      const stop = new AbortController();
      const response = streamSSE(c, async (stream) => {
        // The person pressed Stop, or the app went away: the model stops too.
        stream.onAbort(() => stop.abort());
        const say = (piece: ServerAgentPiece) => stream.writeSSE({ data: JSON.stringify(piece) });
        const timer = setInterval(() => void stream.write(": still here\n\n").catch(() => undefined), stillHereMs);
        try {
          const opened = await gateway!.stream(alias, messages, stop.signal, { ...(thinking === false && { thinking }), ...(tools?.length && { tools }) });
          await say({ model: opened.model, routing: opened.routing });
          for await (const chunk of opened.chunks) await say(chunk);
          await say({ done: true });
        } catch (err) {
          if (!stop.signal.aborted) await say({ failed: err instanceof GatewayError ? err.code : "gateway_error" });
        } finally {
          clearInterval(timer);
        }
      });
      response.headers.set("cache-control", "no-store");
      // nginx holds an answer back until it has a page of it, unless told not to.
      response.headers.set("x-accel-buffering", "no");
      return response;
    });
}
