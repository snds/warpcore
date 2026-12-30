import type { ToolCall } from "@warpcore/contracts";
import { GoalsResponse, type Goal, type GoalPart } from "@warpcore/contracts/project-asks";
import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger, Icon, IconTile, StatusOrb } from "@unicron/ui";
import { useEffect, useId, useState } from "react";
import { projectMark, useProjects } from "../shell/projects";
import { apiRequest, wordsFor } from "./api";
import { useConversation } from "./conversation-state";
import { addLabel, LEAVE_OUT, NOT_NOW, pressGoal, START } from "./goal-press";
import { QuestionCard } from "./question-card";
import { sessionPath } from "./route";
import { StreamingText } from "./streaming-text";

/** As often as an ask of another project is looked at. */
const CHECK_MS = 4_000;

/** What the reply's call keeps. Null for one that wasn't taken on, which has the model's own words in it. */
function keptIn<K extends string>(call: ToolCall, ...keys: K[]): Record<K, string> | null {
  try {
    const it = JSON.parse(call.arguments) as Record<K, unknown>;
    return keys.every((key) => typeof it[key] === "string") && !("instructions" in it) ? (it as Record<K, string>) : null;
  } catch {
    return null;
  }
}

const onList = (it: GoalPart) => it.state !== "offered" && it.state !== "left_out";
/** To the message box, with something to finish. */
function toBox() {
  // Once the box has the words.
  requestAnimationFrame(() => {
    const box = document.querySelector<HTMLTextAreaElement>('[data-slot="composer-field"]');
    box?.focus();
    box?.setSelectionRange?.(box.value.length, box.value.length);
  });
}

