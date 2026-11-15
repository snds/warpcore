import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { AdaptiveMenu, AdaptiveMenuItem, Button, FloatButton, Icon, SectionHeader, TextField } from "@unicron/ui";
import type { TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { DetailChrome } from "../shell/detail-chrome";
import { useClaimPrimary } from "../shell/primary";
import { RunsWith } from "./runs-with";
import { wordsFor } from "./task-block";
import { CancelTaskAsk } from "./task-cancel";

/** A plan has 1 to 30 steps, each up to 500 characters (the server's own limits). */
export const MAX_STEPS = 30;
export const STEP_LENGTH = 500;

export const ONE_STEP = "A plan needs one step.";
export const STEPS_AT_MOST = "30 steps at most.";
export const EVERY_STEP_EMPTY = "Every step is empty.";
export const CANT_RUN = "Tasks can't run on this server yet.";

/** Why Start is off, or null when it can go. */
export function startReason(steps: string[], available: boolean): string | null {
  if (!steps.some((step) => step.trim())) return EVERY_STEP_EMPTY;
  if (!available) return CANT_RUN;
  return null;
}

/**
 * The plan, checked before anything runs (Warpcore U-12): TaskDetail's planned state, on the page
 * and beside a chat. Each step is a field that grows with its text, its number before it and
 * Remove after it. Add step, then Runs with (open), then Start, Cancel task and Open chat.
 *
 * Start saves changed steps first (`PATCH /api/tasks/<id>`, empty ones dropped), then starts the
 * task; the screen turns into the running detail. Never yellow: the person made this task a moment
 * ago, and the server leaves planned tasks out of its needs-you count (question 11).
 *
 * `chrome`: a phone's page, whose top row and bottom row hold the way back, Open chat, an extended
 * Cancel task and an extended primary Start. Otherwise the buttons sit under the content.
 */
export function TaskPlan({
  task,
  available,
  chrome,
  inset,
  onChange,
  onBack,
  onOpenChat,
}: {
  task: TaskView;
  available: boolean;
  chrome: boolean;
  /** A phone's full-bleed column: 16 in at each side. */
  inset: boolean;
  onChange: (task: TaskView) => void;
  onBack: () => void;
  onOpenChat: () => void;
}) {
  const [steps, setSteps] = useState(task.plan.length > 0 ? task.plan : [""]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const fields = useRef<(HTMLTextAreaElement | null)[]>([]);
  const addButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<number | null>(null);
  const oneId = useId();
  const reasonId = useId();
  // Start is the screen's one solid action.
  useClaimPrimary(true);

  useEffect(() => {
    if (focusNext.current === null) return;
    const at = focusNext.current;
    focusNext.current = null;
    fields.current[at]?.focus();
  });

  const reason = startReason(steps, available);
  const cleaned = steps.map((step) => step.trim()).filter(Boolean);
  const changed = cleaned.join("\n") !== task.plan.join("\n");
  const pad = (cls: string) => (inset ? `${cls} px-4` : cls);

  const start = () => {
    if (busy || reason) return;
    setBusy(true);
    setProblem(null);
    (async () => {
      if (changed) await api.updateTaskPlan(task.id, cleaned);
      return api.taskAction(task.id, "start");
    })()
      .then(onChange, (err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(false));
  };
  const add = () => {
    if (busy || steps.length >= MAX_STEPS) return;
    focusNext.current = steps.length;
    setSteps((list) => [...list, ""]);
  };
  const remove = (at: number) => {
    if (busy || steps.length <= 1) return;
    // Focus goes to the step that took its place: the next one, or the one before when it was the last.
    focusNext.current = Math.min(at, steps.length - 2);
    setSteps((list) => list.filter((_, i) => i !== at));
  };
  const onStepKey = (at: number) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.altKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (e.metaKey || e.ctrlKey) {
      start();
      return;
    }
    // Enter moves to the next step; from the last, to Add step.
    if (at + 1 < steps.length) fields.current[at + 1]?.focus();
    else addButton.current?.focus();
  };

  const startButton = (
    <Button loading={busy} disabled={!!reason} focusableWhenDisabled aria-describedby={reason ? reasonId : undefined} onClick={start}>
      <Icon name="play" data-icon="inline-start" />
      Start
    </Button>
  );

  return (
    <div
      data-part="plan"
      className="flex flex-col gap-6"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.defaultPrevented) {
          e.preventDefault();
          start();
        }
      }}
    >
      {chrome && (
        <DetailChrome
          back={{ onBack, label: "Back to Tasks" }}
          actions={
            <AdaptiveMenu title="Task actions" trigger={<FloatButton size="l" icon="overflow-menu--horizontal" label="Task actions" />}>
              <AdaptiveMenuItem icon="chat" onSelect={onOpenChat}>
                Open chat
              </AdaptiveMenuItem>
            </AdaptiveMenu>
          }
          start={<FloatButton size="l" extended icon="stop--filled" label="Cancel task" disabled={busy} onClick={() => setAsking(true)} />}
          end={
            <FloatButton
              size="l"
              kind="primary"
              extended
              icon="play"
              label="Start"
              aria-disabled={reason ? true : undefined}
              aria-busy={busy || undefined}
              aria-describedby={reason ? reasonId : undefined}
              onClick={start}
            />
          }
        />
      )}

      <div data-part="steps" className="flex flex-col gap-4">
        <SectionHeader title="Plan" count={steps.length} level={3} inset={inset} />
        <ol aria-label="Plan" className={pad("flex flex-col gap-2")}>
          {steps.map((step, at) => {
            const n = at + 1;
            return (
              <li key={at} data-step={n}>
                <TextField
                  ref={(el: HTMLTextAreaElement | null) => {
                    fields.current[at] = el;
                  }}
                  multiline
                  minRows={1}
                  aria-label={`Step ${n}`}
                  maxLength={STEP_LENGTH}
                  disabled={busy}
                  value={step}
                  onKeyDown={onStepKey(at)}
                  onChange={(e) => {
                    const value = e.target.value;
                    setSteps((list) => list.map((s, i) => (i === at ? value : s)));
                  }}
                  leading={
                    <span aria-hidden className="type-meta text-muted-foreground tabular-nums">
                      {String(n).padStart(2, "0")}
                    </span>
                  }
                  trailing={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove step ${n}`}
                      disabled={busy || steps.length <= 1}
                      focusableWhenDisabled
                      aria-describedby={steps.length <= 1 ? oneId : undefined}
                      onClick={() => remove(at)}
                    >
                      <Icon name="close" />
                    </Button>
                  }
                />
              </li>
            );
          })}
        </ol>
        {steps.length <= 1 && (
          <p id={oneId} className={pad("type-caption text-muted-foreground")}>
            {ONE_STEP}
          </p>
        )}
        <div className={pad("flex flex-col items-start")}>
          <Button ref={addButton} variant="ghost" size="sm" disabled={busy || steps.length >= MAX_STEPS} disabledReason={steps.length >= MAX_STEPS ? STEPS_AT_MOST : undefined} onClick={add}>
            <Icon name="add" data-icon="inline-start" />
            Add step
          </Button>
        </div>
      </div>

      <RunsWith task={task} defaultOpen inset={inset} />

      {problem && (
        <p role="alert" className={pad("type-caption text-critical-text")}>
          {problem}
        </p>
      )}

      {/* Why Start is off, under the buttons (or above the phone's bottom row), tied to Start. A line of its own, so
          the buttons keep their places beside it. */}
      {!chrome && (
        <div data-part="buttons" className="flex flex-wrap items-start gap-3">
          {startButton}
          <Button variant="secondary" disabled={busy} onClick={() => setAsking(true)}>
            <Icon name="close" data-icon="inline-start" />
            Cancel task
          </Button>
          <Button variant="secondary" onClick={onOpenChat}>
            <Icon name="chat" data-icon="inline-start" />
            Open chat
          </Button>
        </div>
      )}
      {reason && (
        <p id={reasonId} className={pad("-mt-3 type-caption text-muted-foreground")}>
          {reason}
        </p>
      )}

      <CancelTaskAsk task={asking ? task : null} onOpenChange={setAsking} onCancelled={onChange} />
    </div>
  );
}
