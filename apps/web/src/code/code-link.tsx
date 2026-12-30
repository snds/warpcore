import { useEffect, useMemo, useRef, type RefObject } from "react";
import { isTaskActive } from "@warpcore/contracts";
import { z } from "zod";
import { howItWent, useComments } from "../chat/context-panel/comments-state";
import { useChanges, useChatTasks } from "../chat/context-panel/data";
import { useConversation } from "../chat/conversation-state";

/** What our extension in VS Code can ask of the app (editor/extension.cjs). Others share its page, so it's read as a stranger's. */
const id = z.number().int();
const comment = z.string().uuid();
const Said = z.union([
  z.object({ did: z.enum(["started", "saved"]) }),
  z.object({ do: z.literal("add"), id, path: z.string().min(1).max(1_000), line: z.number().int().positive(), code: z.string(), body: z.string().trim().min(1).max(20_000), send: z.boolean() }),
  z.object({ do: z.enum(["resolve", "delete"]), id, comment }),
]);
/** A little past how often a copy is read, so what was saved is in the work's changes. */
const READ_MS = 2_500;

/** Keeps VS Code and the chat in step on the work whose copy it shows: its changes, and the comments on its lines. */
export function CodeLink({ frame, origin, taskId }: { frame: RefObject<HTMLIFrameElement | null>; origin: string; taskId: string }) {
  const { messages, answer } = useConversation();
  const { tasks, reload } = useChatTasks();
  const task = tasks?.find((it) => it.id === taskId) ?? null;
  const changes = useChanges(task, true);
  const comments = useComments(task?.sessionId ?? null);
  const diff = changes?.diff ?? null;
  const chat = useMemo(
    () =>
      task && {
        diff,
        canSend: task.asked && (task.waiting?.kind === "proposal" || isTaskActive(task.state)),
        comments: (comments.all ?? [])
          // One on a line that was taken out has no line to be on here. Changes shows it.
          .filter((it) => it.place.taskId === taskId && it.place.side === "new" && !it.resolved)
          .map((it) => {
            const { answer: reply, working } = howItWent(it, messages, task);
            return { id: it.id, path: it.place.path, line: it.place.line, code: it.place.code, body: it.body, note: it.messageId === null, at: it.createdAt, answer: reply?.content ?? null, working };
          }),
      },
    [comments.all, diff, messages, task, taskId],
  );
  // The same words twice would only make VS Code draw them again.
  const words = JSON.stringify(chat);
  const now = useRef({ words, comments, answer, reload, taskId });
  now.current = { words, comments, answer, reload, taskId };
  const tell = useRef((said: object) => frame.current?.contentWindow?.postMessage({ warpcore: "chat", said }, origin));
  useEffect(() => tell.current({ chat: JSON.parse(words) as unknown }), [words]);

  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | undefined;
    const hear = async (event: MessageEvent) => {
      const from = event.data as { warpcore?: unknown; said?: unknown } | null;
      if (event.source !== frame.current?.contentWindow || event.origin !== origin || from?.warpcore !== "code") return;
      const read = Said.safeParse(from.said);
      if (!read.success) return;
      const said = read.data;
      const { words, comments, answer, reload, taskId } = now.current;
      if ("did" in said) {
        if (said.did === "started") return tell.current({ chat: JSON.parse(words) as unknown });
        clearTimeout(later);
        later = setTimeout(reload, READ_MS);
        return;
      }
      let ok = false;
      if (said.do === "add") {
        const place = { taskId, path: said.path, line: said.line, side: "new" as const, code: said.code.slice(0, 2_000) };
        ok = await (said.send ? answer(said.body, place) : comments.note(place, said.body));
      } else if (said.do === "resolve") ok = await comments.change(said.comment, { resolved: true });
      else ok = await comments.remove(said.comment);
      tell.current({ done: said.id, ok });
    };
    const listen = (event: MessageEvent) => void hear(event);
    window.addEventListener("message", listen);
    return () => {
      clearTimeout(later);
      window.removeEventListener("message", listen);
    };
  }, [frame, origin]);
  return null;
}
