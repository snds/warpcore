# T1 phase start: projects as the root

Item [T1.1](../../IMPLEMENTATION_PLAN.md#t1--projects-as-the-root-and-conversations), written
2026-11-21 before any T1 code. It lists what T1 assumes and which files it touches, for the change
from the chat-root rule to [D17](../../DECISIONS.md#d17): a project is the root, and it is a
folder in the user's Projects folder.

## What changes for people

- A **project** holds tasks. Deleting a conversation never deletes a task.
- A **conversation** can sit outside any project. Today's "project tag" on a chat becomes "the
  project it's in".
- Nothing a person has today is lost or moved. Each tag they used becomes a project of the same
  name.

## Assumptions (Claude's calls; say if any is wrong)

| # | Assumption | Why | Undo cost |
|---|---|---|---|
| A1 | A project's folder is stored as a **name**, not a path: `folder` is a slug, unique per person. Each computer resolves it to `<home>/Projects/<folder>` (`/Users/<name>/Projects/…` on a Mac, `C:\Users\<name>\Projects\…` on Windows). | The server can't know each computer's home. D17 fixes the parent folder, so the name is enough. | Low: a later `path` override column. |
| A2 | Existing tags become projects: one per distinct `(owner, project_tag)`, named as the tag, with the tag slugged as its folder. | Keeps every chat where the person put it. | None: no data moves. |
| A3 | A task whose chat has no tag goes to a project called **Unsorted**, one per person, created when first needed. | `tasks.project_id` is required, and some tasks started in untagged chats. | Low: tasks can move project later. |
| A4 | `sessions.project_tag` stays for now and stays in step with `project_id`: setting a chat's project by name finds or creates the project. It's dropped once the web app reads projects (T1.3). | Monitor, sources, allowances and the web app all read the tag today. Changing them all in the migration's PR is risk with no gain. | None. |
| A5 | `sessions.kind` starts with `conversation` and `project_chat`. Workers and side threads are added when T4 and T5 need them. | C.2 names four kinds; only two exist before T4. An enum value can be added later; one can't easily be removed. | None. |
| A6 | `tasks.session_id` becomes optional, and deleting a conversation sets it to null instead of deleting the task (D17). The task keeps a "started from" link while the chat exists. | D17: deleting a conversation never deletes a project's tasks. | Low. |
| A7 | Docs keep their chat for T1.2. `docs.project_id` and the docs cascade change come in T1.3, which already amends the docs items (w2-07 to w2-09). | Docs have no owner column of their own; their access check goes through the chat. That change belongs with the doc routes. | None. |
| A8 | `tasks.engine` defaults to `claude-code` ([D7](../../DECISIONS.md#d7): Claude Code first). | Every task so far ran on Claude Code. | None. |
| A9 | `projects.home_id` is nullable until Synapse's stable home ids (Synapse L8.4). Nothing reads it in T1. | The plan allows a one-time read before L8.4; T1 doesn't need even that. | None. |
| A10 | `project_links` is created now, empty, with the four link kinds (uses, feeds, shares repo, related). T7 fills it. | One migration for the project model. | None. |

## Files

| Item | Files |
|---|---|
| T1.2 | `apps/api/src/db/schema.ts`, `apps/api/drizzle/0017_projects.sql` and its snapshot, `apps/api/src/projects/store.ts` (new), `apps/api/src/sessions/store.ts`, `apps/api/src/tasks/store.ts`, `packages/contracts/src/index.ts` and `projects.ts` (new), tests beside each |
| T1.3 | `apps/api/src/projects/routes.ts` (new), `apps/api/src/route-inventory.ts`, `apps/api/src/docs/*`, `apps/web/src/chat/*` (the tag dialog becomes a project picker), auto-naming in `apps/api/src/sessions/replies.ts` |
| T1.4–T1.5 | `packages/contracts/src/states.ts` (new), `apps/api/src/tasks/store.ts`, `apps/web/src/board/*` (new), `apps/web/src/shell/*` (the place) |
| T1.6 | `apps/api/src/projects/correlate.ts` (new), `apps/api/src/prompt/quote.ts` (`QUOTED_SOURCES.handoff`), `apps/web/src/chat/*` |
| T1.7 | `apps/api/src/sessions/replies.ts`, `apps/api/src/engines/*` |
| T1.8 | `apps/api/src/gateway.ts`, `apps/api/src/tasks/runner.ts`, `apps/web/src/chat/*` |

## Threats this phase touches

[TS1](../../THREATS.md) (new project routes go in the route inventory), [TS2](../../THREATS.md)
(projects are per person, filtered on `owner_sub`, like every table), and [TS19](../../THREATS.md)
(T1.6's handoff packet is quoted as `QUOTED_SOURCES.handoff`).
