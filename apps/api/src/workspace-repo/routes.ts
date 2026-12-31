import { type Context, Hono } from "hono";
import type { ApiError, Identity } from "@warpcore/contracts";
import { ConnectWorkspaceRepoRequest, SaveChangesRequest, type WorkspaceRepo } from "@warpcore/contracts/workspace-repo";
import type { AccessVariables } from "../access";
import { JobFailed } from "./job";

/** The first copy can take minutes. The page asks again rather than hold one request open. */
const PATIENCE_MS = 8_000;

export type WorkspaceRepoPort = {
  view: () => WorkspaceRepo | Promise<WorkspaceRepo | null>;
  connect: (repo: string) => Promise<WorkspaceRepo | null>;
  sync: () => Promise<WorkspaceRepo | null>;
  disconnect: () => Promise<WorkspaceRepo | null>;
  saveChanges: (token: string) => Promise<WorkspaceRepo | null>;
  stopSaving: () => Promise<WorkspaceRepo | null>;
};

/** /api/workspace-repo on a server, and /api/this-computer/workspace-repo in the desktop app. Owners only: it's their workspace. */
export function workspaceRepoRoutes(port: WorkspaceRepoPort | null, isOwner: (identity: Identity) => boolean, patience = PATIENCE_MS) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const notFound = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "Not found." } }, 404);
  const answer = async (c: Context, work: (port: WorkspaceRepoPort) => Promise<WorkspaceRepo | null>) => {
    if (!port) return notFound(c);
    let timer: NodeJS.Timeout | undefined;
    const soon = new Promise<"later">((done) => (timer = setTimeout(done, patience, "later")));
    const going = work(port);
    // Still going after the answer: what comes of it is in the next look.
    going.catch(() => undefined);
    const first = await Promise.race([going, soon]).finally(() => clearTimeout(timer));
    const now = first === "later" ? await port.view() : first;
    return now ? c.json<WorkspaceRepo>(now) : notFound(c);
  };
  app.use("*", async (c, next) => (isOwner(c.get("identity")) ? next() : notFound(c)));
  app.get("/", (c) => answer(c, async (it) => it.view()));
  app.post("/", async (c) => {
    const body = ConnectWorkspaceRepoRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "Type the repo as owner/name." } }, 400);
    return answer(c, (it) => it.connect(body.data.repo));
  });
  app.post("/sync", (c) => answer(c, (it) => it.sync()));
  app.delete("/", (c) => answer(c, (it) => it.disconnect()));
  app.post("/saves", async (c) => {
    const body = SaveChangesRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "That doesn't look like a key from GitHub." } }, 400);
    return answer(c, (it) => it.saveChanges(body.data.token)).catch((error: unknown) => {
      if (!(error instanceof JobFailed)) throw error;
      const away = error.trouble === "away";
      return c.json<ApiError>({ error: { code: away ? "provider_unreachable" : "invalid_request", message: away ? "GitHub isn't answering. Try again in a minute." : "GitHub doesn't take this key for that repo. Check that you picked the repo when you made it." } }, away ? 503 : 400);
    });
  });
  app.delete("/saves", (c) => answer(c, (it) => it.stopSaving()));
  return app;
}
