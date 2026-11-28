import type { LinearPort } from "./port";
import { syCall } from "../workspace/sy-service";

/**
 * `linear-sy`: Synapse's Linear route (docs/linear/mirror.md). Synapse holds the app token in sy-access and
 * turns each call into one fixed GraphQL request, so Warpcore never sees the token (TX16).
 *
 * Two ways to reach it, like workspace context:
 * - beside Synapse: sy-service's local socket, methods `linear.ensure_issue`, `linear.open_session`, …
 * - from another machine (the Unraid deploy): `POST <url>/v1/linear/<call>` over Tailscale with the shared token.
 *
 * Error -32001 (or 423) means Synapse is locked, and -32003 (or 403) that the app isn't signed in or the
 * call isn't allowed. Either way the mirror waits and tries again; nothing is lost, since it resends what differs.
 */
type Call = (method: string, params: Record<string, unknown>) => Promise<unknown>;

function portOver(call: Call): LinearPort {
  const record = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
  const text = (value: unknown, what: string) => {
    if (typeof value !== "string" || !value) throw new Error(`linear-sy answered without ${what}`);
    return value;
  };
  return {
    async ensureIssue(input) {
      const answer = record(await call("ensure_issue", input));
      return { issueId: text(answer.issue_id, "an issue id"), url: typeof answer.url === "string" ? answer.url : null };
    },
    async openSession({ issueId, links }) {
      const answer = record(await call("open_session", { issue_id: issueId, links }));
      return { agentSessionId: text(answer.agent_session_id, "an agent session id") };
    },
    async activity({ agentSessionId, ...rest }) {
      await call("activity", { agent_session_id: agentSessionId, ...rest });
    },
    async plan({ agentSessionId, steps }) {
      await call("plan", { agent_session_id: agentSessionId, steps });
    },
    async status({ issueId, status }) {
      await call("status", { issue_id: issueId, status });
    },
    async signin() {
      const answer = record(await call("signin", {}));
      const at = typeof answer.expires_at === "number" ? new Date(answer.expires_at * 1000).toISOString() : null;
      return { signedIn: answer.signed_in === true, expiresAt: at };
    },
  };
}

export function syLinearLocal(socketPath: string): LinearPort {
  return portOver((method, params) => syCall(socketPath, `linear.${method}`, params));
}

export function syLinearRemote(options: { url: string; token: string; fetchFn?: typeof fetch }): LinearPort {
  const doFetch = options.fetchFn ?? fetch;
  const base = `${options.url.replace(/\/+$/, "")}/v1/linear`;
  return portOver(async (method, params) => {
    const response = await doFetch(`${base}/${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${options.token}`, "content-type": "application/json" },
      body: JSON.stringify(params),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 423) throw new Error("Synapse is locked");
    if (response.status === 403) throw new Error("linear-sy refused: the Linear app isn't signed in, or the call isn't allowed");
    if (!response.ok) throw new Error(`linear-sy answered ${response.status}`);
    return response.json();
  });
}
