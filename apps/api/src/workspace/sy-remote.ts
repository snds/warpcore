import { type GatheredSource, WorkspaceLocked } from "./context";

/**
 * Synapse's remote context (synapse `docs/remote-context.md`): for a Warpcore that doesn't run beside
 * Synapse, such as the Unraid deploy, a Docker install, or anyone's server. One call over Tailscale:
 * `POST /v1/context {request}` with the shared token, and Synapse answers with the files the router picks,
 * minus what may not leave its device (work files, files marked to stay, folders excluded there).
 *
 * - 200 → `{ state: "attached" | "none", skills, files: [{ path, tokens, text }], left, withheld }`.
 * - 423 → locked. 401 → the tokens don't match.
 * - Anything else, or no answer: the task runs without context, and the chip hides.
 *
 * `clean` runs over every file before it's kept: the customer scrubber, so a work term that slipped
 * Synapse's rules still never reaches a model. The token is sent only to `url` and never logged.
 */
export function syRemoteSource(options: { url: string; token: string; clean?: (text: string) => string; fetchFn?: typeof fetch }): GatheredSource {
  const doFetch = options.fetchFn ?? fetch;
  const clean = options.clean ?? ((text: string) => text);
  const endpoint = `${options.url.replace(/\/+$/, "")}/v1/context`;
  return {
    async gather(request) {
      const response = await doFetch(endpoint, {
        method: "POST",
        headers: { authorization: `Bearer ${options.token}`, "content-type": "application/json" },
        body: JSON.stringify({ request }),
        redirect: "error",
        signal: AbortSignal.timeout(4_000),
      });
      if (response.status === 423) throw new WorkspaceLocked("locked: unlock to see or change the workspace");
      if (!response.ok) throw new Error(`Synapse answered ${response.status}`);
      const body = (await response.json()) as { skills?: unknown; files?: unknown; left?: unknown };
      const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
      const files = (Array.isArray(body.files) ? body.files : [])
        .filter((f): f is { path: string; text: string } => typeof f?.path === "string" && typeof f?.text === "string")
        .map((f) => ({ path: f.path, text: clean(f.text) }));
      return { skills: strings(body.skills), files, left: strings(body.left) };
    },
  };
}
