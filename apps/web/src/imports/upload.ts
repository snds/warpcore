import { ImportPreview } from "@warpcore/contracts";
import { ApiFailure } from "../chat/api";

/** Past this, the export goes in pieces: Cloudflare's free plan refuses one request over 100 MB. */
export const ONE_REQUEST_BYTES = 90 * 1024 * 1024;
const TRIES = 4;

async function answer<T>(res: Response, parse: (body: unknown) => T): Promise<T> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!res.ok) throw new ApiFailure(res.status, body?.error?.message ?? "That didn't go through. Try again.");
  return parse(body);
}

/**
 * The export's bytes. A small one is the request's body; a big one goes in pieces, each sent again if the
 * connection drops, carrying on from what the server says it has. Neither is read into the page first.
 */
export async function upload(file: File, onProgress: (fraction: number) => void = () => {}): Promise<ImportPreview> {
  if (file.size <= ONE_REQUEST_BYTES) {
    const res = await fetch("/api/imports/claude", { method: "POST", headers: { "content-type": "application/zip" }, body: file });
    return answer(res, (b) => ImportPreview.parse(b));
  }
  const json = { "content-type": "application/json" };
  const started = await answer(await fetch("/api/imports/claude/uploads", { method: "POST", headers: json, body: JSON.stringify({ size: file.size }) }), (b) => b as { upload: string; chunkBytes: number; received: number });
  const at = `/api/imports/claude/uploads/${started.upload}`;
  let received = started.received;
  let failures = 0;
  while (received < file.size) {
    onProgress(received / file.size);
    try {
      const res = await fetch(`${at}?offset=${received}`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: file.slice(received, received + started.chunkBytes) });
      const body = (await res.json().catch(() => null)) as { received?: number } | null;
      if (res.status === 409 && typeof body?.received === "number") received = body.received;
      else if (res.ok && typeof body?.received === "number") {
        received = body.received;
        failures = 0;
      } else throw new ApiFailure(res.status, "That didn't go through. Try again.");
    } catch (err) {
      if (++failures >= TRIES) throw err;
      // Ask what arrived, then carry on from there.
      const status = await fetch(at).then((r) => (r.ok ? (r.json() as Promise<{ received: number }>) : null), () => null);
      if (status) received = status.received;
    }
  }
  onProgress(1);
  return answer(await fetch(`${at}/done`, { method: "POST", headers: json, body: "{}" }), (b) => ImportPreview.parse(b));
}
