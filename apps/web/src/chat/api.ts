import { ChatContext, QueuedMessage, type QueueMessageRequest, type AddProviderRequest, AliasesResponse, type EditProviderRequest, type AnswerTaskRequest, type CreateTaskRequest, type EditTaskRequest, TaskResponse, TasksResponse, TaskView, type TaskRepo, type TaskRunState, Doc, DocChangesResponse, DocResponse, DownloadSourceView, LibraryItem, MadeResponse, PagesResponse, Message, ProvidersResponse, ScanResponse, Reply, SearchResult, Session, SourcesResponse, Spend, SpendCaps, type AliasInfo, type CreateSourceRequest, type UpdateSourceRequest, type DocKind, type Partition, type UpdateDocRequest, type UpdateSessionRequest, UpdateStatus, type UpdateMode, SuggestionsResponse, ContinueResponse, ProjectChatResponse, ProjectResponse, ProjectContextResponse, ContextMoveResponse, WorkspaceFoldersResponse, type UpdateProjectRequest, AutomationResponse, AutomationRunResponse, AutomationRunsResponse, AutomationsResponse, type CreateAutomationRequest, type UpdateAutomationRequest, type TaskAutonomy, type LineNote } from "@warpcore/contracts";
import type { AnswerQuestionRequest } from "@warpcore/contracts/question";
import { LatestFix, RepoFiles, RepoFileText } from "@warpcore/contracts/repo-files";
import { z } from "zod";
import { holdReload } from "../shell/can-reload";
import { reportDown, reportUp } from "./connection";

/** What a change to the queue answers: the queue as it now stands, and the reply the first one started if nothing was answering. */
const QueueAnswer = z.object({ queue: z.array(QueuedMessage), next: z.object({ reply: Reply, message: Message }).nullable() });

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The request never reached the server. Nothing was done there. */
export class Offline extends Error {
  constructor(cause: unknown) {
    super("You're offline.", { cause });
  }
}

const FALLBACK_ERROR = "That didn't go through. Check your connection and try again.";
const SIGNED_OUT_ERROR = "Your sign-in has expired. Your draft is saved.";

/**
 * With an expired sign-in, Cloudflare Access redirects to its own site, which a fetch can't follow, so
 * it looks just like a dropped connection. A request that doesn't follow redirects can tell them apart.
 */
async function signInExpired(): Promise<boolean> {
  try {
    const response = await fetch("/api/me", { redirect: "manual" });
    return response.type === "opaqueredirect" || response.status === 401;
  } catch {
    return false;
  }
}

/**
 * One look at the server, for a screen that waits on it: `up` (it answers), `signed-out` (Cloudflare
 * Access wants a sign-in first) or `down` (no answer, or an error while it restarts).
 */
export async function probeServer(): Promise<"up" | "signed-out" | "down"> {
  try {
    const response = await fetch("/api/me", { redirect: "manual", cache: "no-store" });
    if (response.type === "opaqueredirect" || response.status === 401) return "signed-out";
    return response.ok ? "up" : "down";
  } catch {
    return "down";
  }
}

/**
 * What every answer can tell the shell about the app as a whole (Warpcore U-04): the sign-in ran out
 * (any 401), or the server sent something this copy can't read (a schema failed), which with a newer
 * build on offer means this copy is too old. Said to whoever listens; nothing changes here.
 */
export type ApiTrouble = "signed-out" | "unreadable";
const troubleListeners = new Set<(trouble: ApiTrouble) => void>();
export function onApiTrouble(listener: (trouble: ApiTrouble) => void): () => void {
  troubleListeners.add(listener);
  return () => troubleListeners.delete(listener);
}
const tell = (trouble: ApiTrouble) => troubleListeners.forEach((listener) => listener(trouble));

/** Sends under way: a message, a task, an answer, a setting. A reload now could drop one half done. */
let sending = 0;
holdReload(() => (sending > 0 ? "something is being sent" : null));

/** Sent on `window` when an automation was made, changed, run or seen here, so the sidebar says it at once. */
export const AUTOMATIONS_CHANGED = "warpcore:automations-changed";

