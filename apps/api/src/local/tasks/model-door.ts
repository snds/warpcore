import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import type { TaskKeys } from "../../engines/task-keys";
import type { Used } from "../../usage/counts";

/** Who answers for a job, with the person's own key. `price` is in dollars a token, when it's known. */
export type KeyRoute = { provider: string; baseUrl: string; key: string; model: string; wire: string; price: { input: number; output: number } | null };

const MOST = 64 * 1024 * 1024;
const Asked = z.object({ stream: z.boolean().optional() }).passthrough();
const Ended = z.object({
  response: z.object({ usage: z.object({ input_tokens: z.number(), output_tokens: z.number(), cost: z.number().nonnegative().nullish() }) }),
});

/**
 * The person's key stays in Warpcore: work in a repo asks its models through this door, on this computer only, with a
 * pass made for that one run. The door puts in the real key and the model, counts what each answer used, and stops
 * answering at the task's cap. So neither the agent nor a command it runs ever holds something worth taking.
 */
export function createModelDoor({ route, onUsed, fetchFn = fetch }: { route: (alias: string) => KeyRoute | null; onUsed: (used: Used) => void; fetchFn?: typeof fetch }) {
  const passes = new Map<string, { alias: string; capUsd: number; spentUsd: number; asked: boolean }>();
  let server: Promise<Server> | null = null;

  const refuse = (res: ServerResponse, status: number, message: string) => {
    if (!res.headersSent) res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message } }));
  };

  const read = async (req: IncomingMessage) => {
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of req as AsyncIterable<Buffer>) {
      if ((size += part.length) > MOST) throw new Error("too long");
      parts.push(part);
    }
    return Asked.parse(JSON.parse(Buffer.concat(parts).toString("utf8")));
  };

  const answer = async (req: IncomingMessage, res: ServerResponse) => {
    const pass = passes.get(/^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "");
    if (!pass) return refuse(res, 401, "No such pass.");
    if (req.method !== "POST" || req.url !== "/v1/responses") return refuse(res, 404, "Not here.");
    const to = route(pass.alias);
    if (!to) return refuse(res, 403, "This provider isn't connected any more.");
    // The words the gateway uses, which the engines know as the task's cap.
    if (pass.spentUsd >= pass.capUsd) return refuse(res, 402, "Budget has been exceeded.");
    const body = await read(req);
    pass.asked = true;
    const gone = new AbortController();
    res.once("close", () => gone.abort());
    const response = await fetchFn(`${to.baseUrl}/responses`, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", authorization: `Bearer ${to.key}` },
      body: JSON.stringify({ ...body, model: to.wire, stream: true }),
      signal: gone.signal,
    });
    res.writeHead(response.status, { "content-type": response.headers.get("content-type") ?? "application/json" });
    if (!response.body) return void res.end();

    const count = (line: string) => {
      if (!line.startsWith("data:") || !line.includes('"usage"')) return;
      let json: unknown;
      try {
        json = JSON.parse(line.slice(5));
      } catch {
        return;
      }
      if (!/^response\.(completed|incomplete)$/.test(String((json as { type?: unknown } | null)?.type))) return;
      const ended = Ended.safeParse(json);
      if (!ended.success) return;
      const { input_tokens: inputTokens, output_tokens: outputTokens, cost } = ended.data.response.usage;
      const costUsd = cost ?? (to.price && inputTokens * to.price.input + outputTokens * to.price.output);
      // A cost nobody can tell can't be held to a cap, so that answer is the last.
      pass.spentUsd += costUsd ?? Infinity;
      onUsed({ provider: to.provider, model: to.model, inputTokens, outputTokens, costUsd });
    };
    let rest = "";
    const words = new TextDecoder();
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      const lines = (rest + words.decode(part, { stream: true })).split("\n");
      rest = lines.pop()!;
      lines.forEach(count);
      if (!res.write(part)) await new Promise<void>((resolve) => res.once("drain", resolve).once("close", resolve));
    }
    count(rest);
    res.end();
  };

  const open = () =>
    (server ??= new Promise<Server>((resolve, reject) => {
      const it = createServer((req, res) => {
        res.on("error", () => undefined);
        answer(req, res).catch(() => (res.headersSent ? res.destroy() : refuse(res, 502, "The provider didn't answer.")));
      });
      it.once("error", reject).listen(0, "127.0.0.1", () => resolve(it));
      it.unref();
    }).catch((err: unknown) => {
      server = null;
      throw err;
    }));

  const keys: TaskKeys = {
    async issue({ alias, capUsd }) {
      const pass = randomBytes(32).toString("base64url");
      passes.set(pass, { alias, capUsd, spentUsd: 0, asked: false });
      return pass;
    },
    /** Null when it asked nothing here: the plan paid, or nobody did. */
    async revoke(_, pass) {
      const it = passes.get(pass);
      passes.delete(pass);
      return it?.asked && Number.isFinite(it.spentUsd) ? it.spentUsd : null;
    },
  };

  return {
    keys,
    spendOf: async (pass: string) => {
      const it = passes.get(pass);
      return it?.asked && Number.isFinite(it.spentUsd) ? it.spentUsd : null;
    },
    /** Its address, opened the first time it's needed. */
    url: async () => `http://127.0.0.1:${((await open()).address() as AddressInfo).port}`,
    stop: () => void server?.then((it) => (it.closeAllConnections(), it.close()), () => undefined),
  };
}
export type ModelDoor = ReturnType<typeof createModelDoor>;
