import type { ApiError } from "@warpcore/contracts";
import { AskServerAgent, type ServerAgentPiece, type ServerAgents } from "@warpcore/contracts/sync";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { streamSSE } from "hono/streaming";
import type { AccessVariables } from "../access";
import { type Gateway, GatewayError } from "../gateway";
import type { Providers } from "../providers";
import type { UsageService } from "../usage/service";
import type { AskProvider } from "./one-provider";

/** Cloudflare gives up on an answer that says nothing for 100 seconds, and a model can think for longer. */
const STILL_HERE_MS = 15_000;
/** As much as nginx lets through (deploy/nginx.conf, /api/sync/). */
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * This server's agents, for the person's own desktop app. It asks one of them, or for a job and the
 * server's gateway picks, within the server's caps either way: the keys stay here, and so does nothing of what was said.
 */
export function agentRoutes(gateway: Gateway | null, providers: Pick<Providers, "list"> | null, one: { usage: Pick<UsageService, "read">; ask: AskProvider } | null, { off, stillHereMs = STILL_HERE_MS }: { off: boolean; stillHereMs?: number }) {
  const none = { error: { code: "not_found", message: "No agents are connected here." } } satisfies ApiError;
  return new Hono<{ Variables: AccessVariables }>()
    .use("*", async (c, next) => (off || !gateway ? c.json(none, 404) : next()))
    .get("/", async (c) => {
      const connected = ((await providers?.list().catch(() => null))?.providers ?? []).filter((it) => it.connected && it.aliases.length > 0);
      const usage = one && (await one.usage.read().catch(() => null))?.agents;
      const agents = connected.flatMap(({ id, label, plan, trains, aliases }) => {
        const it = usage?.find((agent) => agent.id === id);
        return it ? [{ id, label, plan, trains, aliases, usageUrl: it.usageUrl, left: it.left, limits: it.limits, extra: it.extra, credits: it.credits }] : [];
      });
      return c.json<ServerAgents>({
        ...(usage && { agents }),
        names: connected.map((it) => it.label),
        trains: connected.some((it) => it.trains),
        aliases: gateway!.aliases().map(({ alias, model }) => ({ alias, model })),
      });
    })
    .use("/ask", bodyLimit({ maxSize: MAX_BYTES }))
    .post("/ask", async (c) => {
      const body = AskServerAgent.safeParse(await c.req.json().catch(() => null));
      if (!body.success || (body.data.agent ? !one : !gateway!.aliases().some((it) => it.alias === body.data.alias))) return c.json<ApiError>({ error: { code: "invalid_request", message: "That can't be asked here." } }, 400);
      const { alias, agent, messages, thinking, tools } = body.data;
      const options = { ...(thinking === false && { thinking }), ...(tools?.length && { tools }) };
      const stop = new AbortController();
      const response = streamSSE(c, async (stream) => {
        // The person pressed Stop, or the app went away: the model stops too.
        stream.onAbort(() => stop.abort());
        const say = (piece: ServerAgentPiece) => stream.writeSSE({ data: JSON.stringify(piece) });
        const timer = setInterval(() => void stream.write(": still here\n\n").catch(() => undefined), stillHereMs);
        try {
          const opened = agent ? await one!.ask(agent, alias, messages, stop.signal, options) : await gateway!.stream(alias, messages, stop.signal, options);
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