/** For calls that live beside the page that makes them, so they load with it (T2.7's notes). */
export const apiRequest = <T,>(schema: { parse: (value: unknown) => T }, path: string, body?: unknown, verb?: "PUT" | "PATCH" | "DELETE") => request(schema, path, body, verb);

export async function request<T>(schema: { parse: (value: unknown) => T }, path: string, body?: unknown, verb?: "PUT" | "PATCH" | "DELETE"): Promise<T> {
  // Reading changes nothing on the server, so only the rest counts.
  if (body === undefined && verb === undefined) return exchange(schema, path, body, verb);
  sending += 1;
  try {
    const answer = await exchange(schema, path, body, verb);
    if (path.startsWith("/automations")) window.dispatchEvent(new Event(AUTOMATIONS_CHANGED));
    return answer;
  } finally {
    sending -= 1;
  }
}

async function exchange<T>(schema: { parse: (value: unknown) => T }, path: string, body?: unknown, verb?: "PUT" | "PATCH" | "DELETE"): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: verb ?? (body === undefined ? "GET" : "POST"),
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (await signInExpired()) {
      tell("signed-out");
      throw new ApiFailure(401, SIGNED_OUT_ERROR);
    }
    reportDown();
    throw new Offline(err);
  }
  reportUp();
  if (!response.ok) {
    if (response.status === 401) tell("signed-out");
    const failure = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new ApiFailure(response.status, failure?.error?.message ?? FALLBACK_ERROR);
  }
  // Nothing to read, as when something's been deleted.
  const answer: unknown = response.status === 204 ? undefined : await response.json();
  try {
    return schema.parse(answer);
  } catch (err) {
    tell("unreadable");
    throw err;
  }
}

/** The newest messages a session opens with. */
export const OPEN_PAGE = 200;
/** How many older messages come at a time, reading back. */
export const EARLIER_PAGE = 100;

