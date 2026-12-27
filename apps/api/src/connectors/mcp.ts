import { Client, OAuthError, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider, type OAuthDiscoveryState, type StoredOAuthClientInformation, type StoredOAuthTokens, type Tool } from "@modelcontextprotocol/client";
import type { AbilityKind } from "@warpcore/contracts/connected-apps";
import type { StoredTool } from "../db/schema";

/**
 * One app over the Model Context Protocol: what it is, what it can do, its sign-in, and one call at a time. A
 * connection lasts for one of those and closes. Where any of it is kept is `apps.ts`'s job.
 */

/** A person's sign-in to one app: Warpcore's registration with it, and the tokens it gave. */
export type SignIn = { client?: StoredOAuthClientInformation; tokens?: StoredOAuthTokens; discovery?: OAuthDiscoveryState };
export type Seen = { name: string | null; tools: StoredTool[] };

/** The app wants a sign-in, or the one kept no longer works. */
export class NeedsSignIn extends Error {}

const LOOK_MS = 20_000;
const CALL_MS = 60_000;
/** More than any one app needs. Each is sent with every message, so a longer list would cost more than it helps. */
const MAX_TOOLS = 80;
const MAX_RESULT = 30_000;

const oneLine = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);

/** An app's own word for what an ability does. Silence counts as a change, so it asks first. */
export function kindOf(tool: Pick<Tool, "annotations">): AbilityKind {
  if (tool.annotations?.readOnlyHint === true) return "read";
  return tool.annotations?.destructiveHint === true ? "delete" : "change";
}

const titled = (tool: Tool) => oneLine(tool.title ?? tool.annotations?.title ?? tool.name.replace(/[_-]+/g, " "), 80) || tool.name.slice(0, 80);

const signInLost = (err: unknown) => err instanceof UnauthorizedError || err instanceof OAuthError || (err as { status?: number } | null)?.status === 401;

type Reach = { url: string; fetchFn: typeof fetch; provider?: OAuthClientProvider };

