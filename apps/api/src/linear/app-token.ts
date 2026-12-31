/**
 * G3 (Synapse tray design, approved 2026-11-28): Warpcore's own Linear sign-in, for when Synapse isn't on the
 * same system. The same app token Synapse's sy-access mints (crates/sy-access/src/linear_app.rs): the client
 * credentials grant with a Linear OAuth app's client id and secret, exactly the mirror's four scopes, and a
 * refusal of any answer that grants more or less. Errors never include the secret or the token.
 */
export const MIRROR_SCOPES = ["read", "write", "app:assignable", "app:mentionable"] as const;
export const TOKEN_URL = "https://api.linear.app/oauth/token";

export type AppToken = { token: string; expiresAt: Date | null; scopes: string[] };

/** Linear answered, and the answer won't do. The message says why and never holds a secret or a token. */
export class LinearRefused extends Error {}

/** Linear writes scopes with commas or spaces. */
const split = (s: string) => s.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);

/** The granted scopes must be exactly the ones asked for: more can do too much, fewer fail later, far from the reason. */
export function checkGranted(granted: string[], asked: readonly string[] = MIRROR_SCOPES): void {
  const extra = granted.filter((g) => !asked.includes(g));
  if (extra.length) throw new LinearRefused(`Linear granted more than the mirror needs (${extra.join(", ")}). Remove those scopes from the app in Linear's settings, then connect again.`);
  const missing = asked.filter((a) => !granted.includes(a));
  if (missing.length) throw new LinearRefused(`Linear didn't grant ${missing.join(", ")}, which the mirror needs.`);
}

export async function mintAppToken(input: { clientId: string; clientSecret: string; fetchFn?: typeof fetch; now?: number; tokenUrl?: string }): Promise<AppToken> {
  const clientId = input.clientId.trim();
  if (!clientId) throw new Error("A client id is needed.");
  if (!input.clientSecret.trim()) throw new Error("A client secret is needed.");
  const response = await (input.fetchFn ?? fetch)(input.tokenUrl ?? TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: input.clientSecret.trim(), scope: MIRROR_SCOPES.join(",") }).toString(),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.status !== 200) {
    const why = typeof answer.error_description === "string" ? answer.error_description : typeof answer.error === "string" ? answer.error : "no reason given";
    throw new Error(`Linear refused the sign-in (${response.status}: ${why}).`);
  }
  if (typeof answer.access_token !== "string" || !answer.access_token) throw new Error("Linear's answer had no token.");
  // An answer that doesn't say what it granted is refused: least scope has to be shown.
  if (typeof answer.scope !== "string") throw new Error("Linear's answer didn't say which scopes it granted.");
  const scopes = split(answer.scope);
  checkGranted(scopes);
  const now = input.now ?? Date.now();
  return { token: answer.access_token, expiresAt: typeof answer.expires_in === "number" ? new Date(now + answer.expires_in * 1000) : null, scopes };
}
