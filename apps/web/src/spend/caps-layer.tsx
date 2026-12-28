import { useEffect, useId, useRef, useState } from "react";
import { AdaptiveDialog, Button, ConfirmDialog, Skeleton, TextField } from "@unicron/ui";
import { SPEND_CAP_LIMITS, type SpendCaps } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useAppStatus } from "../chat/conversation-state";
import { wordsFor } from "../tasks/task-block";

const DAILY_MAX = SPEND_CAP_LIMITS.dailyUsd.max;
const TASK_MAX = SPEND_CAP_LIMITS.taskUsd.max;
/** Both limits in one line: under the fields, and Save's reason while it's off. */
export const CAPS_RANGE = `Daily $0–${DAILY_MAX}, each piece of work $0–${TASK_MAX}.`;
export const CAPS_UNAVAILABLE = "Caps can't be changed right now.";

/** Dollars typed into a cap field, or null when they aren't $0 to `max` in whole cents. */
export function capTyped(text: string, max: number): number | null {
  const typed = text.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(typed)) return null;
  const usd = Number(typed);
  return usd <= max ? usd : null;
}

/** A cap as the field shows it: `10.00`, so what was saved and what is typed read alike. */
const asTyped = (usd: number) => usd.toFixed(2);

export type CapsField = "daily" | "task";

export type CapsLayerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The caps the opener already read (the Spend page). Without them the layer reads them itself. */
  caps?: SpendCaps | null;
  /** Which field takes focus: the one whose Change opened it. Default the first. */
  focus?: CapsField;
  /** After a save, with what the server kept. The top bar's figure is read again either way. */
  onSaved?: (caps: SpendCaps) => void;
};

/**
 * Change caps (Warpcore U-20): one layer for both, a form-size dialog, a sheet on a phone. Daily cap
 * and Each piece of work, each in whole cents within its limit; out of range, one line says both limits and
 * Save stays off, focusable, with that line as its reason. A save is silent: the layer closes and
 * whatever shows spend reads it again. Closed any way but Cancel with a change typed, it asks
 * "Discard changes?" first. Also mounted by Settings on a phone (lane C).
 */
export function CapsLayer({ open, onOpenChange, caps, focus, onSaved }: CapsLayerProps) {
  const { refreshSpend } = useAppStatus();
  const [start, setStart] = useState<SpendCaps | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [daily, setDaily] = useState("");
  const [task, setTask] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const formId = useId();
  const rangeId = useId();
  const taskField = useRef<HTMLInputElement>(null);
  const dailyField = useRef<HTMLInputElement>(null);
  const known = caps ?? null;

  // Each opening starts from the caps as they are: the opener's, or read afresh.
  useEffect(() => {
    if (!open) return;
    const show = (read: SpendCaps) => {
      setStart(read);
      setDaily(asTyped(read.dailyUsd));
      setTask(asTyped(read.taskUsd));
    };
    setUnavailable(false);
    setProblem(null);
    setBusy(false);
    setAsking(false);
    if (known) {
      show(known);
      return;
    }
    setStart(null);
    let live = true;
    api.spendCaps().then(
      (read) => live && show(read),
      () => live && setUnavailable(true),
    );
    return () => {
      live = false;
    };
    // Only on opening: a later read of the page's caps must not wipe what is being typed.
  }, [open]);

  // Focus the field whose Change opened the layer, once it's there.
  const ready = open && start !== null;
  useEffect(() => {
    if (ready) (focus === "task" ? taskField : dailyField).current?.focus();
  }, [ready, focus]);

  const dailyUsd = capTyped(daily, DAILY_MAX);
  const taskUsd = capTyped(task, TASK_MAX);
  const outOfRange = dailyUsd === null || taskUsd === null;
  const changed = start !== null && (daily !== asTyped(start.dailyUsd) || task !== asTyped(start.taskUsd));

  const close = () => onOpenChange(false);
  // Escape, the scrim and the close button ask first when a change is typed. Cancel doesn't: it is the answer.
  const request = (next: boolean) => {
    if (next) return onOpenChange(true);
    if (busy) return;
    if (changed) setAsking(true);
    else close();
  };

  const save = async () => {
    if (busy || outOfRange || start === null) return;
    if (dailyUsd === start.dailyUsd && taskUsd === start.taskUsd) return close();
    setBusy(true);
    setProblem(null);
    try {
      const kept = await api.setSpendCaps({ dailyUsd, taskUsd });
      refreshSpend();
      onSaved?.(kept);
      close();
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  const editing = start !== null && !unavailable;
  const footer = (
    <>
      <Button type="button" variant="secondary" disabled={busy} onClick={close}>
        Cancel
      </Button>
      {editing && (
        <Button type="submit" form={formId} loading={busy} disabled={outOfRange} focusableWhenDisabled aria-describedby={outOfRange ? rangeId : undefined}>
          Save
        </Button>
      )}
    </>
  );

  return (
    <AdaptiveDialog open={open} onOpenChange={request} size="form" title="Caps" footer={footer} initialFocus={focus === "task" ? taskField : dailyField}>
      {unavailable ? (
        <p className="type-body text-muted-foreground">{CAPS_UNAVAILABLE}</p>
      ) : start === null ? (
        <div className="flex flex-col gap-5" aria-busy>
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      ) : (
        <form
          id={formId}
          aria-label="Caps"
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <TextField
            ref={dailyField}
            label="Daily cap"
            inputMode="decimal"
            autoComplete="off"
            leading="$"
            trailing={`/ ${DAILY_MAX}`}
            value={daily}
            disabled={busy}
            invalid={dailyUsd === null}
            aria-describedby={outOfRange ? rangeId : undefined}
            onChange={(event) => setDaily(event.target.value)}
          />
          <TextField
            ref={taskField}
            label="Each piece of work"
            inputMode="decimal"
            autoComplete="off"
            leading="$"
            trailing={`/ ${TASK_MAX}`}
            value={task}
            disabled={busy}
            invalid={taskUsd === null}
            aria-describedby={outOfRange ? rangeId : undefined}
            onChange={(event) => setTask(event.target.value)}
          />
          {outOfRange && (
            <p id={rangeId} role="alert" className="type-caption text-critical-text">
              {CAPS_RANGE}
            </p>
          )}
          {problem && (
            <p role="alert" className="type-caption text-critical-text">
              {problem}
            </p>
          )}
        </form>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Discard changes?"
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="destructive"
        size="question"
        onConfirm={() => {
          setAsking(false);
          close();
        }}
      />
    </AdaptiveDialog>
  );
}
