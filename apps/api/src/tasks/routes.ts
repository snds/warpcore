import { Hono, type Context } from "hono";
import { z } from "zod";
import { AnswerTaskRequest, ChangeCombined, type Combined, isTaskEnded, type ApiError, ApproveTaskRequest, StartTaskRequest, CreateTaskRequest, EditTaskRequest, type Identity, type TaskRepo, type TaskResponse, type TasksResponse, TasksQuery, UpdateTaskRequest } from "@warpcore/contracts";
import type { LatestFix, RepoFiles, RepoFileText } from "@warpcore/contracts/repo-files";
import type { AccessVariables } from "../access";
import { changeCombined, readCombined } from "./combine";
import { latestFix } from "./latest-fix";
import type { PullReview, WorkPulls } from "@warpcore/contracts/pulls";
import type { PullReviews } from "./pull-review";
import type { PullReader } from "./pulls";
import type { RepoReader } from "./repo-reader";
import { TaskConflict, type TaskRunner } from "./runner";
import type { WorkspaceContext } from "../workspace/context";
import { toTaskView, type TaskStore } from "./store";

const Id = z.string().uuid();
/** Work that last changed longer ago than this isn't followed any more. */
const PULLS_FOR_MS = 30 * 24 * 60 * 60_000;
const notFound = (c: Context) => c.json<ApiError>({ error: { code: "not_found", message: "That work isn't here." } }, 404);
const invalid = (c: Context, message: string) => c.json<ApiError>({ error: { code: "invalid_request", message } }, 400);
const conflict = (c: Context, message: string) => c.json<ApiError>({ error: { code: "conflict", message } }, 409);
const readBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

const STORED = { planned: "planned", queued: "queued", thinking: "running", working: "running", paused: "paused", needs_you: "needs_you", done: "done", stopped: "stopped", failed: "failed" } as const;

/**
 * `/sessions/:id/tasks` to start one from its conversation, and `/tasks` for everything else.
 * `taskCap` is the per-task cap from Settings: a task's default, and its most. `workspace` picks each task's
 * context from Synapse when it's made, and again when its instructions change, so it's shown before Start.
 */
