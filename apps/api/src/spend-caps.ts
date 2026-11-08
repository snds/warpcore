import { SpendCaps } from "@warpcore/contracts";

/** The two caps (dec-02), read and set through apps/provider-admin, which applies them in the gateway. */
export type SpendCapsClient = {
  get: () => Promise<SpendCaps>;
  set: (caps: SpendCaps) => Promise<SpendCaps>;
};

export class SpendCapsError extends Error {
  override name = "SpendCapsError";
  constructor(readonly code: "invalid" | "unavailable") {
    super(code);
  }
}

const TIMEOUT_MS = 15_000;

export function createSpendCaps(config: { url: string; token: string }, fetchFn: typeof fetch = fetch): SpendCapsClient {
  const call = async (method: "GET" | "PUT", body?: SpendCaps) => {
    let response: Response;
    try {
      response = await fetchFn(`${config.url}/caps`, {
        method,
        headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new SpendCapsError("unavailable");
    }
    if (response.status === 400) throw new SpendCapsError("invalid");
    if (!response.ok) throw new SpendCapsError("unavailable");
    const parsed = SpendCaps.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new SpendCapsError("unavailable");
    return parsed.data;
  };
  return { get: () => call("GET"), set: (caps) => call("PUT", caps) };
}
