import { AliasesResponse, Message, ProvidersResponse, Reply, Session, Spend, type AliasInfo } from "@warpcore/contracts";
import { z } from "zod";

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const FALLBACK_ERROR = "That didn't go through. Check your connection and try again.";
const SIGNED_OUT_ERROR = "Your sign-in has expired. Your draft is saved.";

/**
 * With an expired sign-in, Cloudflare Access redirects to its own site, which a fetch can't follow, so
 * it looks just like a dropped connection. A request that doesn't follow redirects can tell them apart.
 */
async function signInExpired(): Promise<boolean> {
  try {
    const response = await fetch("/api/me", { redirect: "manual" });
    return response.type === "opaqueredirect" || response.status === 401;
  } catch {
    return false;
  }
}

async function request<T>(schema: z.ZodType<T>, path: string, body?: unknown, verb?: "PUT" | "DELETE"): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: verb ?? (body === undefined ? "GET" : "POST"),
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (await signInExpired()) throw new ApiFailure(401, SIGNED_OUT_ERROR);
    throw err;
  }
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new ApiFailure(response.status, failure?.error?.message ?? FALLBACK_ERROR);
  }
  return schema.parse(await response.json());
}

/** The newest messages a session opens with. */
const OPEN_PAGE = 200;

export const api = {
  aliases: (): Promise<AliasInfo[]> => request(AliasesResponse, "/aliases").then((r) => r.aliases),
  sessions: () => request(z.object({ sessions: z.array(Session) }), "/sessions").then((r) => r.sessions),
  session: (id: string) => request(z.object({ session: Session }), `/sessions/${id}`).then((r) => r.session),
  createSession: (title: string) => request(z.object({ session: Session }), "/sessions", { title }).then((r) => r.session),
  messages: (session: Session) =>
    request(z.object({ messages: z.array(Message) }), `/sessions/${session.id}/messages?after=${Math.max(0, session.lastSeq - OPEN_PAGE)}`).then((r) => r.messages),
  send: (sessionId: string, content: string, alias: string) =>
    request(z.object({ message: Message }), `/sessions/${sessionId}/messages`, { content, alias }).then((r) => r.message),
  startReply: (sessionId: string, alias: string) => request(z.object({ reply: Reply }), `/sessions/${sessionId}/replies`, { alias }).then((r) => r.reply),
  activeReply: (sessionId: string) => request(z.object({ reply: Reply.nullable() }), `/sessions/${sessionId}/replies/active`).then((r) => r.reply),
  cancelReply: (reply: Reply) => request(z.object({ reply: Reply }), `/sessions/${reply.sessionId}/replies/${reply.id}/cancel`, {}),
  spend: () => request(z.object({ spend: Spend }), "/spend").then((r) => r.spend),
  providers: () => request(ProvidersResponse, "/providers").then((r) => r.providers),
  /** The key goes in the body only, so it's never in an address, a history or a log. */
  connectProvider: (id: string, apiKey: string) => request(ProvidersResponse, `/providers/${encodeURIComponent(id)}`, { apiKey }, "PUT").then((r) => r.providers),
  removeProvider: (id: string) => request(ProvidersResponse, `/providers/${encodeURIComponent(id)}`, undefined, "DELETE").then((r) => r.providers),
  eventsUrl: (reply: Reply) => `/api/sessions/${reply.sessionId}/replies/${reply.id}/events`,
};
