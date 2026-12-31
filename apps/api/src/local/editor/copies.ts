import type { TaskRunner } from "../../tasks/runner";
import type { Editor } from "./editor";

const LOOK_MS = 2_000;

/**
 * A chat's own copy of its repo, open in code mode. What the person saves there becomes part of the chat's changes
 * within a moment, so Changes, Accept, and the agent all go on from the same files.
 */
export function createCopies({ runner, editor, everyMs = LOOK_MS }: { runner: Pick<TaskRunner, "openCopy" | "bringIn">; editor: Pick<Editor, "active">; everyMs?: number }) {
  const open = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const look = async () => {
    for (const id of open) await runner.bringIn(id).catch((error: unknown) => console.error(`reading a copy failed: ${error instanceof Error ? error.name : "unknown"}`));
    // With the editor closed nothing changes there. What was saved last has just been read.
    if (!editor.active) open.clear();
    timer = open.size ? setTimeout(() => void look(), everyMs).unref() : null;
  };
  return {
    async open(ownerSub: string, id: string): Promise<string | null> {
      const dir = await runner.openCopy(ownerSub, id);
      if (dir) open.add(id);
      return dir;
    },
    /** Once a window is on one. */
    watch(): void {
      if (open.size) timer ??= setTimeout(() => void look(), everyMs).unref();
    },
    /** Reads what was saved last once more, as the app closes. */
    stop(): void {
      if (timer) clearTimeout(timer);
      const last = [...open];
      open.clear();
      for (const id of last) void runner.bringIn(id).catch(() => undefined);
    },
  };
}
export type Copies = ReturnType<typeof createCopies>;
