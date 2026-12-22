import { Hono, type Context } from "hono";
import {
  type ApiError,
  BrainContextRequest,
  BrainError,
  type BrainLinksResponse,
  type BrainNoteResponse,
  type BrainNotesResponse,
  BrainScope,
  type BrainSuggestResponse,
  isStale,
  ProposeRequest,
  type ProposeResponse,
  RenameRequest,
  StaleRequest,
  type StaleResponse,
} from "@warpcore/contracts";
import type { AccessVariables } from "../access";
import type { Brains } from "./service";

type C = Context<{ Variables: AccessVariables }>;

const REFUSED: Record<BrainError["code"], { status: 400 | 404 | 409 | 503; code: ApiError["error"]["code"]; message: string }> = {
  not_found: { status: 404, code: "not_found", message: "No such note." },
  bad_path: { status: 400, code: "invalid_request", message: "A note's name ends in .md, with plain folder names." },
  not_waiting: { status: 409, code: "conflict", message: "That change isn't waiting any more." },
  changed: { status: 409, code: "conflict", message: "The note changed since. Look at it again first." },
  taken: { status: 409, code: "conflict", message: "Another note has that name." },
  read_only: { status: 409, code: "conflict", message: "Your notes system doesn't take changes from Warpcore." },
  unavailable: { status: 503, code: "provider_unreachable", message: "Your notes system didn't answer. Try again shortly." },
};

const projectOf = (scope: BrainScope) => (scope === "me" ? null : scope);

/**
 * The notes routes (T2.3): one person's notes and their projects' notes, through their own brain. A project
 * that isn't theirs is "not found", the same as one that doesn't exist.
 */
export function brainRoutes(brains: Brains) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const brain = (c: C) => brains.for(c.get("identity"));
  const invalid = (c: C, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);
  const refused = (c: C, err: unknown) => {
    if (!(err instanceof BrainError)) throw err;
    const { status, code, message } = REFUSED[err.code];
    return c.json<ApiError>({ error: { code, message } }, status);
  };
  const scopeFrom = (c: C) => BrainScope.safeParse(c.req.query("project") ?? "");
  const body = async <T,>(c: C, schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } }) => schema.safeParse(await c.req.json().catch(() => null));

  app.get("/notes", async (c) => {
    const scope = scopeFrom(c);
    if (!scope.success) return invalid(c, "Say whose notes: me, or a project.");
    try {
      const projectId = projectOf(scope.data);
      const [notes, proposals, renames] = await Promise.all([brain(c).notes(projectId), brain(c).proposals(projectId), brain(c).renames()]);
      return c.json<BrainNotesResponse>({ notes, proposals, renames, asOf: new Date().toISOString() });
    } catch (err) {
      return refused(c, err);
    }
  });

  app.get("/items/:id", async (c) => {
    const note = await brain(c).resolve(c.req.param("id"));
    return note ? c.json<BrainNoteResponse>({ note }) : refused(c, new BrainError("not_found"));
  });

  app.get("/items/:id/links", async (c) => {
    try {
      const id = c.req.param("id");
      const [links, backlinks] = await Promise.all([brain(c).links(id), brain(c).backlinks(id)]);
      return c.json<BrainLinksResponse>({ links, backlinks });
    } catch (err) {
      return refused(c, err);
    }
  });

  app.post("/items/:id/rename", async (c) => {
    const request = await body(c, RenameRequest);
    if (!request.success) return invalid(c, "Say the note's new name.");
    try {
      return c.json<ProposeResponse>({ proposal: await brain(c).rename(c.req.param("id"), request.data.path), note: null }, 201);
    } catch (err) {
      return refused(c, err);
    }
  });

  app.get("/suggest", async (c) => {
    const scope = scopeFrom(c);
    if (!scope.success) return invalid(c, "Say whose notes: me, or a project.");
    try {
      return c.json<BrainSuggestResponse>({ suggestions: await brain(c).suggest(projectOf(scope.data), (c.req.query("prefix") ?? "").slice(0, 200)) });
    } catch (err) {
      return refused(c, err);
    }
  });

  app.post("/proposals", async (c) => {
    const request = await body(c, ProposeRequest);
    if (!request.success) return invalid(c, "A change needs a note's name and its text.");
    try {
      const proposal = await brain(c).propose({ projectId: projectOf(request.data.project), path: request.data.path, after: request.data.text });
      if (!request.data.apply) return c.json<ProposeResponse>({ proposal, note: null }, 201);
      const note = await brain(c).apply(proposal.id);
      return c.json<ProposeResponse>({ proposal: { ...proposal, itemId: note.itemId, state: "applied" }, note }, 201);
    } catch (err) {
      return refused(c, err);
    }
  });

  app.post("/proposals/:id/apply", async (c) => {
    try {
      return c.json<BrainNoteResponse>({ note: await brain(c).apply(c.req.param("id")) });
    } catch (err) {
      return refused(c, err);
    }
  });

  app.post("/proposals/:id/undo", async (c) => {
    try {
      return c.json<BrainNoteResponse>({ note: await brain(c).undo(c.req.param("id")) });
    } catch (err) {
      return refused(c, err);
    }
  });

  app.post("/context", async (c) => {
    const request = await body(c, BrainContextRequest);
    if (!request.success) return invalid(c, "Ask a question, and say whose notes.");
    try {
      return c.json(await brain(c).context({ question: request.data.question, projectId: projectOf(request.data.project) }));
    } catch (err) {
      return refused(c, err);
    }
  });

  app.post("/stale", async (c) => {
    const request = await body(c, StaleRequest);
    if (!request.success) return invalid(c, "Send the citations to check.");
    const stale = await Promise.all(request.data.citations.map((citation) => isStale(brain(c), citation)));
    return c.json<StaleResponse>({ stale });
  });

  return app;
}