function useGoal(sessionId: string, id: string | undefined, moved: unknown) {
  const [goal, setGoal] = useState<Goal | null | undefined>();
  const going = goal === undefined || goal?.state === "draft" || goal?.state === "working";
  useEffect(() => {
    if (!id) return;
    let live = true;
    const read = () => apiRequest(GoalsResponse, `/sessions/${sessionId}/goals`).then((r) => live && setGoal(r.goals.find((it) => it.id === id) ?? null), () => undefined);
    void read();
    const timer = going ? setInterval(() => document.visibilityState === "visible" && void read(), CHECK_MS) : undefined;
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [sessionId, id, going, moved]);
  return [goal, setGoal] as const;
}

/** A goal several projects share, from the list to press Start on to its checklist (agent roles canvas, "A goal that spans projects"). */
export function SharedGoal({ call, sessionId }: { call: ToolCall; sessionId: string }) {
  const { sessions, refreshSessions, draft, setDraft } = useConversation();
  const planned = keptIn(call, "goal", "title");
  const [goal, setGoal] = useGoal(sessionId, planned?.goal, sessions.find((it) => it.id === sessionId)?.updatedAt);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const titleId = useId();
  if (!planned || goal === undefined) return null;
  const press = async (path: string) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      setGoal(await pressGoal(planned.goal, path));
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
      void refreshSessions().catch(() => undefined);
    }
  };
  const change = () => {
    setDraft([draft.trim(), "Change the plan: "].filter(Boolean).join("\n\n"));
    toBox();
  };
  return (
    <div data-shared-goal="" role="group" aria-labelledby={titleId} className="rule-box mt-2 flex min-w-0 flex-col rounded-lg">
      <div className="flex min-w-0 items-center gap-2 p-3">
        <Icon name="flag" size="sm" />
        <p id={titleId} className="min-w-0 flex-1 type-ui-emphasis wrap-anywhere text-text-body">
          {planned.title}
        </p>
        {/* Planned on another computer, which keeps how it stands. */}
        {goal && <span className="shrink-0 type-caption text-text-secondary">{goal.state === "declined" ? "Not started" : goal.state === "stopped" ? "Stopped" : `${goal.lead.name} leads`}</span>}
      </div>
      {goal && goal.state !== "declined" && (
        <ul aria-label="Parts" className="flex flex-col">
          {goal.parts.filter(onList).map((it) => (
            <li key={it.id} className="rule-t">
              <Part it={it} goal={goal} busy={busy} onAgain={() => void press(`parts/${it.id}/again`)} />
            </li>
          ))}
        </ul>
      )}
      {(goal?.state === "draft" || goal?.state === "working") && (
        <div className="rule-t flex flex-wrap items-center gap-2 p-3">
          {goal.state === "draft" ? (
            <>
              <Button size="sm" disabled={busy} onClick={() => void press("start")}>
                {START}
              </Button>
              <Button variant="secondary" size="sm" disabled={busy} onClick={change}>
                Change it
              </Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void press("decline")}>
                {NOT_NOW}
              </Button>
            </>
          ) : (
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void press("stop")}>
              Stop
            </Button>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="px-3 pb-3 type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}

/** One more part for a goal under way, which only the person lets in. */
export function AddToGoal({ call, sessionId }: { call: ToolCall; sessionId: string }) {
  const { sessions, refreshSessions } = useConversation();
  const offered = keptIn(call, "goal", "part", "project");
  const [goal, setGoal] = useGoal(sessionId, offered?.goal, sessions.find((it) => it.id === sessionId)?.updatedAt);
  const [problem, setProblem] = useState<string | null>(null);
  const part = goal?.parts.find((it) => it.id === offered?.part);
  if (!offered || !goal || !part) return null;
  const add = addLabel(offered.project);
  const press = async (label: string) => {
    setProblem(null);
    try {
      setGoal(await pressGoal(goal.id, `parts/${part.id}/${label === add ? "add" : "leave-out"}`));
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      void refreshSessions().catch(() => undefined);
    }
  };
  if (part.state !== "offered" || goal.state === "stopped")
    return (
      <p className="flex items-center gap-2 pt-1 type-ui text-text-secondary">
        <Icon name="flag" size="sm" />
        {onList(part) ? `${offered.project} joined the goal` : `${offered.project} was left out`}
      </p>
    );
  return (
    <div data-add-to-goal="" className="rule-box mt-2 flex min-w-0 flex-col rounded-lg">
      <QuestionCard question={{ question: `Add ${offered.project} to this goal?`, choices: [{ label: add, what: "" }, { label: LEAVE_OUT, what: "" }], recommended: add }} source={part.title} onChoose={press} onElse={toBox} />
      {problem && (
        <p role="alert" className="px-3 pb-3 type-caption text-critical-text">
          {problem}
        </p>
      )}
    </div>
  );
}

/** How a part stands, in a mark and a word. A plan that hasn't started has nothing to say yet. */
function Standing({ it }: { it: GoalPart }) {
  if (it.needsYou)
    return (
      <>
        <StatusOrb state="needs-you" size="xs" tooltip={false} label="" aria-hidden />
        Needs you
      </>
    );
  switch (it.state) {
    case "working":
      return (
        <>
          <StatusOrb state="working" size="xs" tooltip={false} label="" aria-hidden />
          Working
        </>
      );
    case "done":
      return (
        <>
          <Icon name="checkmark" size="sm" />
          Done
        </>
      );
    case "failed":
      return (
        <>
          <Icon name="warning" size="sm" />
          Couldn’t finish
        </>
      );
    case "stopped":
      return "Stopped";
    default:
      return (
        it.waitsFor.length > 0 && (
          <>
            <Icon name="hourglass" size="sm" />
            {`Waiting for ${it.waitsFor.join(", ")}`}
          </>
        )
      );
  }
}

/** One project's part. It opens in place to what it's told to do and what it came to. */
function Part({ it, goal, busy, onAgain }: { it: GoalPart; goal: Goal; busy: boolean; onAgain: () => void }) {
  const { sessions } = useConversation();
  const mark = projectMark(useProjects(sessions).find((one) => one.id === it.project.id) ?? { id: it.project.id });
  const started = goal.state !== "draft" && !(goal.state === "stopped" && it.state === "waiting");
  const again = goal.state === "working" && (it.state === "failed" || it.state === "stopped");
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost-muted" size="lg" block wrap />}>
        <IconTile icon={mark.icon} swatch={mark.swatch} size="s" />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 text-start">
          <span className="min-w-0 flex-1 basis-48 wrap-anywhere text-text-body">
            <span className="sr-only">{`${it.project.name}: `}</span>
            {it.title}
          </span>
          {started && (
            <span className="flex shrink-0 items-center gap-1 type-caption">
              <Standing it={it} />
            </span>
          )}
        </span>
        <Icon name="chevron--down" size="sm" />
      </CollapsibleTrigger>
      {again && (
        <div className="px-3 pb-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={onAgain}>
            Try again
          </Button>
        </div>
      )}
      <CollapsibleContent>
        <div className="flex flex-col items-start gap-3 px-3 pt-1 pb-3">
          <p className="rule-l ps-2 type-ui whitespace-pre-wrap wrap-anywhere text-text-secondary">{it.words}</p>
          {it.result && <StreamingText text={it.result} />}
          {it.chatId && (
            <Button variant="ghost" size="sm" nativeButton={false} render={<a href={sessionPath(it.chatId)} />}>
              {it.project.id === goal.lead.id ? "Open the thread" : `Open in ${it.project.name}`}
            </Button>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
