import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import { isJustAnswered, type Session, type TaskView } from "@warpcore/contracts";

/**
 * The rows that ask something on Home. They load apart from the first screen, so a question costs nothing until one
 * waits. Once loaded, a row draws in full at once, with no stand-in first: Home holds its board for the ones it needs
 * (`useAsksLoaded`), so nothing moves under a finger when the buttons come.
 */
function part<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null;
  const fetched = () => load().then((it) => (loaded = it));
  const Later = lazy(() => fetched().then((it) => ({ default: it })));
  function Ask(props: P) {
    // Picked once: swapping it later would start the row over and lose what it holds.
    const [Row] = useState<ComponentType<P>>(() => loaded ?? Later);
    return <Row {...props} />;
  }
  return {
    ready: () => loaded !== null,
    fetched,
    /** One that comes while Home is open joins when it's whole. */
    Row: (props: P) => (
      <Suspense fallback={null}>
        <Ask {...props} />
      </Suspense>
    ),
  };
}

const work = part(() => import("../tasks/task-ask").then((m) => m.TaskAsk));
const question = part(() => import("./chat-question").then((m) => m.ChatQuestion));
const permit = part(() => import("./chat-permit").then((m) => m.ChatPermit));
const goal = part(() => import("./shared-goals").then((m) => m.ChatGoalAsk));
const factory = part(() => import("./factory-ask").then((m) => m.ChatFactoryAsk));

export const TaskAsk = work.Row;
export const ChatQuestion = question.Row;
export const ChatPermit = permit.Row;
export const ChatGoalAsk = goal.Row;
export const ChatFactoryAsk = factory.Row;

/** Whether the rows that ask, among these, can draw in full. Once true it stays true. */
export function useAsksLoaded(tasks: readonly TaskView[] | null, asking: readonly Session[]): boolean {
  const waiting = [
    tasks?.some((it) => it.waiting?.kind === "question" && !isJustAnswered(it)) && work,
    asking.some((it) => it.question) && question,
    asking.some((it) => it.permit) && permit,
    asking.some((it) => it.goalAsk) && goal,
    asking.some((it) => it.factoryAsk) && factory,
  ].filter((it) => it && !it.ready()) as { fetched: () => Promise<unknown> }[];
  const [drawn, setDrawn] = useState(false);
  const known = tasks !== null;
  const count = waiting.length;
  useEffect(() => {
    if (!known || drawn) return;
    let gone = false;
    // One that can't load doesn't hold the rest: its own row says so.
    void Promise.allSettled(waiting.map((it) => it.fetched())).then(() => !gone && setDrawn(true));
    return () => {
      gone = true;
    };
    // `waiting` is new on every render; its length says when it changed.
  }, [known, drawn, count]);
  return drawn || (known && count === 0);
}
