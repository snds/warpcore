import { z } from "zod";

/** A capped gateway key for one task, through apps/provider-admin, which holds the master key. Never stored or logged here. */
export type TaskKeys = {
  issue(input: { taskId: string; alias: string; capUsd: number; ttlSeconds: number }): Promise<string>;
  /** Returns what the task spent, or null if that couldn't be found out. A key that can't be revoked still expires. */
  revoke(taskId: string, key: string): Promise<number | null>;
};

const TIMEOUT_MS = 30_000;

export function createTaskKeys(config: { url: string; token: string }, fetchFn: typeof fetch = fetch): TaskKeys {
  const post = (path: string, body: unknown) =>
    fetchFn(`${config.url}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

  return {
    async issue(input) {
      const response = await post("/task-keys", input);
      if (!response.ok) throw new Error(`couldn't get a key for the task (${response.status})`);
      return z.object({ key: z.string().min(1) }).parse(await response.json()).key;
    },
    async revoke(taskId, key) {
      try {
        const response = await post(`/task-keys/${taskId}/revoke`, { key });
        if (!response.ok) return null;
        return z.object({ spentUsd: z.number() }).parse(await response.json()).spentUsd;
      } catch {
        return null;
      }
    },
  };
}
