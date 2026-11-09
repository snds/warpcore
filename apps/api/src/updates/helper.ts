/**
 * D12 step 4: the client for snds/app-updates' restart helper (host-helper/src/protocol.rs). Every call is
 * signed with the stack's key over the method, path, stack, time, a fresh nonce and the body; every reply
 * that succeeds is checked against the same key and that nonce, so nobody else can answer for the helper.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const DOMAIN = "snds-app-updates-host-helper/1";

export type HelperConfig = { url: string; stack: string; key: string };

const sha256 = (body: string) => createHash("sha256").update(body).digest("hex");
const hmac = (key: Buffer, input: string) => createHmac("sha256", key).update(input).digest("hex");

export function requestInput(method: string, path: string, stack: string, time: number, nonce: string, body: string): string {
  return `${DOMAIN}\nrequest\n${method}\n${path}\n${stack}\n${time}\n${nonce}\n${sha256(body)}`;
}

export function replyInput(nonce: string, status: number, body: string): string {
  return `${DOMAIN}\nreply\n${nonce}\n${status}\n${sha256(body)}`;
}

const StepReport = z.object({ service: z.string(), exit_code: z.number().nullable().optional(), ok: z.boolean(), output: z.string() });
const ErrorReply = z.object({ error: z.string(), message: z.string() });

export const StatusReply = z.object({
  stack: z.string(),
  services: z.array(z.object({ service: z.string(), state: z.string(), image: z.string().nullable().optional(), digest: z.string().nullable().optional() })),
  progress: z
    .object({
      running: z.object({ operation: z.string(), step: z.string(), started: z.number() }).optional(),
      last: z
        .object({
          operation: z.string(),
          started: z.number(),
          finished: z.number(),
          ok: z.boolean(),
          failed_step: z.string().optional(),
          error: ErrorReply.optional(),
          after: StepReport.optional(),
        })
        .optional(),
    })
    .default({}),
});
export type StatusReply = z.infer<typeof StatusReply>;

export const UpdateReply = z.object({
  stack: z.string(),
  services: z.array(z.string()),
  before: StepReport.optional(),
  after: StepReport.optional(),
});
export type UpdateReply = z.infer<typeof UpdateReply>;

/** The helper refused, with its code (`busy`, `digest_mismatch`, `before_failed`…) and a sentence to show as is. */
export class HelperRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The helper couldn't be reached, or its answer wasn't its own. */
export class HelperUnreachable extends Error {}

export type HelperClient = {
  status(): Promise<StatusReply>;
  update(tag: string, expectDigests: Record<string, string>): Promise<UpdateReply>;
  restart(): Promise<void>;
};

const STATUS_MS = 10_000;
/** The helper waits up to 20 minutes for a pull, then backs up, recreates and self-tests. */
const UPDATE_MS = 40 * 60_000;
const RESTART_MS = 5 * 60_000;

export function createHelperClient(config: HelperConfig, opts: { fetchFn?: typeof fetch; now?: () => number } = {}): HelperClient {
  const fetchFn = opts.fetchFn ?? fetch;
  const now = opts.now ?? Date.now;
  const key = Buffer.from(config.key, "hex");
  const base = config.url.replace(/\/+$/, "");

  async function call<T>(path: string, payload: unknown, schema: z.ZodType<T, z.ZodTypeDef, unknown>, timeoutMs: number): Promise<T> {
    const body = JSON.stringify(payload);
    const time = Math.floor(now() / 1000);
    const nonce = randomBytes(16).toString("hex");
    let response: Response;
    try {
      response = await fetchFn(`${base}${path}`, {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "x-helper-stack": config.stack,
          "x-helper-time": String(time),
          "x-helper-nonce": nonce,
          "x-helper-signature": hmac(key, requestInput("POST", path, config.stack, time, nonce, body)),
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new HelperUnreachable("The restart helper can't be reached.");
    }
    const text = await response.text();
    if (!response.ok) {
      const refusal = ErrorReply.safeParse(safeJson(text));
      if (refusal.success) throw new HelperRefused(refusal.data.error, refusal.data.message);
      throw new HelperUnreachable(`The restart helper answered ${response.status}.`);
    }
    const signature = Buffer.from(response.headers.get("x-helper-signature") ?? "", "hex");
    const expected = Buffer.from(hmac(key, replyInput(nonce, response.status, text)), "hex");
    if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) throw new HelperUnreachable("The restart helper's answer wasn't signed with this server's key.");
    const parsed = schema.safeParse(safeJson(text));
    if (!parsed.success) throw new HelperUnreachable("The restart helper's answer can't be read.");
    return parsed.data;
  }

  return {
    status: () => call("/v1/status", {}, StatusReply, STATUS_MS),
    update: (tag, expectDigests) => call("/v1/update", { tag, expect_digests: expectDigests }, UpdateReply, UPDATE_MS),
    restart: async () => void (await call("/v1/restart", {}, z.unknown(), RESTART_MS)),
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
