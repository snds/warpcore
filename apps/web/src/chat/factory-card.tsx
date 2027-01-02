import type { Session, ToolCall } from "@warpcore/contracts";
import { ChatFactoriesResponse, FACTORY_RUN_TOOL, PERSON_STEP, type Factory, type FactoryRun, type FactoryRunStep, type FactoryStepShown } from "@warpcore/contracts/project-asks";
import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger, Icon, StatusOrb, type StatusOrbState } from "@unicron/ui";
import { useEffect, useRef, useId, useState, type ReactNode } from "react";
import { apiRequest, wordsFor } from "./api";
import { keptIn, toBox } from "./card-bits";
import { useConversation } from "./conversation-state";
import { useExpert } from "./expert-icons";
import { answerStep, MAKE, NOT_NOW, pressFactory, pressRun, questionOf, TRY_AGAIN } from "./factory-press";
import { QuestionCard } from "./question-card";
import { sessionPath } from "./route";
import { StreamingText } from "./streaming-text";

/** As often as a shared goal is looked at. */
const CHECK_MS = 4_000;

/** Some of the chat's factories or runs, in the order of `ids`, looked at again while one can still change. */
function useSome<T extends { id: string; state: string }>(sessionId: string, ids: string, moved: unknown, pick: (all: ChatFactories) => T[]) {
  const [some, setSome] = useState<T[] | undefined>();
  /** Counts presses: a look that began before one would show what it was. */
  const presses = useRef(0);
  const going = some === undefined || some.some((it) => it.state === "draft" || it.state === "working" || it.state === "waiting");
  useEffect(() => {
    if (!ids) return;
    let live = true;
    const read = (at = presses.current) => apiRequest(ChatFactoriesResponse, `/sessions/${sessionId}/factories`).then((r) => live && at === presses.current && setSome(ids.split(",").flatMap((id) => pick(r).find((it) => it.id === id) ?? [])), () => undefined);
    void read();
    const timer = going ? setInterval(() => document.visibilityState === "visible" && void read(), CHECK_MS) : undefined;
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [sessionId, ids, going, moved, pick]);
  const put = (it: T) => (presses.current++, setSome((all) => all?.map((one) => (one.id === it.id ? it : one))));
  return [some, put] as const;
}
type ChatFactories = { factories: Factory[]; runs: FactoryRun[] };
const factoriesOf = (all: ChatFactories) => all.factories;
const runsOf = (all: ChatFactories) => all.runs;

/** A press at a time, and what went wrong with the last one. */
function usePress() {
  const { refreshSessions } = useConversation();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const press = async (run: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await run();
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
      void refreshSessions().catch(() => undefined);
    }
  };
  return { busy, problem, press };
}
const Problem = ({ words }: { words: string | null }) =>
  words && (
    <p role="alert" className="px-3 pb-3 type-caption text-critical-text">
      {words}
    </p>
  );

function Card({ title, aside, children, foot, problem }: { title: string; aside?: string | null; children?: ReactNode; foot?: ReactNode; problem: string | null }) {
  const titleId = useId();
  return (
    <div data-factory="" role="group" aria-labelledby={titleId} className="rule-box mt-2 flex min-w-0 flex-col rounded-lg">
      <div className="flex min-w-0 items-center gap-2 p-3">
        <Icon name="flow" size="sm" />
        <p id={titleId} className="min-w-0 flex-1 type-ui-emphasis wrap-anywhere text-text-body">
          {title}
        </p>
        {aside && <span className="shrink-0 type-caption text-text-secondary">{aside}</span>}
      </div>
      {children}
      {foot && <div className="rule-t flex flex-wrap items-center gap-2 p-3">{foot}</div>}
      <Problem words={problem} />
    </div>
  );
}

/** A message's factory: one drafted, or one at work. */
export const FactoryCard = (it: { call: ToolCall; sessionId: string }) => (it.call.name === FACTORY_RUN_TOOL ? <FactoryRunCard {...it} /> : <FactoryDraft {...it} />);

