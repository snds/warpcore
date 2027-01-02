import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { isJustAnswered, type Session, type TaskView } from "@warpcore/contracts";

/** How long Home waits for a row's code before it shows the plain row. */
export const ASK_WAIT_MS = 1_500;

/**
 * The rows that ask something on Home. They load apart from the first screen, so a question costs nothing until one
 * waits. A row is drawn once, in its final form, so nothing moves under a finger: in full when its code came in time,
 * or else `instead`, a plain row that opens where the question can be answered. It stays plain until Home is opened
 * again. Home holds its board for the rows it needs (`useAsksSettled`).
 */
export function askPart<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null;
  let late = false;
  let going: Promise<void> | null = null;
  const settle = () => {
    // A failed load is tried again on the next visit.
    const coming = (going ??= load().then(
      (it) => void (loaded = it),
      () => void ((late = true), (going = null)),
    ));
    if (loaded || late) return Promise.resolve();
    return Promise.race([coming, new Promise<void>((done) => setTimeout(() => ((late = true), done()), ASK_WAIT_MS))]);
  };
  function Row({ instead, ...props }: P & { instead: ReactNode }) {
    const pick = () => (loaded ? { Full: loaded } : late ? "plain" : null);
    const [drawn, setDrawn] = useState<{ Full: ComponentType<P> } | "plain" | null>(pick);
    useEffect(() => {
      if (drawn) return;
      let gone = false;
      void settle().then(() => !gone && setDrawn(pick()));
      return () => {
        gone = true;
      };
    }, [drawn]);
    if (!drawn) return null;
    return drawn === "plain" ? <>{instead}</> : <drawn.Full {...(props as unknown as P)} />;
  }
  return { settled: () => loaded !== null || late, settle, Row };
}

const work = askPart(() => import("../tasks/task-ask").then((m) => m.TaskAsk));
const question = askPart(() => import("./chat-question").then((m) => m.ChatQuestion));
const permit = askPart(() => import("./chat-permit").then((m) => m.ChatPermit));
const goal = askPart(() => import("./shared-goals").then((m) => m.ChatGoalAsk));
const factory = askPart(() => import("./factory-ask").then((m) => m.ChatFactoryAsk));

export const TaskAsk = work.Row;
export const ChatQuestion = question.Row;
export const ChatPermit = permit.Row;
export const ChatGoalAsk = goal.Row;
export const ChatFactoryAsk = factory.Row;

/** Whether the rows that ask, among these, know their final form. Once true it stays true, so the board never leaves. */
export function useAsksSettled(tasks: readonly TaskView[] | null, asking: readonly Session[]): boolean {
  const parts = [
    tasks?.some((it) => it.waiting?.kind === "question" && !isJustAnswered(it)) ? work : null,
    asking.some((it) => it.question) ? question : null,
    asking.some((it) => it.permit) ? permit : null,
    asking.some((it) => it.goalAsk) ? goal : null,
    asking.some((it) => it.factoryAsk) ? factory : null,
  ].filter((it) => it !== null);
  const known = tasks !== null;
  const [drawn, setDrawn] = useState(false);
  const count = parts.length;
  useEffect(() => {
    if (!known || drawn) return;
    let gone = false;
    void Promise.all(parts.map((it) => it.settle())).then(() => !gone && setDrawn(true));
    return () => {
      gone = true;
    };
    // `parts` is new on every render; how many there are says when it changed.
  }, [known, drawn, count]);
  return drawn || (known && parts.every((it) => it.settled()));
}
