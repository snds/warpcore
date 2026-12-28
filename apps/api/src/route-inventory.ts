/**
 * Every API route and who may call it (T0.5, threat TS1; T0.8, threat TS2).
 *
 * - `open`: reachable without Cloudflare Access. Each one names the test that proves its own check.
 * - `viewer`: any signed-in viewer. The route only ever reads or changes that viewer's own rows
 *   (every user table filters on `owner_sub`).
 * - `owner`: the server's owners only (`WARPCORE_OWNERS`). These change server-wide things or act
 *   with the server's own keys. A signed-in viewer who isn't an owner gets `nonOwner` back.
 *
 * `route-inventory.test.ts` fails when a route is added, removed or renamed without this table
 * changing too, and `scope-matrix.test.ts` checks the owner rows. Middleware (`ALL …/*`) is left out.
 */
export type RouteRule =
  | { who: "open"; test: string }
  | { who: "viewer" }
  | { who: "owner"; nonOwner: 302 | 403 | 404 };

const viewer = { who: "viewer" } as const;
const owner = { who: "owner", nonOwner: 403 } as const;
/** The updates routes hide from non-owners: they answer as if the route weren't there. */
const hidden = { who: "owner", nonOwner: 404 } as const;

export const ROUTES: Record<string, RouteRule> = {
  "GET /api/health": { who: "open", test: "access.test.ts › keeps health open" },
  "GET /api/me": viewer,
  "PUT /api/me/profile": viewer,
  // Hands the viewer's own sign-in to the desktop app on their computer, sealed for it, once they press Connect.
  "GET /api/connect": viewer,
  "POST /api/connect": viewer,

  "GET /api/connectors": viewer,
  "POST /api/connectors/linear": owner,
  "DELETE /api/connectors/linear": owner,
  "POST /api/connectors/linear/sign-in": owner,
  "GET /api/connectors/linear/sign-in": viewer,
  "POST /api/connectors/linear/team": owner,
  // Other apps: an owner's own, by the sign-in. Adding one makes this server call an address they typed.
  "GET /api/connectors/apps": owner,
  "GET /api/connectors/apps/signed-in": owner,
  "POST /api/connectors/apps/look": owner,
  "POST /api/connectors/apps": owner,
  "POST /api/connectors/apps/:id/sign-in": owner,
  "PATCH /api/connectors/apps/:id": owner,
  "DELETE /api/connectors/apps/:id": owner,
  "GET /api/pages": viewer,
  "GET /api/workspace/glance": hidden,

  // The viewer's own chats, whole, for their desktop app to keep the same ones.
  "GET /api/sync/chats": viewer,
  "GET /api/sync/chats/:id/marks": viewer,
  "GET /api/sync/chats/:id/messages": viewer,
  "PUT /api/sync/chats/:id": viewer,

  // Notifications: a viewer's own devices, by the sign-in, never by an id in the request.
  "GET /api/push": viewer,
  "PUT /api/push/device": viewer,
  "DELETE /api/push/device": viewer,
  "GET /api/notifications": viewer,
  "POST /api/notifications/opened": viewer,
  "POST /api/notifications/read": viewer,
  "POST /api/notifications/:id/snooze": viewer,

  // The desktop app's own server only. They start programs on the computer it runs on.
  "GET /api/this-computer": owner,
  "POST /api/this-computer/look": owner,
  "POST /api/this-computer/claude-code/sign-in": owner,
  "POST /api/this-computer/claude-code/install": owner,
  "POST /api/this-computer/chatgpt/sign-in": owner,
  "POST /api/this-computer/copilot/sign-in": owner,
  "POST /api/this-computer/grok/sign-in": owner,
  "POST /api/this-computer/helper": owner,
  "GET /api/this-computer/tools": owner,
  "POST /api/this-computer/tools/look": owner,
  "POST /api/this-computer/tools/github/sign-in": owner,
  "PUT /api/this-computer/tools/github": owner,
  "GET /api/this-computer/tools/repos": owner,
  "GET /api/this-computer/tools/branches": owner,
  "POST /api/this-computer/tools/repos": owner,
  "GET /api/this-computer/server": owner,
  "POST /api/this-computer/server/sign-in": owner,
  "POST /api/this-computer/server/cancel": owner,
  "DELETE /api/this-computer/server": owner,
  "GET /api/this-computer/projects": owner,
  "POST /api/this-computer/projects": owner,
  "GET /api/this-computer/open-at-login": owner,
  "PUT /api/this-computer/open-at-login": owner,
  "GET /api/this-computer/past-work": owner,
  "PUT /api/this-computer/past-work": owner,
  "POST /api/this-computer/past-work/preview": owner,
  "POST /api/this-computer/past-work/retry": owner,
  "POST /api/this-computer/openrouter/sign-in": owner,

  "GET /api/automations": viewer,
  "POST /api/automations": viewer,
  "GET /api/automations/runs": viewer,
  "POST /api/automations/runs/:id/seen": viewer,
  "GET /api/automations/:id": viewer,
  "PATCH /api/automations/:id": viewer,
  "DELETE /api/automations/:id": viewer,
  "POST /api/automations/:id/run": viewer,
  "POST /api/automations/:id/approve": viewer,

  "GET /api/docs": viewer,
  "POST /api/docs": viewer,
  "GET /api/docs/:id": viewer,
  "GET /api/docs/:id/changes": viewer,
  "GET /api/sessions/:sessionId/docs": viewer,
  "POST /api/sessions/:sessionId/docs": viewer,
  "PATCH /api/docs/:id": viewer,
  "DELETE /api/docs/:id": viewer,

  "POST /api/sessions/:id/tasks": viewer,
  "GET /api/tasks": viewer,
  "GET /api/tasks/:id": viewer,
  "GET /api/tasks/:id/diff": viewer,
  "GET /api/tasks/:id/behind": viewer,
  // Read with the server's GitHub sign-in, so anyone but an owner gets "not found".
  // Asks GitHub with the server's sign-in, so it's empty for anyone but the owner.
  "GET /api/pulls": viewer,
  "GET /api/tasks/:id/files/text": viewer,
  "GET /api/tasks/:id/latest-fix": viewer,
  "GET /api/sessions/:id/files": viewer,
  "GET /api/sessions/:id/files/text": viewer,
  "PATCH /api/tasks/:id": viewer,
  "DELETE /api/tasks/:id": viewer,
  "POST /api/tasks/:id/seen": viewer,
  "POST /api/tasks/:id/start": viewer,
  "POST /api/tasks/:id/stop": viewer,
  // Accept pushes or opens a pull request with the server's GitHub token.
  "POST /api/tasks/:id/approve": owner,
  "POST /api/tasks/:id/reject": viewer,
  "POST /api/tasks/:id/done": viewer,
  "POST /api/tasks/:id/answer": viewer,

  "GET /api/sessions/:id/suggestions": viewer,
  "POST /api/sessions/:id/suggestions/:projectId/keep": viewer,
  "POST /api/sessions/:id/continue": viewer,
  "POST /api/sessions/:id/continue/undo": viewer,
  "GET /api/sessions": viewer,
  "GET /api/sessions/search": viewer,
  "POST /api/sessions": viewer,
  "GET /api/sessions/:id": viewer,
  "PATCH /api/sessions/:id": viewer,
  "DELETE /api/sessions/:id": viewer,
  "GET /api/sessions/:id/messages": viewer,
  "POST /api/sessions/:id/messages": viewer,
  "DELETE /api/sessions/:id/turns/last": viewer,
  "GET /api/sessions/:id/context": viewer,
  "GET /api/sessions/:id/messages/:messageId/next-steps": viewer,
  "GET /api/sessions/:id/queue": viewer,
  "POST /api/sessions/:id/queue": viewer,
  "POST /api/sessions/:id/restart-from-brief": viewer,
  "POST /api/sessions/:id/rewrite": viewer,
  "DELETE /api/sessions/:id/queue/:itemId": viewer,
  "POST /api/sessions/:id/queue/:itemId/now": viewer,
  "POST /api/sessions/:id/replies": viewer,
  "GET /api/sessions/:id/replies/active": viewer,
  "POST /api/sessions/:id/replies/:replyId/cancel": viewer,
  "POST /api/sessions/:id/replies/:replyId/asks/:toolCallId": viewer,
  "GET /api/sessions/:id/replies/:replyId/events": viewer,

  "GET /api/imports": viewer,
  "POST /api/imports/agents": viewer,
  "POST /api/imports/claude": viewer,
  "POST /api/imports/claude/uploads": viewer,
  "GET /api/imports/claude/uploads/:upload": viewer,
  "PUT /api/imports/claude/uploads/:upload": viewer,
  "POST /api/imports/claude/uploads/:upload/done": viewer,
  "GET /api/imports/:id": viewer,
  "GET /api/imports/:id/preview": viewer,
  "GET /api/imports/:id/chats": viewer,
  "POST /api/imports/:id/run": viewer,
  "POST /api/imports/:id/stop": viewer,
  "POST /api/imports/:id/retry": viewer,
  "POST /api/imports/:id/suggest": viewer,
  "POST /api/imports/:id/remove": viewer,
  "POST /api/imports/:id/undo-remove": viewer,

  "GET /api/projects": viewer,
  "POST /api/projects": viewer,
  "GET /api/projects/context/folders": viewer,
  "GET /api/projects/:id/context": viewer,
  "POST /api/projects/:id/context/move": viewer,
  "GET /api/projects/:id": viewer,
  "PATCH /api/projects/:id": viewer,
  "POST /api/projects/:id/chat": viewer,
  "DELETE /api/projects/:id": viewer,

  // T2.3: the viewer's own notes, in their own folder.
  "GET /api/recent": viewer,
  "GET /api/brain/notes": viewer,
  "GET /api/brain/items/:id": viewer,
  "GET /api/brain/items/:id/links": viewer,
  "GET /api/brain/suggest": viewer,
  "POST /api/brain/proposals": viewer,
  "POST /api/brain/proposals/:id/apply": viewer,
  "POST /api/brain/proposals/:id/undo": viewer,
  "POST /api/brain/items/:id/rename": viewer,
  "POST /api/brain/context": viewer,
  "POST /api/brain/stale": viewer,

  "GET /api/sources": viewer,
  "POST /api/sources": viewer,
  "PATCH /api/sources/:id": viewer,
  "DELETE /api/sources/:id": viewer,

  "GET /api/skill-sources": hidden,
  "POST /api/skill-sources/add": hidden,
  "POST /api/skill-sources/remove": hidden,
  "POST /api/skill-sources/proposals/:id/apply": hidden,
  "POST /api/skill-sources/proposals/:id/undo": hidden,

  "GET /api/updates": hidden,
  "POST /api/updates/check": hidden,
  "POST /api/updates/update": hidden,
  "POST /api/updates/reload": hidden,
  "PUT /api/updates/auto": hidden,
  // Warpcore's service app: Roll back, and when updates install.
  "POST /api/updates/rollback": hidden,
  "PUT /api/updates/mode": hidden,

  "GET /api/monitor/digest": viewer,
  "GET /api/monitor/sessions/:id/findings": viewer,
  "GET /api/monitor/sessions/:id/review": viewer,
  "GET /api/monitor/issues": viewer,
  "GET /api/monitor/issues/:id": viewer,
  "POST /api/monitor/issues/:id/notes": viewer,
  "POST /api/monitor/issues/:id/close": viewer,
  "GET /api/monitor/issues/:id/triage": viewer,
  "POST /api/monitor/issues/:id/triage/opened": viewer,
  "GET /api/monitor/attention": viewer,
  "GET /api/monitor/work/issues": viewer,
  "GET /api/monitor/work/issues/:id": viewer,
  "POST /api/monitor/work/issues/:id/close": viewer,
  "GET /api/monitor/work/issues/:id/triage": viewer,
  "GET /api/monitor/work/issues/:id/linear": viewer,
  "GET /api/monitor/weekly": viewer,
  "GET /api/monitor/patterns": viewer,
  "GET /api/monitor/issues/:id/linear": viewer,
  "POST /api/monitor/holds/:taskId/release": viewer,

  "GET /api/aliases": viewer,
  "GET /api/providers": viewer,
  "POST /api/providers": owner,
  "POST /api/providers/restore": owner,
  "POST /api/providers/scan": owner,
  "PUT /api/job-groups/:alias/order": owner,
  "PUT /api/providers/:id": owner,
  "PATCH /api/providers/:id": owner,
  "DELETE /api/providers/:id": owner,
  "DELETE /api/providers/:id/key": owner,
  "POST /api/providers/openrouter/sign-in": owner,
  // A non-owner is sent back to Settings with "failed", never to OpenRouter.
  "GET /api/providers/openrouter/callback": { who: "owner", nonOwner: 302 },

  "GET /api/usage": viewer,
  "GET /api/budgets": viewer,
  "GET /api/budgets/next": viewer,
  "PUT /api/budgets": viewer,
  "GET /api/sessions/:id/budget": viewer,
  "GET /api/spend": viewer,
  "GET /api/spend/caps": viewer,
  "PUT /api/spend/caps": owner,
};
