import { Icon, type IconName, Item, ItemContent, ItemDescription, ItemMain, ItemMedia, ItemTitle } from "@unicron/ui";
import { elapsed, type OrbState, StatusOrb } from "./status-orb";

/**
 * App-extension layer (D17): Warpcore's version of Unicron's coming RunTrace (U4). It knows steps, not
 * tasks: the app turns its own events into these, so Unicron's can replace it with the same input.
 */
export type TraceStep = {
  id: string;
  title: string;
  state: "working" | "done" | "failed" | "stopped" | "needs_you";
  /** One line under the title, such as the step's summary. */
  detail?: string;
  /** Small facts beside it: files changed, a command's last line. */
  notes?: { icon: IconName; text: string }[];
};

/** Something the person or the server did between steps: an answer, a stop. */
export type TraceMark = { id: string; icon: IconName; text: string; afterStep: string | null };

const STEP_ORB: Record<TraceStep["state"], OrbState> = { working: "working", done: "done", failed: "failed", stopped: "stopped", needs_you: "needs_you" };

function Mark({ mark }: { mark: TraceMark }) {
  return (
    <li className="flex items-start gap-2 text-muted-foreground">
      <span className="inline-flex shrink-0">
        <Icon name={mark.icon} />
      </span>
      <span className="min-w-0 wrap-anywhere">{mark.text}</span>
    </li>
  );
}

/** Every step of a run, newest last, while it happens and after. */
export function RunTrace({ steps, marks = [], label = "Trace" }: { steps: TraceStep[]; marks?: TraceMark[]; label?: string }) {
  const before = marks.filter((mark) => mark.afterStep === null);
  if (steps.length === 0 && marks.length === 0) return null;
  return (
    <ol aria-label={label} className="flex flex-col gap-2 text-sm">
      {before.map((mark) => (
        <Mark key={mark.id} mark={mark} />
      ))}
      {steps.map((step) => (
        <li key={step.id} className="flex flex-col gap-1">
          <div className="flex items-start gap-2">
            <StatusOrb state={STEP_ORB[step.state]} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium wrap-anywhere">{step.title}</span>
              {step.detail && <span className="line-clamp-3 text-muted-foreground wrap-anywhere">{step.detail}</span>}
              {step.notes?.map((note, at) => (
                <span key={at} className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Icon name={note.icon} />
                  <span className="min-w-0 truncate">{note.text}</span>
                </span>
              ))}
            </div>
          </div>
          {marks
            .filter((mark) => mark.afterStep === step.id)
            .map((mark) => (
              <ul key={mark.id} className="pl-6">
                <Mark mark={mark} />
              </ul>
            ))}
        </li>
      ))}
    </ol>
  );
}

/**
 * A finished run, folded to one line: how it ended, its name, how long, how many steps, and how many
 * failed. It opens the trace.
 */
export function FoldedRun({ state, title, elapsedMs, steps, failedSteps = 0, onOpen }: { state: "done" | "stopped" | "failed"; title: string; elapsedMs: number | null; steps: number; failedSteps?: number; onOpen: () => void }) {
  const facts = [elapsedMs !== null ? elapsed(elapsedMs) : null, `${steps} ${steps === 1 ? "step" : "steps"}`, failedSteps ? `${failedSteps} failed` : null].filter(Boolean).join(" · ");
  return (
    <div role="listitem" data-run={state}>
      <Item size="xs">
        <ItemMain onClick={onOpen}>
          <ItemMedia>
            <StatusOrb state={state} />
          </ItemMedia>
          <div className="min-w-0 flex-1">
            <ItemContent>
              <ItemTitle>
                <span className="line-clamp-1 wrap-anywhere">{title}</span>
              </ItemTitle>
              <ItemDescription>{facts}</ItemDescription>
            </ItemContent>
          </div>
        </ItemMain>
      </Item>
    </div>
  );
}
