import { useCallback, useEffect, useMemo, useState } from "react";
import { isTaskActive, type LineNote, type Message, type TaskView } from "@warpcore/contracts";
import { Comment, CommentsResponse, notesAsMessage, type CommentChange } from "@warpcore/contracts/session-requests";
import { z } from "zod";
import { useToast } from "../../shell/toasts";
import { request, wordsFor } from "../api";
import { useConversation } from "../conversation-state";

const OneComment = z.object({ comment: Comment });
const placeOf = (note: LineNote) => ({ kind: "line" as const, ...note });
const same = (a: Comment, b: Comment) => a.body === b.body && a.place.path === b.place.path && a.place.line === b.place.line && a.place.taskId === b.place.taskId;

/** The chat's comments, with the ones just sent, which the server's list may not have yet. */
export function withSent(comments: readonly Comment[], messages: readonly Message[]): Comment[] {
  const known = new Set(comments.map((it) => it.messageId));
  const sent = messages.flatMap((it): Comment[] => (it.about && !known.has(it.id) ? [{ id: it.id, place: placeOf(it.about), body: it.content, messageId: it.id, resolved: false, createdAt: it.createdAt }] : []));
  return [...comments.filter((it) => it.messageId || !sent.some((other) => same(it, other))), ...sent];
}

const lastOf = <T,>(list: readonly T[], is: (it: T) => boolean): T | undefined => [...list].reverse().find(is);

/** What came of a comment. `newest`: nothing was asked after it. */
export type Went = { answer: Message | null; working: boolean; newest: boolean };
export function howItWent(comment: Comment, messages: readonly Message[], task: Pick<TaskView, "state"> | undefined): Went {
  const message = comment.messageId ? messages.find((it) => it.id === comment.messageId) : undefined;
  if (!message) return { answer: null, working: false, newest: false };
  const newest = message === lastOf(messages, (it) => it.role === "user");
  const working = newest && task !== undefined && isTaskActive(task.state);
  const after = messages.filter((it) => it.seq > message.seq);
  const next = after.findIndex((it) => it.role === "user");
  return { answer: (working ? undefined : lastOf(after.slice(0, next === -1 ? undefined : next), (it) => it.role === "assistant")) ?? null, working, newest };
}

export type Comments = {
  /** Oldest first. Null until they're read. */
  all: Comment[] | null;
  problem: string | null;
  /** Each says whether it worked, and what went wrong is said in a toast. */
  note: (place: LineNote, body: string) => Promise<boolean>;
  change: (id: string, change: CommentChange) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  /** Sends notes to the agent, several as one message. */
  send: (notes: readonly Comment[]) => Promise<boolean>;
};

export function useComments(sessionId: string | null): Comments {
  const { messages, answer } = useConversation();
  const toast = useToast();
  const [read, setRead] = useState<Comment[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const path = `/sessions/${sessionId}/comments`;
  const newest = messages.at(-1)?.id;
  // Read again when something is said: a note may have gone out with it, here or on another device.
  useEffect(() => {
    if (!sessionId) return;
    let current = true;
    request(CommentsResponse, path).then(
      (r) => {
        if (!current) return;
        setRead(r.comments);
        setProblem(null);
      },
      (err: unknown) => current && setProblem(wordsFor(err)),
    );
    return () => {
      current = false;
    };
  }, [newest, path, sessionId]);

  const done = useCallback(
    <T,>(work: Promise<T>, then: (it: T) => void) =>
      work.then(
        (it) => {
          then(it);
          return true;
        },
        (err: unknown) => {
          toast(wordsFor(err));
          return false;
        },
      ),
    [toast],
  );
  const put = useCallback(({ comment }: { comment: Comment }) => setRead((was) => [...(was ?? []).filter((it) => it.id !== comment.id), comment].sort((a, b) => a.createdAt.localeCompare(b.createdAt))), []);
  return useMemo(
    () => ({
      all: read && withSent(read, messages),
      problem,
      note: (place, body) => done(request(OneComment, path, { place: placeOf(place), body }), put),
      change: (id, change) => done(request(OneComment, `${path}/${id}`, change, "PATCH"), put),
      remove: (id) => done(request(z.undefined(), `${path}/${id}`, undefined, "DELETE"), () => setRead((was) => was?.filter((it) => it.id !== id) ?? null)),
      send: async (notes) => {
        const [one] = notes;
        if (!one) return false;
        const { kind: _, ...about } = one.place;
        const ids = notes.map((it) => it.id);
        const sent = await (notes.length === 1 ? answer(one.body, about, ids) : answer(notesAsMessage(notes), undefined, ids));
        if (!sent) toast("That didn't send");
        return sent;
      },
    }),
    [answer, done, messages, path, problem, put, read, toast],
  );
}
