import { CreateTaskRequest } from "@warpcore/contracts";
import { z } from "zod";
import type { ChatTool } from "../sessions/replies";
import type { WorkspaceContext } from "../workspace/context";
import { TaskConflict, type TaskRunner } from "./runner";
import type { TaskStore } from "./store";

const Args = z.object({
  instructions: z.string().trim().min(1).max(100_000),
  repo: z.string().trim().max(2048).optional().nullable(),
  branch: z.string().trim().max(255).optional().nullable(),
});

const DESCRIPTION = [
  "Start a Warpcore task: an agent works on it by itself in a sandbox, and it shows on the person's Board, in this chat, and in Linear.",
  "Use it when the person asks for work an agent can do on a computer: code, research, writing, files. Don't use it for a question you can answer yourself.",
  // A task is agent work, not a to-do. "Remind me to check the chili" once became a $2 coding task (2026-11-25).
  "Never use it for a reminder, a to-do, or anything the person does in the world themselves (\"remind me to…\", \"check the chili in the morning\"): use set_reminder for those when it's offered.",
  "It starts at once. Afterwards, say in a sentence that it started and what it will do.",
  "A repo is optional: give one only when the person named it or this chat's tasks already use it. Without one, the task starts in an empty folder.",
].join(" ");

/**
 * Chat's "start a task" (Sean, 2026-11-26: a clear request creates and starts the task, no confirm step). It goes
 * through the same checks as New task: the contract, the per-task cap from Settings, and Synapse's context. Personal
 * conversations only, since a task's model may be a hosted one and a work conversation must stay local (dec-08).
 */
export function startTaskTool(parts: { store: TaskStore; runner: TaskRunner; taskCap?: () => Promise<number | null>; workspace?: WorkspaceContext | null; appUrl?: string }): ChatTool {
  return {
    name: "start_task",
    does: { action: "Start work" },
    description: DESCRIPTION,
    parameters: {
      type: "object",
      properties: {
        instructions: { type: "string", description: "What to do, complete enough for someone with only this to act on. Use the person's own words." },
        repo: { type: "string", description: "Optional. The https address of the git repo to work in." },
        branch: { type: "string", description: "Optional. The branch to start from. Defaults to main." },
      },
      required: ["instructions"],
    },
    // A project's own chat opens a thread instead (../sessions/threads.ts).
    allowed: (session) => session.partition === "personal" && session.kind !== "project_chat",

    async run(args, call) {
      const parsed = Args.safeParse(parseJson(args));
      if (!parsed.success) return JSON.stringify({ started: false, reason: "This needs instructions." });
      const { instructions, repo, branch } = parsed.data;
      const request = CreateTaskRequest.safeParse({ instructions, repo: repo ? { remote: repo, ...(branch ? { baseRef: branch } : {}) } : null });
      if (!request.success) return JSON.stringify({ started: false, reason: "That repo can't be used: it must be an https address outside this server, with no login in it." });
      const cap = parts.taskCap ? await parts.taskCap().catch(() => null) : null;
      if (cap !== null) request.data.spendCapUsd = Math.min(request.data.spendCapUsd, cap);
      try {
        const context = parts.workspace ? await parts.workspace.pick(request.data.instructions, { sub: call.ownerSub, sessionId: call.sessionId }).catch(() => null) : null;
        const row = await parts.store.create(call.ownerSub, call.sessionId, request.data, context);
        if (!row) return JSON.stringify({ started: false, reason: "This conversation is gone." });
        try {
          await parts.runner.start(row.id);
        } catch (error) {
          // Made but not started (Warpcore is updating, say): it waits on the Board for a Start.
          const reason = error instanceof TaskConflict ? error.message : "It couldn't start.";
          return JSON.stringify({ started: false, made: true, taskId: row.id, title: row.title, reason });
        }
        const link = parts.appUrl ? `${parts.appUrl.replace(/\/+$/, "")}/tasks/${row.id}` : `/tasks/${row.id}`;
        return JSON.stringify({ started: true, taskId: row.id, title: row.title, repo: row.repoRemote, plan: row.plan, link });
      } catch (error) {
        console.error(`chat start_task failed: ${error instanceof Error ? error.name : "unknown"}`);
        return JSON.stringify({ started: false, reason: "Something went wrong on the server." });
      }
    },
  };
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return null;
  }
};