/** Steps to keep for next time (agent roles canvas, "Making a factory"). */
export function FactoryDraft({ call, sessionId }: { call: ToolCall; sessionId: string }) {
  const { sessions, draft, setDraft, keptId } = useConversation();
  const kept = keptIn(call, "factory", "name");
  const [some, setFactory] = useSome(sessionId, kept?.factory ?? "", sessions.find((it) => it.id === sessionId)?.updatedAt, factoriesOf);
  const { busy, problem, press } = usePress();
  if (!kept || some === undefined) return null;
  const factory = some[0];
  const change = () => {
    setDraft([draft.trim(), "Change the steps: "].filter(Boolean).join("\n\n"));
    toBox(keptId);
  };
  const by = (how: "keep" | "decline") => void press(async () => setFactory(await pressFactory(kept.factory, how)));
  return (
    <Card
      title={kept.name}
      aside={factory && { draft: null, kept: "Ready", declined: "Not made", replaced: "Replaced", removed: "Removed" }[factory.state]}
      problem={problem}
      foot={
        factory?.state === "draft" && (
          <>
            <Button size="sm" disabled={busy} onClick={() => by("keep")}>
              {MAKE}
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={change}>
              Change it
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => by("decline")}>
              {NOT_NOW}
            </Button>
          </>
        )
      }
    >
      {(factory?.state === "draft" || factory?.state === "kept") && (
        <ol aria-label="Steps" className="flex flex-col">
          {factory.steps.map((it) => (
            <li key={it.id} className="rule-t">
              <Step it={it} />
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/** What goes through a factory: one thing step by step, or several with a line each (agent roles canvas, "Running a factory"). */
export function FactoryRunCard({ call, sessionId }: { call: ToolCall; sessionId: string }) {
  const { sessions } = useConversation();
  const kept = keptIn(call, "run", "name");
  const [runs, setRun] = useSome(sessionId, kept?.run ?? "", sessions.find((it) => it.id === sessionId)?.updatedAt, runsOf);
  const { busy, problem, press } = usePress();
  if (!kept || runs === undefined) return null;
  const several = kept.run.includes(",");
  const going = runs.filter((it) => it.state === "working" || it.state === "waiting");
  const stopped = runs.filter((it) => it.state === "stopped");
  // Last first, so stopping one never starts the next.
  const all = (which: FactoryRun[], path: string) => void press(async () => {
    for (const it of which) setRun(await pressRun(it.id, path));
  });
  const stepsOf = (run: FactoryRun) => (
    <ol aria-label={several ? `Steps for ${run.subject}` : "Steps"} className="flex flex-col">
      {run.steps.map((it) => (
        <li key={it.id} className="rule-t">
          <Step it={it} run={it} busy={busy} onAgain={run.state === "working" && (it.state === "failed" || it.state === "stopped") ? () => all([run], `steps/${it.id}/retry`) : undefined} />
        </li>
      ))}
    </ol>
  );
  const only = several ? undefined : runs[0];
  return (
    <Card
      title={only ? `${only.name}: ${only.subject}` : kept.name}
      aside={only && endedOf(only)}
      problem={problem}
      foot={
        going.length > 0 ? (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => all([...going].reverse(), "stop")}>
            {going.length > 1 ? "Stop all" : "Stop"}
          </Button>
        ) : (
          stopped.length > 0 && (
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => all(stopped, "again")}>
              Go on
            </Button>
          )
        )
      }
    >
      {only && stepsOf(only)}
      {several && (
        <ul role="list" aria-label="What it makes" className="flex flex-col">
          {runs.map((run) => (
            <li key={run.id} className="rule-t">
              <Collapsible>
                <CollapsibleTrigger render={<Button variant="ghost-muted" size="lg" block wrap />}>
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-start">
                    <span className="min-w-0 flex-1 basis-32 wrap-anywhere text-text-body">{run.subject} </span>
                    <span className="shrink-0 type-caption">{standingOf(run)}</span>
                    <span aria-hidden className="flex shrink-0 items-center gap-1">
                      {/* A button draws the done orb's check too large (a Unicron gap), so it's an icon, as in the steps. */}
                      {run.steps.map((it) => (it.state === "done" ? <Icon key={it.id} name="checkmark" size="sm" /> : <StatusOrb key={it.id} state={ORB[it.asks ? "needs_you" : it.state]} size="xs" tooltip={false} label="" />))}
                    </span>
                  </span>
                  <Icon name="chevron--down" size="sm" />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="ps-4">{stepsOf(run)}</div>
                </CollapsibleContent>
              </Collapsible>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
const ENDED: Record<FactoryRun["state"], string | null> = { waiting: "Waiting", working: null, stopped: "Stopped", done: "Done" };
const endedOf = (run: FactoryRun) => (run.atLimit ? "Time’s up" : ENDED[run.state]);
const ORB: Record<FactoryRunStep["state"], StatusOrbState> = { waiting: "idle", working: "working", needs_you: "needs-you", not_passed: "needs-you", done: "done", failed: "failed", stopped: "stopped" };

/** Where one of several is, in a word: at the step it's on. The marks beside it show which. */
function standingOf(run: FactoryRun): string | null {
  const at = run.steps.find((it) => it.state !== "done");
  if (run.state !== "working" || !at) return endedOf(run);
  if (at.asks) return "Needs you";
  return { waiting: "Waiting", working: "Working", needs_you: "Needs you", not_passed: "Needs you", done: "Done", failed: "Couldn’t finish", stopped: "Stopped" }[at.state];
}

/** What a run waits for the person to decide, at the end of the chat, where they're reading. */
export function FactoryStepAsk({ chat }: { chat: Session }) {
  const { problem, press } = usePress();
  const ask = chat.factoryAsk;
  if (!ask?.run) return null;
  const run = ask.run;
  return (
    <div data-factory-ask="" className="rule-box flex min-w-0 flex-col overflow-hidden rounded-lg">
      <QuestionCard key={`${run.step}${run.found}`} question={questionOf(run)} source={run.found || `${ask.factory}: ${run.subject}`} onChoose={(choice) => press(() => answerStep(run, { choice }))} onSay={(words) => press(() => answerStep(run, { words }))} />
      <Problem words={problem} />
    </div>
  );
}

/** How a step stands, in a mark and a word. */
function Standing({ it }: { it: FactoryRunStep }) {
  if (it.asks || it.state === "needs_you" || it.state === "not_passed")
    return (
      <>
        <StatusOrb state="needs-you" size="xs" tooltip={false} label="" aria-hidden />
        Needs you
      </>
    );
  if (it.state === "working")
    return (
      <>
        <StatusOrb state="working" size="xs" tooltip={false} label="" aria-hidden />
        Working
      </>
    );
  if (it.state === "done")
    return (
      <>
        <Icon name="checkmark" size="sm" />
        Done
      </>
    );
  if (it.state === "failed")
    return (
      <>
        <Icon name="warning" size="sm" />
        Couldn’t finish
      </>
    );
  return it.state === "stopped" && "Stopped";
}

/** One step. An expert's opens in place to what it's told to do and what it came to. */
function Step({ it, run, busy, onAgain }: { it: FactoryStepShown; run?: FactoryRunStep; busy?: boolean; onAgain?: () => void }) {
  const mine = it.who === PERSON_STEP;
  const expert = useExpert(mine ? null : it.who);
  const line = (
    <>
      <Icon name={mine ? "user" : (expert?.icon ?? "asterisk")} size="sm" />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 text-start">
        <span className="min-w-0 flex-1 basis-48 wrap-anywhere text-text-body">
          {it.title} <span className="type-caption text-text-secondary">{mine ? "You" : (expert?.name ?? "General")}</span>
        </span>
        {run && (
          <span className="flex shrink-0 items-center gap-1 type-caption">
            <Standing it={run} />
          </span>
        )}
      </span>
    </>
  );
  const made = run?.result;
  if (!it.words && !made && !run?.threadId) return <div className="flex min-h-10 items-center gap-2 px-4 py-2 type-ui-emphasis text-text-secondary">{line}</div>;
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost-muted" size="lg" block wrap />}>
        {line}
        <Icon name="chevron--down" size="sm" />
      </CollapsibleTrigger>
      {onAgain && (
        <div className="px-3 pb-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={onAgain}>
            {TRY_AGAIN}
          </Button>
        </div>
      )}
      <CollapsibleContent>
        <div className="flex flex-col items-start gap-3 px-3 pt-1 pb-3">
          {it.words && <p className="rule-l ps-2 type-ui whitespace-pre-wrap wrap-anywhere text-text-secondary">{it.words}</p>}
          {made && <StreamingText text={made} />}
          {run?.threadId && (
            <Button variant="ghost" size="sm" nativeButton={false} render={<a href={sessionPath(run.threadId)} />}>
              Open the thread
            </Button>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
