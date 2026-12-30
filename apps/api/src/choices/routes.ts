import type { ApiError } from "@warpcore/contracts";
import { ChoicesBackRequest, type ChoicesKept, ChoicesResponse, JoinChoicesRequest, ChoicesKept as KeptShape } from "@warpcore/contracts/sync";
import { Hono } from "hono";
import type { AccessVariables } from "../access";
import { type ChoiceStore, TooMuch } from "./store";

/** The person's server, where the desktop app has one: it holds every device's changes, not only this computer's. */
export type ChoicesThere = { ask: (path: string, body?: unknown, method?: string) => Promise<unknown>; sync: () => Promise<unknown>; computer: string; device: () => string | null } | null;

/** The viewer's own choices, the same on each of their devices. */
export function choiceRoutes(store: ChoiceStore, there: ChoicesThere) {
  const invalid = { error: { code: "invalid_request", message: "Those choices can't be read." } } satisfies ApiError;
  // The page in the desktop app can't tell what its computer is called.
  const named = <T extends { name: string }>(device: T): T => (there ? { ...device, name: there.computer } : device);
  return new Hono<{ Variables: AccessVariables }>()
    .get("/", async (c) => {
      const theirs = KeptShape.safeParse(await there?.ask("/sync/choices"));
      return c.json<ChoicesKept>(theirs.data ? { ...theirs.data, here: there?.device() ?? null } : await store.kept(c.get("identity").sub));
    })
    .put("/", async (c) => {
      const body = JoinChoicesRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json<ApiError>(invalid, 400);
      const { device, base, mine } = body.data;
      try {
        return c.json({ choices: await store.join(c.get("identity").sub, named(device), base, mine) });
      } catch (err) {
        if (err instanceof TooMuch) return c.json<ApiError>({ error: { code: "invalid_request", message: "That's more than can be kept." } }, 413);
        throw err;
      }
    })
    .post("/back", async (c) => {
      const body = ChoicesBackRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json<ApiError>(invalid, 400);
      const { sub } = c.get("identity");
      const device = named(body.data.device);
      // The server's list was shown, so the change is one of its own. What it goes back to comes here with the next sync.
      if (ChoicesResponse.safeParse(await there?.ask("/sync/choices/back", { ...body.data, device }, "POST")).success) {
        await there?.sync();
        return c.json({ choices: await store.choices(sub) });
      }
      const choices = await store.back(sub, body.data.to, device);
      return choices ? c.json({ choices }) : c.json<ApiError>({ error: { code: "not_found", message: "That one isn't kept anymore." } }, 404);
    });
}