async function connected<T>({ url, fetchFn, provider }: Reach, work: (client: Client) => Promise<T>): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(url), { fetch: fetchFn, onInsufficientScope: "throw", ...(provider ? { authProvider: provider } : {}) });
  const client = new Client({ name: "Warpcore", version: "1.0.0" }, { capabilities: {}, versionNegotiation: { mode: "auto" } });
  try {
    await client.connect(transport, { timeout: LOOK_MS });
    return await work(client);
  } catch (err) {
    throw signInLost(err) ? new NeedsSignIn("The app needs a sign-in.") : err;
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function see(client: Client): Promise<Seen> {
  const { tools } = client.getServerCapabilities()?.tools ? await client.listTools(undefined, { timeout: LOOK_MS }) : { tools: [] };
  const server = client.getServerVersion();
  return {
    name: oneLine(server?.title ?? server?.name ?? "", 60) || null,
    tools: tools.slice(0, MAX_TOOLS).map((tool) => ({ name: tool.name, title: titled(tool), kind: kindOf(tool), description: (tool.description ?? "").slice(0, 1024), parameters: tool.inputSchema as Record<string, unknown> })),
  };
}

export const look = (reach: Reach): Promise<Seen> => connected(reach, see);

/** An answer as text. Pictures and files are named, not sent. */
export function resultText(result: { content?: unknown; structuredContent?: unknown }): string {
  const blocks = Array.isArray(result.content) ? (result.content as { type: string; text?: string; name?: string; uri?: string; resource?: { text?: string; uri?: string } }[]) : [];
  const text = blocks
    .map((block) => block.text ?? block.resource?.text ?? (block.type === "resource_link" ? `${block.name ?? "Link"}: ${block.uri}` : `[${block.type}]`))
    .join("\n\n");
  const whole = text || (result.structuredContent ? JSON.stringify(result.structuredContent) : "");
  return whole.length > MAX_RESULT ? `${whole.slice(0, MAX_RESULT)}\n[cut: the answer was longer]` : whole;
}

export const call = (reach: Reach, tool: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<{ text: string; failed: boolean }> =>
  connected(reach, async (client) => {
    const result = await client.callTool({ name: tool, arguments: args }, { timeout: CALL_MS, maxTotalTimeout: CALL_MS, ...(signal ? { signal } : {}) });
    return { text: resultText(result), failed: result.isError === true };
  });

/**
 * The library's view of a sign-in. `save` keeps each change at once: some apps change the refresh token on every use,
 * and one lost is a sign-in lost. Without `started`, nobody is there to sign in, so a sign-in that no longer works
 * ends there instead of registering again.
 */
export function signInProvider(opts: { signIn: SignIn; redirectUrl: string; save?: (signIn: SignIn) => Promise<void>; started?: { state: string; open: (url: URL) => void } }): OAuthClientProvider {
  const { signIn, started } = opts;
  let verifier = "";
  const keep = async (change: SignIn) => {
    Object.assign(signIn, change);
    await opts.save?.(signIn);
  };
  return {
    redirectUrl: opts.redirectUrl,
    clientMetadata: { client_name: "Warpcore", redirect_uris: [opts.redirectUrl], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] },
    // What it warns about can quote an app's own words, which don't belong in this server's log.
    sdkLogger: {},
    clientInformation: () => signIn.client,
    tokens: () => signIn.tokens,
    saveTokens: (tokens) => keep({ tokens }),
    discoveryState: () => signIn.discovery,
    saveDiscoveryState: (discovery) => keep({ discovery }),
    codeVerifier: () => verifier,
    saveCodeVerifier: (value) => void (verifier = value),
    redirectToAuthorization: (url) => {
      if (!started) throw new UnauthorizedError("The sign-in ended.");
      started.open(url);
    },
    ...(started ? { state: () => started.state, saveClientInformation: (client: StoredOAuthClientInformation) => keep({ client }) } : {}),
  };
}

/** Starts a sign-in. Null: the app needed none. Otherwise where to send the person, and how to finish when they're back. */
export async function startSignIn(opts: { url: string; fetchFn: typeof fetch; redirectUrl: string; state: string; client?: StoredOAuthClientInformation }): Promise<{ at: string; finish: (back: URLSearchParams) => Promise<{ signIn: SignIn; seen: Seen }> } | null> {
  const signIn: SignIn = opts.client ? { client: opts.client } : {};
  let at: URL | null = null;
  const provider = signInProvider({ signIn, redirectUrl: opts.redirectUrl, started: { state: opts.state, open: (url) => void (at = url) } });
  const transport = new StreamableHTTPClientTransport(new URL(opts.url), { fetch: opts.fetchFn, authProvider: provider, onInsufficientScope: "throw" });
  const client = new Client({ name: "Warpcore", version: "1.0.0" }, { capabilities: {}, versionNegotiation: { mode: "auto" } });
  try {
    await client.connect(transport, { timeout: LOOK_MS });
    return null;
  } catch (err) {
    const to = at as URL | null;
    if (!to) throw err;
    // It opens in the person's browser, so it can only be a web page.
    if (to.protocol !== "https:") throw new Error("The app's sign-in page isn't on https.");
    return {
      at: to.href,
      async finish(back) {
        await transport.finishAuth(back);
        return { signIn, seen: await look({ url: opts.url, fetchFn: opts.fetchFn, provider }) };
      },
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}

/** Tells the app the sign-in is over, when it takes that. It's forgotten here either way. */
export async function endSignIn(signIn: SignIn, fetchFn: typeof fetch): Promise<void> {
  const at = (signIn.discovery?.authorizationServerMetadata as { revocation_endpoint?: string } | undefined)?.revocation_endpoint;
  const token = signIn.tokens?.refresh_token ?? signIn.tokens?.access_token;
  if (!at || !token || !signIn.client) return;
  const secret = (signIn.client as { client_secret?: string }).client_secret;
  await fetchFn(at, { method: "POST", signal: AbortSignal.timeout(5_000), body: new URLSearchParams({ token, client_id: signIn.client.client_id, ...(secret ? { client_secret: secret } : {}) }) });
}
