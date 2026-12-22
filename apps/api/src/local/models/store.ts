import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type { Sealer } from "../../sources/seal";

const Custom = z.object({ label: z.string(), baseUrl: z.string(), trains: z.boolean(), models: z.record(z.string(), z.string()) });
const State = z.object({
  /** A provider's key, sealed with the key this computer's key store holds. */
  keys: z.record(z.string(), z.object({ sealed: z.string(), accountId: z.string().optional() })).default({}),
  /** Found on this computer, and turned off by the person: never added back on its own. */
  off: z.array(z.string()).default([]),
  hidden: z.array(z.string()).default([]),
  changes: z.record(z.string(), z.object({ label: z.string().optional(), plan: z.enum(["free", "paid"]).optional(), models: z.record(z.string(), z.string().nullable()).optional() })).default({}),
  custom: z.record(z.string(), Custom).default({}),
  order: z.record(z.string(), z.array(z.string())).default({}),
});
export type ModelState = z.infer<typeof State>;

/** Which models this computer uses, in one small file beside the database. */
export function createModelStore(file: string, sealer: Sealer | null) {
  let state: ModelState | null = null;
  let writing: Promise<void> = Promise.resolve();

  const read = async (): Promise<ModelState> => {
    if (state) return state;
    const text = await readFile(file, "utf8").catch(() => "{}");
    let json: unknown = {};
    try {
      json = JSON.parse(text);
    } catch {
      // A file cut off mid-write reads as a fresh start: what's on this computer is found again by itself.
    }
    const parsed = State.safeParse(json);
    return (state ??= parsed.success ? parsed.data : State.parse({}));
  };

  return {
    canKeepKeys: sealer !== null,
    read,
    /** One change at a time, and whole or not at all: written beside, then swapped in. */
    change(edit: (state: ModelState) => void): Promise<void> {
      const next = writing.then(async () => {
        const draft = structuredClone(await read());
        edit(draft);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(`${file}.new`, JSON.stringify(draft, null, 2), { mode: 0o600 });
        await rename(`${file}.new`, file);
        state = draft;
      });
      writing = next.catch(() => undefined);
      return next;
    },
    seal: (id: string, key: string) => Buffer.from(sealer!.seal(key, `model:${id}`)).toString("base64"),
    /** Null when it can't be opened: the key store was reset, or the file came from another computer. */
    open(id: string, sealed: string): string | null {
      try {
        return sealer?.open(Buffer.from(sealed, "base64"), `model:${id}`) ?? null;
      } catch {
        return null;
      }
    },
  };
}
export type ModelStore = ReturnType<typeof createModelStore>;