export const api = {
  aliases: (): Promise<AliasInfo[]> => request(AliasesResponse, "/aliases").then((r) => r.aliases),
  sessions: () => request(z.object({ sessions: z.array(Session) }), "/sessions").then((r) => r.sessions),
  archivedSessions: () => request(z.object({ sessions: z.array(Session) }), "/sessions?archived=true").then((r) => r.sessions),
  search: (text: string) => request(z.object({ results: z.array(SearchResult) }), `/sessions/search?q=${encodeURIComponent(text)}`).then((r) => r.results),
  session: (id: string) => request(z.object({ session: Session }), `/sessions/${id}`).then((r) => r.session),
  /** With no title, it's named from what it turns out to be about. */
  createSession: (title: string | undefined, partition: Partition, repo: TaskRepo | null = null) => request(z.object({ session: Session }), "/sessions", { title, partition, ...(repo && { repo }) }).then((r) => r.session),
  updateSession: (id: string, change: UpdateSessionRequest) => request(z.object({ session: Session }), `/sessions/${id}`, change, "PATCH").then((r) => r.session),
  deleteSession: (id: string) => request(z.undefined(), `/sessions/${id}`, undefined, "DELETE"),
  messages: (session: Session) =>
    request(z.object({ messages: z.array(Message) }), `/sessions/${session.id}/messages?after=${Math.max(0, session.lastSeq - OPEN_PAGE)}`).then((r) => r.messages),
  /** The newest messages, for when the session isn't read yet: everything before the highest number a seq can have. */
  newestMessages: (sessionId: string) => api.earlierMessages(sessionId, 2_147_483_647, OPEN_PAGE),
  earlierMessages: (sessionId: string, before: number, limit = EARLIER_PAGE): Promise<Message[]> =>
    request(z.object({ messages: z.array(Message) }), `/sessions/${sessionId}/messages?before=${before}&limit=${limit}`).then((r) => r.messages),
  /** One message by its seq (a page beside the chat whose reply isn't loaded), or null when there's none. */
  messageAt: (sessionId: string, seq: number) =>
    request(z.object({ messages: z.array(Message) }), `/sessions/${sessionId}/messages?after=${Math.max(0, seq - 1)}&limit=1`).then((r) => r.messages.find((m) => m.seq === seq) ?? null),
  send: (sessionId: string, content: string, alias: string, replyTo?: { id: string; excerpt: string }, about?: LineNote, comments?: string[]) =>
    request(z.object({ message: Message }), `/sessions/${sessionId}/messages`, { content, alias, ...(replyTo && { replyTo }), ...(about && { about }), ...(comments && { comments }) }).then((r) => r.message),
  /** pi-desktop's context meter. */
  chatContext: (sessionId: string) => request(z.object({ context: ChatContext }), `/sessions/${sessionId}/context`).then((r) => r.context),
  /** pi-desktop's suggested next steps for a reply: waits a few seconds for ones still being written. */
  nextSteps: (sessionId: string, messageId: string) => request(z.object({ suggestions: z.array(z.string()) }), `/sessions/${sessionId}/messages/${messageId}/next-steps`).then((r) => r.suggestions),
  /** Takes back the newest message of the person's and its reply, stopping one being written. */
  takeBackLastTurn: (sessionId: string) => request(z.object({ message: Message }), `/sessions/${sessionId}/turns/last`, undefined, "DELETE").then((r) => r.message),
  /** Null when an agent took it instead, in a copy of the chat's repo: its task shows how that goes. */
  answerQuestion: (sessionId: string, given: AnswerQuestionRequest) => request(z.object({ message: Message, reply: Reply.nullable(), work: z.string().optional() }), `/sessions/${sessionId}/answers`, given),
  startReply: (sessionId: string, alias: string, resume = false, budgetId?: string) =>
    request(z.object({ reply: Reply.nullable() }), `/sessions/${sessionId}/replies`, { alias, ...(resume && { resume }), ...(budgetId && { budgetId }) }).then((r) => r.reply),
  /** pi-desktop's follow-up queue. Each answer is the queue as it now stands. */
  queue: (sessionId: string) => request(z.object({ queue: z.array(QueuedMessage) }), `/sessions/${sessionId}/queue`).then((r) => r.queue),
  enqueue: (sessionId: string, body: QueueMessageRequest) => request(QueueAnswer, `/sessions/${sessionId}/queue`, body),
  dequeue: (sessionId: string, id: string) => request(z.object({ queue: z.array(QueuedMessage) }), `/sessions/${sessionId}/queue/${id}`, undefined, "DELETE").then((r) => r.queue),
  queueNow: (sessionId: string, id: string) => request(QueueAnswer, `/sessions/${sessionId}/queue/${id}/now`, {}),
  activeReply: (sessionId: string) => request(z.object({ reply: Reply.nullable() }), `/sessions/${sessionId}/replies/active`).then((r) => r.reply),
  answerAsk: (reply: Reply, toolCallId: string, allow: boolean) => request(z.object({ ok: z.literal(true) }), `/sessions/${reply.sessionId}/replies/${reply.id}/asks/${encodeURIComponent(toolCallId)}`, { allow }),
  cancelReply: (reply: Reply) => request(z.object({ reply: Reply }), `/sessions/${reply.sessionId}/replies/${reply.id}/cancel`, {}),
  /** TH.6: the person's automations and their runs. */
  automations: () => request(AutomationsResponse, "/automations").then((r) => r.automations),
  createAutomation: (body: CreateAutomationRequest) => request(AutomationResponse, "/automations", body).then((r) => r.automation),
  updateAutomation: (id: string, change: UpdateAutomationRequest) => request(AutomationResponse, `/automations/${id}`, change, "PATCH").then((r) => r.automation),
  deleteAutomation: (id: string) => request(z.undefined(), `/automations/${id}`, undefined, "DELETE"),
  runAutomation: (id: string) => request(AutomationRunResponse, `/automations/${id}/run`, {}),
  approveAutomation: (id: string) => request(AutomationRunResponse, `/automations/${id}/approve`, {}),
  automationRuns: (unseen = false) => request(AutomationRunsResponse, `/automations/runs${unseen ? "?unseen=true" : ""}`).then((r) => r.runs),
  seenAutomationRun: (id: string) => request(z.undefined(), `/automations/runs/${id}/seen`, {}),
  spend: () => request(z.object({ spend: Spend }), "/spend").then((r) => r.spend),
  spendCaps: () => request(z.object({ caps: SpendCaps }), "/spend/caps").then((r) => r.caps),
  setSpendCaps: (caps: SpendCaps) => request(z.object({ caps: SpendCaps }), "/spend/caps", caps, "PUT").then((r) => r.caps),
  providers: () => request(ProvidersResponse, "/providers"),
  /** The key goes in the body only, so it's never in an address, a history or a log. */
  connectProvider: (id: string, apiKey: string, accountId?: string) =>
    request(ProvidersResponse, `/providers/${encodeURIComponent(id)}`, { apiKey, ...(accountId ? { accountId } : {}) }, "PUT"),
  editProvider: (id: string, change: EditProviderRequest) => request(ProvidersResponse, `/providers/${encodeURIComponent(id)}`, change, "PATCH"),
  /** Off the list, and out of the gateway. */
  removeProvider: (id: string) => request(ProvidersResponse, `/providers/${encodeURIComponent(id)}`, undefined, "DELETE"),
  disconnectProvider: (id: string) => request(ProvidersResponse, `/providers/${encodeURIComponent(id)}/key`, undefined, "DELETE"),
  restoreProviders: (id?: string) => request(ProvidersResponse, "/providers/restore", id ? { id } : {}),
  /** Look for computers on the home network: Ollama and LM Studio, with their models. */
  scanForComputers: () => request(ScanResponse, "/providers/scan", {}),
  addProvider: (endpoint: AddProviderRequest) => request(ProvidersResponse, "/providers", endpoint),
  /** A job group's providers, first tried first. */
  reorderJobGroup: (alias: string, providers: string[]) => request(ProvidersResponse, `/job-groups/${encodeURIComponent(alias)}/order`, { providers }, "PUT"),
  /** Where to send the browser to sign in. It comes back to the app with `?settings=providers&signin=…`. */
  startOpenRouterSignIn: () => request(z.object({ url: z.string().url() }), "/providers/openrouter/sign-in", {}).then((r) => r.url),
  /** D12: the server's own updates. Owners only; a 404 to anyone else. */
  updates: () => request(z.object({ status: UpdateStatus }), "/updates").then((r) => r.status),
  checkUpdates: () => request(z.object({ status: UpdateStatus }), "/updates/check", {}).then((r) => r.status),
  /** D12 step 4: through the restart helper. Both answer at once; the API restarts, and the page waits for it. */
  updateServer: () => request(z.object({ status: UpdateStatus }), "/updates/update", {}).then((r) => r.status),
  reloadServer: () => request(z.object({ status: UpdateStatus }), "/updates/reload", {}).then((r) => r.status),
  setUpdateAutoCheck: (on: boolean) => request(z.object({ status: UpdateStatus }), "/updates/auto", { on }, "PUT").then((r) => r.status),
  /** With Warpcore's service app: back to the version it kept, and when it installs a downloaded update. */
  rollBackServer: () => request(z.object({ status: UpdateStatus }), "/updates/rollback", {}).then((r) => r.status),
  setUpdateMode: (mode: UpdateMode) => request(z.object({ status: UpdateStatus }), "/updates/mode", mode, "PUT").then((r) => r.status),
  sources: () => request(SourcesResponse, "/sources"),
  /** A key goes in the body only, and never comes back. */
  createSource: (source: CreateSourceRequest) => request(z.object({ source: DownloadSourceView }), "/sources", source).then((r) => r.source),
  updateSource: (id: string, change: UpdateSourceRequest) => request(z.object({ source: DownloadSourceView }), `/sources/${encodeURIComponent(id)}`, change, "PATCH").then((r) => r.source),
  removeSource: (id: string) => request(z.undefined(), `/sources/${encodeURIComponent(id)}`, undefined, "DELETE"),
  library: (opts: { q?: string; kind?: DocKind; before?: string }) => {
    const query = new URLSearchParams();
    if (opts.q) query.set("q", opts.q);
    if (opts.kind) query.set("kind", opts.kind);
    if (opts.before) query.set("before", opts.before);
    const search = query.toString();
    return request(z.object({ items: z.array(LibraryItem) }), `/docs${search ? `?${search}` : ""}`).then((r) => r.items);
  },
  /** G6: the pages chats made, newest first; `before` reads the next lot. */
  pages: (before?: string) => request(PagesResponse, `/pages${before ? `?before=${encodeURIComponent(before)}` : ""}`),
  /** What a project's chats made, newest first. */
  made: (projectId: string) => request(MadeResponse, `/projects/${projectId}/made`).then((r) => r.items),
  /** One doc by its id, with its chat's title (Warpcore 13): what `/docs/<id>` opens on. */
  doc: (id: string) => request(DocResponse, `/docs/${id}`).then((r) => r.doc),
  /** What a doc said after each sitting, newest first: its Changes tab (SCR-doc). */
  docChanges: (id: string) => request(DocChangesResponse, `/docs/${id}/changes`).then((r) => r.changes),
  docs: (sessionId: string) => request(z.object({ docs: z.array(Doc) }), `/sessions/${sessionId}/docs`).then((r) => r.docs),
  /** In a chat, or on its own with null. */
  createDoc: (sessionId: string | null, title: string, kind: DocKind) => request(z.object({ doc: Doc }), "/docs", { sessionId, title, kind }).then((r) => r.doc),
  /** Its title, its kind, or the chat it belongs to. */
  updateDoc: (id: string, change: UpdateDocRequest) => request(z.object({ doc: Doc }), `/docs/${id}`, change, "PATCH").then((r) => r.doc),
  /** Takes away a new doc nobody wrote in; the server keeps one with words. */
  discardDoc: (id: string) => request(z.undefined(), `/docs/${id}?if=empty`, undefined, "DELETE"),
  deleteDoc: (id: string) => request(z.undefined(), `/docs/${id}`, undefined, "DELETE"),
  tasks: (opts: { sessionId?: string; state?: TaskRunState } = {}) => {
    const query = new URLSearchParams();
    if (opts.sessionId) query.set("sessionId", opts.sessionId);
    if (opts.state) query.set("state", opts.state);
    const search = query.toString();
    return request(TasksResponse, `/tasks${search ? `?${search}` : ""}`);
  },
  task: (id: string) => request(TaskResponse, `/tasks/${id}`),
  taskDiff: (id: string) => api.taskDiffs(id).then((r) => r.diff),
  /** Its changes, and what they were before the person last asked for more. */
  taskDiffs: (id: string) => request(z.object({ diff: z.string(), earlier: z.string().nullable().default(null) }), `/tasks/${id}/diff`),
  /** What changed since the changes before these. Null when that can't be known. */
  latestFix: (id: string) => request(LatestFix, `/tasks/${id}/latest-fix`).then((r) => r.diff),
  /** One of its files as it was when the work started. Null for one that can't be shown. */
  taskFile: (id: string, path: string) => request(RepoFileText, `/tasks/${id}/files/text?path=${encodeURIComponent(path)}`).then((r) => r.text),
  /** A line of work's changes, changed by hand before they're sent. */
  editTaskLine: (id: string, edit: EditTaskRequest) => request(z.object({ task: TaskView }), `/tasks/${id}/edit`, edit).then((r) => r.task),
  /** Every file in the chat's repo. */
  chatFiles: (sessionId: string) => request(RepoFiles, `/sessions/${sessionId}/files`),
  chatFile: (sessionId: string, path: string) => request(RepoFileText, `/sessions/${sessionId}/files/text?path=${encodeURIComponent(path)}`).then((r) => r.text),
  createTask: (sessionId: string, task: Omit<CreateTaskRequest, "alias" | "spendCapUsd"> & Partial<Pick<CreateTaskRequest, "alias" | "spendCapUsd">>) =>
    request(z.object({ task: TaskView }), `/sessions/${sessionId}/tasks`, task).then((r) => r.task),
  updateTaskPlan: (id: string, plan: string[]) => request(z.object({ task: TaskView }), `/tasks/${id}`, { plan }, "PATCH").then((r) => r.task),
  /** A planned task's steps and Done when, before Start. */
  updateTask: (id: string, change: { plan?: string[]; doneWhen?: string | null }) => request(z.object({ task: TaskView }), `/tasks/${id}`, change, "PATCH").then((r) => r.task),
  /** Start, asking before risky steps (`ask`) or not (`auto`). */
  startTask: (id: string, autonomy: TaskAutonomy) => request(z.object({ task: TaskView }), `/tasks/${id}/start`, { autonomy }).then((r) => r.task),
  taskAction: (id: string, action: "start" | "stop" | "approve" | "reject" | "done") => request(z.object({ task: TaskView }), `/tasks/${id}/${action}`, {}).then((r) => r.task),
  /** Gone for good, once it has ended. */
  deleteTask: (id: string) => request(z.undefined(), `/tasks/${id}`, undefined, "DELETE"),
  /** pi-desktop's rewrite-my-prompt: the draft made clearer, once, with no history or tools. Null: nothing came back. */
  rewrite: (sessionId: string, alias: string, draft: string) => request(z.object({ draft: z.string().nullable() }), `/sessions/${sessionId}/rewrite`, { alias, draft }).then((r) => r.draft),
  /** ↓N: commits the task's base branch has gained since it started, or null when that can't be known. */
  taskBehind: (id: string) => request(z.object({ behind: z.number().int().nonnegative().nullable() }), `/tasks/${id}/behind`).then((r) => r.behind),
  /** Accept, without the files the person left out at review. */
  approveTask: (id: string, leaveOut: string[], as?: "pull_request") => request(z.object({ task: TaskView }), `/tasks/${id}/approve`, { leaveOut, ...(as && { as }) }).then((r) => r.task),
  /** T1.6: projects this conversation looks like, if any. */
  suggestions: (sessionId: string) => request(SuggestionsResponse, `/sessions/${sessionId}/suggestions`).then((r) => r.suggestions),
  /** TH.3: rename a project, archive it, or set its icon and colour (null goes back to the defaults). */
  updateProject: (id: string, change: UpdateProjectRequest) => request(ProjectResponse, `/projects/${id}`, change, "PATCH").then((r) => r.project),
  /** Import canvas, decision 20: a new chat holding only an imported chat's resume brief. */
  restartFromBrief: (id: string) => request(z.object({ session: Session }), `/sessions/${id}/restart-from-brief`, {}).then((r) => r.session),
  /** Import canvas, decision 4: where a project's context lives, what's in it, and a folder that looks like its own. */
  projectContext: (id: string) => request(ProjectContextResponse, `/projects/${id}/context`),
  /** The project folders in the server's copy of the workspace. */
  workspaceFolders: () => request(WorkspaceFoldersResponse, `/projects/context/folders`),
  /** Copies the Warpcore default folder into a workspace project folder, then points the project there. */
  moveContext: (id: string, path: string) => request(ContextMoveResponse, `/projects/${id}/context/move`, { path }),
  deleteProject: (id: string) => request(z.undefined(), `/projects/${id}`, undefined, "DELETE"),
  keepHere: (sessionId: string, projectId: string) => request(z.unknown(), `/sessions/${sessionId}/suggestions/${projectId}/keep`, {}).then(() => undefined),
  continueIn: (sessionId: string, projectId: string) => request(ContinueResponse, `/sessions/${sessionId}/continue`, { projectId }),
  projectChat: (projectId: string) => request(ProjectChatResponse, `/projects/${projectId}/chat`, {}),
  undoContinue: (sessionId: string) => request(z.unknown(), `/sessions/${sessionId}/continue/undo`, {}).then(() => undefined),
  /** T1.4: its owner opened it, so it's no longer unread. */
  taskSeen: (id: string) => request(z.unknown(), `/tasks/${id}/seen`, {}).then(() => undefined),
  answerTask: (id: string, answer: AnswerTaskRequest) => request(z.object({ task: TaskView }), `/tasks/${id}/answer`, answer).then((r) => r.task),
  eventsUrl: (reply: Reply) => `/api/sessions/${reply.sessionId}/replies/${reply.id}/events`,
};

/** A failed action, in the server's words when it sent any (Warpcore 4.0). */
export const wordsFor = (err: unknown) =>
  err instanceof ApiFailure ? err.message : err instanceof Offline ? "You're offline. Try again when you're back." : "That didn't go through. Check your connection and try again.";
