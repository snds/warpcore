import { type Context, Hono } from "hono";
import { z } from "zod";
import type { ApiError, Identity } from "@warpcore/contracts";
import { AddIntegrationRequest, ApproveRequest, HoldPartsRequest, LockedPartRequest, type IntegrationChanged, IntegrationSettings, type IntegrationsResponse, LookRequest, UpdateIntegrationRequest } from "@warpcore/contracts/integrations";
import type { AccessVariables } from "../access";
import { checkDaily, type IntegrationsPort } from "./integrations";

/** /api/integrations. They live in the server owner's workspace, so only owners reach them. */
const ProposalId = z.string().regex(/^[A-Za-z0-9._-]{1,120}$/);
const IntegrationId = z.string().regex(/^[a-z0-9-]{1,64}$/);
const PartId = z.string().regex(/^[A-Za-z0-9._-]{1,120}$/);
const PartPath = z.string().min(1).max(500);
const Search = z.string().trim().min(1).max(200);
const notFound = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "Not found." } }, 404);
const invalid = (c: Context, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

export function integrationRoutes(port: IntegrationsPort | null, isOwner: (identity: Identity) => boolean) {
  const app = new Hono<{ Variables: AccessVariables }>();
  if (port) checkDaily(port);
  app.use("*", async (c, next) => (isOwner(c.get("identity")) ? next() : notFound(c)));

  /** The engine's own words say what to do, except for an answer this server can't read. */
  const answer = async <T extends object>(c: Context, work: (port: IntegrationsPort) => Promise<T>) => {
    if (!port) return notFound(c);
    try {
      return c.json<T>(await work(port));
    } catch (error) {
      const message = error instanceof z.ZodError || !(error instanceof Error) ? "Synapse's answer couldn't be read. Update Synapse and Warpcore." : error.message;
      return c.json<ApiError>({ error: { code: "conflict", message } }, 409);
    }
  };
  const byId = (c: Context, work: (port: IntegrationsPort, id: string) => Promise<IntegrationChanged>) => {
    const id = IntegrationId.safeParse(c.req.param("id"));
    return id.success ? answer(c, (p) => work(p, id.data)) : notFound(c);
  };

  app.get("/", (c) => (port ? answer(c, (p) => p.list()) : c.json<IntegrationsResponse>({ available: false, integrations: [] })));
  app.post("/check", (c) => answer(c, (p) => p.check()));
  app.get("/gallery", (c) => {
    const text = Search.safeParse(c.req.query("q"));
    return answer(c, (p) => p.gallery(text.success ? { text: text.data } : {}));
  });
  app.post("/gallery/refresh", (c) => answer(c, (p) => p.gallery({ refresh: true })));

  app.get("/approvals", (c) => answer(c, (p) => p.approvals()));
  app.post("/approvals/scan", (c) =>
    answer(c, (p) => {
      void p.scan();
      return p.approvals();
    }),
  );
  app.post("/approvals", async (c) => {
    const body = ApproveRequest.safeParse(await readBody(c));
    return body.success ? answer(c, (p) => p.approve(body.data)) : invalid(c, "Pick a version to approve.");
  });

  app.post("/look", async (c) => {
    const body = LookRequest.safeParse(await readBody(c));
    return body.success ? answer(c, (p) => p.look(body.data.location, body.data.commit)) : invalid(c, "Paste a link to a repository, starting with https.");
  });
  app.post("/", async (c) => {
    const body = AddIntegrationRequest.safeParse(await readBody(c));
    return body.success ? answer(c, (p) => p.add(body.data)) : invalid(c, "Paste a link to a repository, starting with https.");
  });
  app.get("/:id/parts/:part", (c) => {
    const [id, part, file] = [IntegrationId.safeParse(c.req.param("id")), PartId.safeParse(c.req.param("part")), PartPath.optional().safeParse(c.req.query("file"))];
    return id.success && part.success && file.success ? answer(c, (p) => p.part(id.data, part.data, file.data)) : notFound(c);
  });
  app.patch("/:id", async (c) => {
    const body = IntegrationSettings.safeParse(await readBody(c));
    return body.success ? byId(c, (p, id) => p.set(id, body.data)) : invalid(c, "That setting isn't one an integration has.");
  });
  app.post("/:id/update", async (c) => {
    const body = UpdateIntegrationRequest.safeParse(await readBody(c));
    return body.success ? byId(c, (p, id) => p.update(id, body.data)) : invalid(c, "Choose what to do with each part.");
  });
  app.post("/:id/hold", async (c) => {
    const body = HoldPartsRequest.safeParse(await readBody(c));
    return body.success ? byId(c, (p, id) => p.hold(id, body.data.parts)) : invalid(c, "Choose what to do with each part.");
  });
  app.post("/:id/unlock", async (c) => {
    const body = LockedPartRequest.safeParse(await readBody(c));
    return body.success ? byId(c, (p, id) => p.unlock(id, body.data.part)) : invalid(c, "Choose a part to unlock.");
  });
  app.post("/:id/clean", async (c) => {
    const [id, body] = [IntegrationId.safeParse(c.req.param("id")), LockedPartRequest.safeParse(await readBody(c))];
    return id.success && body.success ? answer(c, (p) => p.clean(id.data, body.data.part)) : invalid(c, "Choose a part to get again.");
  });
  app.delete("/:id", (c) => byId(c, (p, id) => p.remove(id)));
  app.post("/undo/:proposal", (c) => {
    const id = ProposalId.safeParse(c.req.param("proposal"));
    return id.success ? answer(c, (p) => p.undo(id.data)) : notFound(c);
  });
  return app;
}