export function taskRoutes(
  store: TaskStore,
  runner: TaskRunner,
  taskCap?: () => Promise<number | null>,
  workspace: WorkspaceContext | null = null,
  /** T0.8 (TS2): Accept pushes with the server's GitHub token, so only an owner may. */
  canAccept: (identity: Identity) => boolean = () => false,
  /** Reads a repo's files, with the same sign-in Accept pushes with, so for the same people. */
  files: { reader: RepoReader; repoOf: (ownerSub: string, sessionId: string) => Promise<TaskRepo | null> } | null = null,
  pulls: PullReader | null = null,
  pullReviews: PullReviews | null = null,
) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const view = (found: NonNullable<Awaited<ReturnType<TaskStore["get"]>>>) => toTaskView(found.task, found, runner.now(), runner.apply);

  /** Runs one of the runner's moves, and answers with the task as it now stands. */
  const act = async (c: Context<{ Variables: AccessVariables }>, move: (id: string) => Promise<void>) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const sub = c.get("identity").sub;
    if (!(await store.get(sub, id.data))) return notFound(c);
    try {
      await move(id.data);
    } catch (error) {
      if (error instanceof TaskConflict) return conflict(c, error.message);
      throw error;
    }
    const found = await store.get(sub, id.data);
    return found ? c.json({ task: view(found) }) : notFound(c);
  };

  app.post("/sessions/:id/tasks", async (c) => {
    const sessionId = Id.safeParse(c.req.param("id"));
    if (!sessionId.success) return c.json<ApiError>({ error: { code: "not_found", message: "No such session." } }, 404);
    const raw = await readBody(c);
    const body = CreateTaskRequest.safeParse(raw);
    if (!body.success) return invalid(c, "Check what to do, and an https repo with a branch.");
    const cap = taskCap ? await taskCap() : null;
    if (cap !== null) {
      const asked = (raw as { spendCapUsd?: unknown }).spendCapUsd === undefined ? cap : body.data.spendCapUsd;
      body.data.spendCapUsd = Math.min(asked, cap);
    }
    const sub = c.get("identity").sub;
    const context = workspace ? await workspace.pick(body.data.instructions, { sub, sessionId: sessionId.data }) : null;
    const row = await store.create(sub, sessionId.data, body.data, context);
    if (!row) return c.json<ApiError>({ error: { code: "not_found", message: "No such session." } }, 404);
    const found = await store.get(sub, row.id);
    return c.json({ task: view(found!) }, 201);
  });

  app.get("/tasks", async (c) => {
    const query = TasksQuery.safeParse(c.req.query());
    if (!query.success) return invalid(c, "Unknown filter.");
    const rows = await store.list(c.get("identity").sub, { ...(query.data.sessionId ? { sessionId: query.data.sessionId } : {}), ...(query.data.state ? { states: [STORED[query.data.state]] } : {}) });
    const tasks = rows.map(view).filter((task) => !query.data.state || task.state === query.data.state);
    return c.json<TasksResponse>({ tasks, available: runner.available, ...(runner.unavailable ? { unavailable: runner.unavailable } : {}) });
  });

  app.get("/tasks/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const found = await store.get(c.get("identity").sub, id.data);
    if (!found) return notFound(c);
    return c.json<TaskResponse>({ task: view(found), trace: await store.trace(id.data) });
  });

  app.get("/tasks/:id/diff", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const diff = await store.diff(c.get("identity").sub, id.data);
    return diff === null ? notFound(c) : c.json(diff);
  });

  const Path = z.string().min(1).max(4096).refine((it) => !it.startsWith("/") && !it.includes("\u0000") && !it.split("/").includes(".."));
  const mayRead = (c: Context<{ Variables: AccessVariables }>) => files !== null && canAccept(c.get("identity"));

  app.get("/pulls", async (c) => {
    const { sub } = c.get("identity");
    return c.json<WorkPulls>({ pulls: pulls && canAccept(c.get("identity")) ? await pulls(await store.results(sub, new Date(Date.now() - PULLS_FOR_MS))) : [] });
  });
  /** The pull request this work opened. Read and closed with the server's sign-in, so for the people who may Accept. */
  const pullOf = async (c: Context<{ Variables: AccessVariables }>) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success || !pullReviews || !canAccept(c.get("identity"))) return null;
    return (await store.get(c.get("identity").sub, id.data))?.task.resultUrl ?? null;
  };
  app.get("/tasks/:id/pull", async (c) => {
    const url = await pullOf(c);
    const found = url && (await pullReviews!.read(url));
    return found ? c.json<PullReview>(found) : notFound(c);
  });
  app.post("/tasks/:id/pull/close", async (c) => {
    const url = await pullOf(c);
    if (!url) return notFound(c);
    return (await pullReviews!.close(url)) ? c.body(null, 204) : conflict(c, "GitHub didn't close it. Try again, or close it on GitHub.");
  });

  app.get("/tasks/:id/files/text", async (c) => {
    const [id, path] = [Id.safeParse(c.req.param("id")), Path.safeParse(c.req.query("path"))];
    if (!path.success) return invalid(c, "Say which file.");
    const from = id.success && mayRead(c) ? await store.startedFrom(c.get("identity").sub, id.data) : null;
    return from ? c.json<RepoFileText>({ text: await files!.reader.text(from.remote, from.branch, path.data, from.commit) }) : notFound(c);
  });
  app.post("/tasks/:id/edit", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const body = EditTaskRequest.safeParse(await readBody(c));
    if (!body.success || !Path.safeParse(body.data.path).success) return invalid(c, "Say which line, and what it should be.");
    const from = id.success && mayRead(c) ? await store.startedFrom(c.get("identity").sub, id.data) : null;
    if (!from) return notFound(c);
    return act(c, (task) => runner.edit(task, body.data, (path) => files!.reader.text(from.remote, from.branch, path, from.commit)));
  });
  /** The skills this work makes one of, and how to read their files as they were. */
  const combineAt = async (c: Context<{ Variables: AccessVariables }>) => {
    const id = Id.safeParse(c.req.param("id"));
    const sub = c.get("identity").sub;
    const found = id.success && mayRead(c) ? await store.get(sub, id.data) : null;
    const skills = found && view(found).combines;
    const from = skills ? await store.startedFrom(sub, found.task.id) : null;
    return skills && from ? { id: found.task.id, sub, skills, read: (path: string) => files!.reader.text(from.remote, from.branch, path, from.commit) } : null;
  };
  app.get("/tasks/:id/combined", async (c) => {
    const at = await combineAt(c);
    const changes = at && (await store.diff(at.sub, at.id));
    const combined = at && changes ? await readCombined(at.skills, changes.diff, at.read) : null;
    return combined ? c.json<Combined>(combined) : notFound(c);
  });
  app.post("/tasks/:id/combined", async (c) => {
    const body = ChangeCombined.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "Say which line, and whether to put it back.");
    const at = await combineAt(c);
    return at ? act(c, (id) => runner.rewrite(id, (diff) => changeCombined(at.skills, diff, at.read, body.data))) : notFound(c);
  });
  /** Puts approved changes back. A pull request that's still open is closed instead. */
  app.post("/tasks/:id/undo", async (c) => {
    if (!canAccept(c.get("identity"))) return c.json<ApiError>({ error: { code: "forbidden", message: "Only an owner can undo changes." } }, 403);
    const url = await pullOf(c);
    const pull = url && /\/pull\/\d+/.test(url) ? await pullReviews!.read(url) : null;
    if (url && /\/pull\/\d+/.test(url) && !pull) return conflict(c, "GitHub didn't answer. Try again.");
    if (pull?.state === "open" && !(await pullReviews!.close(url!))) return conflict(c, "GitHub didn't close the pull request. Try again.");
    return act(c, (id) => runner.undo(id, pull !== null && pull.state !== "merged"));
  });
  app.get("/tasks/:id/latest-fix", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const sub = c.get("identity").sub;
    const changes = id.success ? await store.diff(sub, id.data) : null;
    if (!id.success || !changes) return notFound(c);
    const from = changes.earlier && mayRead(c) ? await store.startedFrom(sub, id.data) : null;
    return c.json<LatestFix>({ diff: from && changes.earlier ? await latestFix(changes.earlier, changes.diff, (path) => files!.reader.text(from.remote, from.branch, path, from.commit)) : null });
  });
  app.get("/sessions/:id/files", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const repo = id.success && mayRead(c) ? await files!.repoOf(c.get("identity").sub, id.data) : null;
    const listed = repo && (await files!.reader.list(repo.remote, repo.baseRef));
    return repo && listed ? c.json<RepoFiles>({ repo, ...listed }) : notFound(c);
  });
  app.get("/sessions/:id/files/text", async (c) => {
    const [id, path] = [Id.safeParse(c.req.param("id")), Path.safeParse(c.req.query("path"))];
    if (!path.success) return invalid(c, "Say which file.");
    const repo = id.success && mayRead(c) ? await files!.repoOf(c.get("identity").sub, id.data) : null;
    return repo ? c.json<RepoFileText>({ text: await files!.reader.text(repo.remote, repo.baseRef, path.data) }) : notFound(c);
  });

  app.patch("/tasks/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const body = UpdateTaskRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "A plan has 1 to 30 steps, each up to 500 characters.");
    const sub = c.get("identity").sub;
    const found = await store.get(sub, id.data);
    if (!found) return notFound(c);
    const repick = workspace && body.data.instructions && found.task.state === "planned" && body.data.instructions !== found.task.instructions;
    const change = repick ? { ...body.data, context: await workspace.pick(body.data.instructions!, found.task.sessionId ? { sub, sessionId: found.task.sessionId } : undefined) } : body.data;
    if (!(await store.updatePlan(sub, id.data, change))) return conflict(c, "It has already started, so its plan is set.");
    return c.json({ task: view((await store.get(sub, id.data))!) });
  });

  /**
   * Delete a task that has ended (visual QA, 2026-11-29: a reminder that became a task couldn't be removed). One that
   * still runs or waits is a conflict: stop it first. Someone else's is "not found".
   */
  app.delete("/tasks/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    const sub = c.get("identity").sub;
    const found = await store.get(sub, id.data);
    if (!found) return notFound(c);
    if (!isTaskEnded(view(found).state)) return conflict(c, "It's still going. Stop it first.");
    if (!(await store.remove(sub, id.data))) return notFound(c);
    return c.body(null, 204);
  });

  /** T1.4: its owner opened it, so it's no longer unread. Someone else's is "not found". */
  app.post("/tasks/:id/seen", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return notFound(c);
    if (!(await store.markSeen(c.get("identity").sub, id.data))) return notFound(c);
    return c.body(null, 204);
  });
  /** ↓N: commits its base branch has gained since it started. Null when that can't be known. */
  app.get("/tasks/:id/behind", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success || !(await store.get(c.get("identity").sub, id.data))) return notFound(c);
    return c.json({ behind: await runner.behind(id.data) });
  });
  app.post("/tasks/:id/start", async (c) => {
    const body = StartTaskRequest.safeParse((await readBody(c)) ?? {});
    if (!body.success) return invalid(c, "Start asks before risky steps (ask) or doesn't (auto).");
    return act(c, (id) => runner.start(id, body.data.autonomy));
  });
  app.post("/tasks/:id/stop", (c) => act(c, runner.stop));
  app.post("/tasks/:id/approve", async (c) => {
    if (!canAccept(c.get("identity"))) return c.json<ApiError>({ error: { code: "forbidden", message: "Only an owner can accept changes." } }, 403);
    // No body is Accept with every file, as before.
    const body = ApproveTaskRequest.safeParse((await readBody(c)) ?? {});
    if (!body.success) return invalid(c, "Leave out up to 500 files, by their paths.");
    return act(c, (id) => runner.approve(id, body.data.leaveOut, body.data.as));
  });
  app.post("/tasks/:id/reject", (c) => act(c, runner.reject));
  /** D13 (T1.7): a result with no changes is what they wanted. Their own task; it pushes nothing. */
  app.post("/tasks/:id/done", (c) => act(c, runner.markDone));
  app.post("/tasks/:id/answer", async (c) => {
    const body = AnswerTaskRequest.safeParse(await readBody(c));
    if (!body.success) return invalid(c, "An answer is once, always, deny, or a reply with text.");
    return act(c, (id) => runner.answer(id, body.data));
  });

  return app;
}
