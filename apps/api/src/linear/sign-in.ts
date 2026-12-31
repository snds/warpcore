import { createHash, randomBytes } from "node:crypto";
import { checkGranted, LinearRefused, TOKEN_URL } from "./app-token";
import { GRAPHQL_URL } from "./direct";

/**
 * Linear's own sign-in page, instead of a client id and secret typed in by hand. Warpcore is one public app at Linear,
 * so nothing secret ships with it: PKCE ties the code that comes back to the sign-in that asked. It acts as the person
 * (D30): Linear gives an app a name of its own only with its secret, which an app people install can't hide. The
 * typed-in app has its secret, so that one still acts as Warpcore.
 */
export const AUTHORIZE_URL = "https://linear.app/oauth/authorize";
const REVOKE_URL = "https://api.linear.app/oauth/revoke";

/** What filing issues, moving them, and commenting on them need, and no more. */
export const PERSON_SCOPES = ["read", "issues:create", "comments:create"] as const;

export type LinearTeam = { key: string; name: string };
export type SignedIn = { access: string; refresh: string; expiresAt: Date };

/** Linear won't renew this sign-in any more: the person removed Warpcore there, or it went unused too long. */
export class SignInEnded extends Error {}

/** A sign-in that didn't finish. Its message is for the person: what happened, and what to do about it. */
export class SignInFailed extends Error {}

/** Why it didn't finish, in the person's words. Only errors made here are quoted; anything else could hold a secret. */
export function whyFailed(error: unknown): SignInFailed {
  if (error instanceof SignInFailed) return error;
  if (error instanceof SignInEnded) return new SignInFailed("Linear didn't accept its own sign-in code. Try again.");
  if (error instanceof LinearRefused) return new SignInFailed(error.message);
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || error instanceof TypeError) return new SignInFailed("Warpcore couldn't reach Linear. Try again in a minute.");
  return new SignInFailed("Warpcore couldn't keep the sign-in. Try again.");
}

export function startLinearSignIn({ clientId, redirectUrl, state }: { clientId: string; redirectUrl: string; state: string }): { at: string; verifier: string } {
  const verifier = randomBytes(32).toString("base64url");
  const at = new URL(AUTHORIZE_URL);
  for (const [name, value] of Object.entries({
    client_id: clientId,
    redirect_uri: redirectUrl,
    response_type: "code",
    scope: PERSON_SCOPES.join(","),
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }))
    at.searchParams.set(name, value);
  return { at: at.href, verifier };
}

async function tokens(fetchFn: typeof fetch, now: number, ask: Record<string, string>): Promise<SignedIn> {
  const response = await fetchFn(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(ask).toString(),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.status !== 200) {
    // Never Linear's whole answer: only its short code for why.
    const why = typeof answer.error === "string" ? answer.error.slice(0, 60) : "no reason given";
    if (why === "invalid_grant") throw new SignInEnded("Linear's sign-in ended. Reconnect Linear in Settings.");
    if (why === "invalid_client") throw new LinearRefused("Linear no longer accepts this sign-in. In Settings, open … beside Linear and pick Use your own Linear app.");
    throw new LinearRefused(`Linear refused the sign-in (${response.status}: ${why}).`);
  }
  const { access_token: access, refresh_token: refresh = ask.refresh_token, expires_in: seconds, scope } = answer;
  if (typeof access !== "string" || !access || typeof refresh !== "string" || !refresh || typeof seconds !== "number") throw new LinearRefused("Linear's answer had no sign-in in it.");
  if (scope !== undefined || !ask.refresh_token) checkGranted((Array.isArray(scope) ? scope.map(String) : String(scope ?? "").split(/[,\s]+/)).filter(Boolean), PERSON_SCOPES);
  return { access, refresh, expiresAt: new Date(now + seconds * 1000) };
}

export const finishLinearSignIn = (it: { clientId: string; redirectUrl: string; code: string; verifier: string; fetchFn: typeof fetch; now: number }) =>
  tokens(it.fetchFn, it.now, { grant_type: "authorization_code", code: it.code, redirect_uri: it.redirectUrl, client_id: it.clientId, code_verifier: it.verifier });

/** Each one works once and brings the next, so the new one has to be kept. */
export const renewLinearSignIn = (it: { clientId: string; refresh: string; fetchFn: typeof fetch; now: number }) =>
  tokens(it.fetchFn, it.now, { grant_type: "refresh_token", refresh_token: it.refresh, client_id: it.clientId });

export async function endLinearSignIn(token: string, fetchFn: typeof fetch): Promise<void> {
  await fetchFn(REVOKE_URL, { method: "POST", headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(5_000) });
}

/** The teams tasks could be filed in. */
export async function linearTeams(token: string, fetchFn: typeof fetch): Promise<LinearTeam[]> {
  const response = await fetchFn(GRAPHQL_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query: "query{teams(first:100){nodes{key name}}}" }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const answer = (await response.json().catch(() => ({}))) as { data?: { teams?: { nodes?: LinearTeam[] } }; errors?: unknown[] };
  if (response.status !== 200 || answer.errors?.length) throw new LinearRefused(`Linear signed in, but wouldn't list its teams (${response.status}).`);
  const teams = (answer.data?.teams?.nodes ?? []).map(({ key, name }) => ({ key, name }));
  if (teams.length === 0) throw new LinearRefused("You aren't in a team in that Linear workspace. Join one, then connect again.");
  return teams.sort((a, b) => a.name.localeCompare(b.name));
}
