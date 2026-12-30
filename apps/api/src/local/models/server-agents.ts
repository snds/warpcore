import { ServerAgentPiece, type AskServerAgent, type ServerAgents } from "@warpcore/contracts/sync";
import { type ChatMessage, type GatewayChunk, GatewayError, type GatewayStream, type StreamOptions } from "../../gateway";

/** The agents connected on the person's own server, as one more who can answer here. */
export const YOUR_SERVER = "your-server";

/** What the link to the server gives: who is connected there, and one prompt sent as the person. */
export type AgentsThere = { agents: () => ServerAgents | null; askAgent: (body: AskServerAgent, signal: AbortSignal) => Promise<Response> };

/** Longer than the server is ever silent. */
const SILENT_MS = 60_000;

async function* pieces(body: ReadableStream<Uint8Array>, silentMs: number): AsyncGenerator<ServerAgentPiece> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      let timer: NodeJS.Timeout | undefined;
      const silent = new Promise<never>((_, no) => (timer = setTimeout(() => no(new GatewayError("unreachable")), silentMs)));
      const { done, value } = await Promise.race([reader.read(), silent]).finally(() => clearTimeout(timer));
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const piece = ServerAgentPiece.safeParse(JSON.parse(line.slice(5)));
        if (!piece.success) throw new GatewayError("gateway_error");
        yield piece.data;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/** Asks the server's agents for a job. The server picks who answers, by its own order and caps. */
export async function askServer(there: AgentsThere, alias: string, messages: ChatMessage[], signal: AbortSignal, options?: StreamOptions, silentMs = SILENT_MS): Promise<GatewayStream> {
  let response: Response;
  try {
    response = await there.askAgent({ alias, messages, ...(options?.thinking === false && { thinking: false }), ...(options?.tools?.length && { tools: options.tools }) }, signal);
  } catch (err) {
    if (signal.aborted) throw err;
    throw new GatewayError("unreachable");
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new GatewayError("gateway_error");
  }
  const said = pieces(response.body, silentMs);
  // A line cut off, or words that aren't ours, is a failure like any other; a Stop stays a stop.
  const next = async (): Promise<ServerAgentPiece> => {
    try {
      const { done, value } = await said.next();
      if (done) throw new GatewayError("gateway_error");
      if ("failed" in value) throw new GatewayError(value.failed);
      return value;
    } catch (err) {
      if (!(err instanceof GatewayError)) await said.return(undefined);
      if (signal.aborted || err instanceof GatewayError) throw err;
      throw new GatewayError("gateway_error");
    }
  };
  const first = await next();
  if (!("model" in first)) throw new GatewayError("gateway_error");
  async function* chunks(): AsyncGenerator<GatewayChunk> {
    try {
      for (;;) {
        const piece = await next();
        if ("done" in piece) return;
        if ("model" in piece || "failed" in piece) continue;
        yield piece;
      }
    } finally {
      await said.return(undefined);
    }
  }
  return { model: first.model, provider: YOUR_SERVER, routing: first.routing, chunks: chunks() };
}
