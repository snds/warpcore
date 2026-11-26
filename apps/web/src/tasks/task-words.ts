import type { TaskView } from "@warpcore/contracts";
import { meta } from "../shell/format";
import { ORB_COPY } from "./task-status";

// Pure words for a task's head, shared by the detail and the pane beside a chat (which loads the detail lazily).

/** Where a task works: `snds/lockdown`. */
export const repoPath = (remote: string) => remote.replace(/^https:\/\/[^/]+\//, "").replace(/\.git$/, "");

/** The state's word for the head and the run row. A stop that hasn't ended the run yet says so. */
export const stateWord = (task: Pick<TaskView, "state" | "stopping">) => (task.stopping ? "Stopping" : ORB_COPY[task.state]);

/** What a done task's changes came to: `changes applied` or `changes rejected`. */
export const resolutionWords = (task: Pick<TaskView, "state" | "resolution">) => (task.state === "done" && task.resolution ? `changes ${task.resolution}` : null);

/**
 * The head's overline: `Needs you · snds/lockdown · main` (Warpcore U-15; the drawn task number has
 * no data). A done task says what came of its changes: `Done · changes applied · …`.
 */
export const headOverline = (task: Pick<TaskView, "state" | "stopping" | "repo" | "resolution">) => meta(stateWord(task), resolutionWords(task), task.repo && repoPath(task.repo.remote), task.repo?.baseRef);
