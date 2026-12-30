import { useEffect, useId, useState } from "react";
import { AdaptiveDialog, Button, ConfirmDialog, FilterChip, FilterChipGroup, Icon, Label, ListRow, NativeSelect, NativeSelectOption, SectionHeader, TextField } from "@unicron/ui";
import { type Automation, type AutomationKind, type AutomationRun, type RunOutcome, RUNNABLE_KINDS, type Schedule } from "@warpcore/contracts";
import { FactoriesResponse, type Factory } from "@warpcore/contracts/project-asks";
import { api, apiRequest } from "../chat/api";
import { wordsFor } from "../tasks/task-block";
import { When } from "../shell/when";
import { KIND_WORDS, scheduleWords } from "./words";
import { useFieldCheck } from "../layout/field-check";
import { NO_REPO_HELP, RepoPicker } from "../tasks/repo-picker";

export type Repeat = "once" | "daily" | "weekdays" | "weekly" | "monthly";

const REPEATS: { value: Repeat; label: string }[] = [
  { value: "once", label: "Once" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Every weekday" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
];

const two = (n: number) => String(n).padStart(2, "0");

/** A `datetime-local` value for a moment, on this device's clock. */
export const localInput = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;

/** The quick times of day (pi-desktop's period presets). Any other time is the person's own, and no chip is on. */
export const PERIODS = [
  { value: "morning", label: "Morning", hour: 9 },
  { value: "afternoon", label: "Afternoon", hour: 14 },
  { value: "evening", label: "Evening", hour: 18 },
  { value: "night", label: "Night", hour: 21 },
] as const;

/** The period a "when" falls on, if it's one of the quick times. */
export function periodOf(when: string): string | null {
  const at = new Date(when);
  if (!when || Number.isNaN(at.getTime()) || at.getMinutes() !== 0) return null;
  return PERIODS.find((p) => p.hour === at.getHours())?.value ?? null;
}

/** "When" moved to a period's hour: the same day if that's still ahead, else the next day. */
export function atPeriod(when: string, hour: number, now = new Date()): string {
  const base = new Date(when);
  const day = Number.isNaN(base.getTime()) ? now : base;
  let at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0);
  if (at.getTime() <= now.getTime()) at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() >= hour ? 1 : 0), hour, 0);
  return localInput(at);
}

/** Tomorrow at 9:00 on this device: a sensible first answer to "when". */
const tomorrowAtNine = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0);

/**
 * The schedule a "when" and a "repeat" stand for, in this device's time zone. A repeat takes its time of day from
 * "when", and its weekday or day of the month too. Null when "when" isn't a time.
 */
export function scheduleFrom(when: string, repeat: Repeat, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): Schedule | null {
  const at = new Date(when);
  if (!when || Number.isNaN(at.getTime())) return null;
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  switch (repeat) {
    case "once":
      return { repeat, at: at.toISOString() };
    case "daily":
    case "weekdays":
      return { repeat, time, timeZone };
    case "weekly":
      return { repeat, weekday: at.getDay(), time, timeZone };
    case "monthly":
      return { repeat, day: at.getDate(), time, timeZone };
  }
}

/** A schedule back as the form's "when": a one-time moment, or the next run of a repeating one (its time of day, weekday or day). */
export function whenOf(automation: Pick<Automation, "schedule" | "nextRunAt">, now = new Date()): string {
  const { schedule } = automation;
  if (schedule.repeat === "once") return localInput(new Date(schedule.at));
  if (automation.nextRunAt) return localInput(new Date(automation.nextRunAt));
  const [h, m] = schedule.time.split(":").map(Number) as [number, number];
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  if (schedule.repeat === "weekly") at.setDate(at.getDate() + ((schedule.weekday - at.getDay() + 7) % 7));
  if (schedule.repeat === "monthly") at.setDate(schedule.day);
  return localInput(at);
}

/** What a run did, in a word or two, and its mark (audit G8: a failed run shows). */
const RUN_WORDS: Record<RunOutcome, { words: string; icon: "checkmark" | "warning--alt" | "time" | "subtract" }> = {
  reminded: { words: "Reminded you", icon: "checkmark" },
  asked: { words: "Asked in a chat", icon: "checkmark" },
  started: { words: "Started work", icon: "checkmark" },
  needs_approval: { words: "Waited for your OK", icon: "time" },
  failed: { words: "Failed", icon: "warning--alt" },
  skipped: { words: "Skipped", icon: "subtract" },
};

/** How many past runs an automation's dialog lists. */
const RUNS_SHOWN = 10;

/**
 * New automation (TH.6): pick a type, then only that type's fields, a summary of what will happen, and Create.
 * Reminders and check-ins for now; the other types show, switched off, so it's clear they're coming.
 */
export function NewAutomation({
  open,
  onOpenChange,
  onMade,
  projectId,
  projectName,
  editing,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMade: (automation: Automation) => void;
  /** Edit mode (coverage canvas, one automation; audit G8): this one's fields, its runs, Save and Delete. */
  editing?: Automation | null;
  onDeleted?: (id: string) => void;
  /** Made from a project's settings: it runs in that project. */
  projectId?: string;
  /** That project's name, said in the summary. */
  projectName?: string;
}) {
  const [kind, setKind] = useState<AutomationKind>("reminder");
  const [what, setWhat] = useState("");
  const [when, setWhen] = useState(() => localInput(tomorrowAtNine()));
  const [repeat, setRepeat] = useState<Repeat>("once");
  const [repo, setRepo] = useState("");
  const [cap, setCap] = useState("2.00");
  /** Empty: one agent does it. */
  const [factoryId, setFactoryId] = useState("");
  const [factories, setFactories] = useState<Factory[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const formId = useId();
  const { asked, pass, clear } = useFieldCheck(formId);
  const repeatId = useId();
  const factoryFieldId = useId();
  const project = projectId ?? editing?.projectId ?? null;
  const [runs, setRuns] = useState<AutomationRun[] | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Each opening starts fresh, or from the automation being edited.
  useEffect(() => {
    if (!open) return;
    setKind(editing?.kind ?? "reminder");
    setWhat(editing ? (editing.kind === "reminder" ? editing.title : editing.instructions || editing.title) : "");
    setWhen(editing ? whenOf(editing) : localInput(tomorrowAtNine()));
    setRepeat(editing?.schedule.repeat ?? "once");
    setRepo(editing?.repo ?? "");
    setCap(editing?.spendCapUsd != null ? editing.spendCapUsd.toFixed(2) : "2.00");
    setFactoryId(editing?.factoryId ?? "");
    setBusy(false);
    setProblem(null);
    clear();
    setRuns(null);
    setDeleting(false);
    if (editing) api.automationRuns().then((all) => setRuns(all.filter((r) => r.automationId === editing.id).slice(0, RUNS_SHOWN)), () => setRuns([]));
  }, [open, editing, clear]);

  // The steps its project repeats: without any, or when they can't be read, there's nothing to choose.
  useEffect(() => {
    setFactories([]);
    if (!open || !project) return;
    let live = true;
    apiRequest(FactoriesResponse, `/projects/${project}/factories`).then((r) => live && setFactories(r.factories), () => live && setFactories([]));
    return () => {
      live = false;
    };
  }, [open, project]);

  const schedule = scheduleFrom(when, repeat);
  const past = repeat === "once" && schedule?.repeat === "once" && new Date(schedule.at).getTime() <= Date.now();
  const asking = kind === "checkin";
  const working = kind === "task";
  const capUsd = /^\$?\d+(\.\d{1,2})?$/.test(cap.trim()) ? Number(cap.trim().replace(/^\$/, "")) : null;
  const factory = working && factoryId ? factories.find((it) => it.id === factoryId) : undefined;
  const badCap = working && !factoryId && (capUsd === null || capUsd > 10);
  const ready = what.trim().length > 0 && schedule !== null && !past && !badCap;
  const text = what.trim();
  const noWords = asked && !text ? (asking ? "Say what to ask." : working ? "Say what to do." : "Say what to remind you of.") : undefined;
  const noTime = asked && schedule === null;
  const summary = !(schedule && text)
    ? asking
      ? "Say what to ask, and when."
      : working
        ? "Say what to do, and when."
        : "Say what to remind you of, and when."
    : asking
      ? `${scheduleWords(schedule)}, Warpcore asks "${text}" and answers in a new chat.`
      : working
        ? `${scheduleWords(schedule)}, ${factory ? factory.name : "Warpcore"} works on: ${text}`
        : `${scheduleWords(schedule)}, Warpcore reminds you: ${text}`;

  const create = async () => {
    if (busy || !pass(ready) || !schedule) return;
    setBusy(true);
    setProblem(null);
    try {
      // A check-in's or a task's title is its words, cut to fit the list; the whole text is what it asks or does.
      const title = text.length > 80 ? `${text.slice(0, 79)}…` : text;
      // A factory's steps have their own repos, and use their agents' limits.
      const how = factoryId ? { factoryId, repo: null, spendCapUsd: null } : { ...(editing?.factoryId && { factoryId: null }), repo: repo || null, spendCapUsd: capUsd };
      if (editing) {
        const saved = await api.updateAutomation(
          editing.id,
          asking ? { title, instructions: text, schedule } : working ? { title, instructions: text, schedule, ...how } : { title: text, schedule },
        );
        onMade(saved);
        onOpenChange(false);
        return;
      }
      const where = projectId ? { projectId } : {};
      const made = await api.createAutomation(
        asking
          ? { kind, title, instructions: text, schedule, enabled: true, ...where }
          : working
            ? { kind, title, instructions: text, schedule, enabled: true, ...how, ...where }
            : { kind, title: text, schedule, enabled: true, ...where },
      );
      onMade(made);
      onOpenChange(false);
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  const footer = (
    <>
      {editing && (
        // The layout wrapper takes the space, so the Unicron button keeps its own classes.
        <div className="mr-auto">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setDeleting(true)}>
            <Icon name="trash-can" />
            Delete
          </Button>
        </div>
      )}
      <Button type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
        Cancel
      </Button>
      <Button type="submit" form={formId} loading={busy}>
        {editing ? "Save" : "Create"}
      </Button>
    </>
  );

  return (
    <AdaptiveDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)} size="form" title={editing ? editing.title : "New automation"} footer={footer}>
      <form
        id={formId}
        aria-label={editing ? "Edit automation" : "New automation"}
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <FilterChipGroup label="Type" value={kind} onValueChange={(value) => setKind(value as AutomationKind)}>
          {(Object.keys(KIND_WORDS) as AutomationKind[]).map((k) => (
            <FilterChip key={k} value={k} disabled={!RUNNABLE_KINDS.includes(k) || (Boolean(editing) && k !== editing!.kind)}>
              {KIND_WORDS[k]}
            </FilterChip>
          ))}
        </FilterChipGroup>
        {asking ? (
          <TextField multiline label="Ask Warpcore" value={what} disabled={busy} placeholder="What moved overnight, and what needs me today?" error={noWords} onChange={(event) => setWhat(event.target.value)} />
        ) : working ? (
          <TextField multiline label="What to do" value={what} disabled={busy} placeholder="Update minor versions, run the tests, and open a PR if they pass." error={noWords} onChange={(event) => setWhat(event.target.value)} />
        ) : (
          <TextField label="Remind me to" error={noWords} value={what} disabled={busy} autoComplete="off" onChange={(event) => setWhat(event.target.value)} />
        )}
        <FilterChipGroup
          type="single"
          label="Time of day"
          value={periodOf(when) ?? ""}
          onValueChange={(value) => {
            const period = PERIODS.find((p) => p.value === value);
            if (period) setWhen(atPeriod(when, period.hour));
          }}
        >
          {PERIODS.map((p) => (
            <FilterChip key={p.value} value={p.value} disabled={busy}>
              {p.label}
            </FilterChip>
          ))}
        </FilterChipGroup>
        <div className="grid grid-cols-2 gap-4">
          <TextField label="When" type="datetime-local" value={when} disabled={busy} invalid={past || noTime} error={past ? "Pick a time that's still ahead." : noTime ? "Pick a day and a time." : undefined} onChange={(event) => setWhen(event.target.value)} />
          <div className="flex flex-col gap-2">
            <Label htmlFor={repeatId}>Repeat</Label>
            <NativeSelect id={repeatId} value={repeat} disabled={busy} onChange={(event) => setRepeat(event.target.value as Repeat)}>
              {REPEATS.map((r) => (
                <NativeSelectOption key={r.value} value={r.value}>
                  {r.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        </div>
        {working && (factories.length > 0 || factoryId) && (
          <div className="flex flex-col gap-2">
            <Label htmlFor={factoryFieldId}>Done by</Label>
            <NativeSelect id={factoryFieldId} value={factoryId} disabled={busy} onChange={(event) => setFactoryId(event.target.value)}>
              <NativeSelectOption value="">One agent</NativeSelectOption>
              {factories.map((it) => (
                <NativeSelectOption key={it.id} value={it.id}>
                  {it.name}
                </NativeSelectOption>
              ))}
              {factoryId && !factory && <NativeSelectOption value={factoryId}>A removed factory</NativeSelectOption>}
            </NativeSelect>
          </div>
        )}
        {working && !factoryId && (
          <div className="grid grid-cols-2 gap-4">
            <RepoPicker value={repo} project={project} disabled={busy} helper={repo ? undefined : NO_REPO_HELP} onChange={(next) => setRepo(next?.remote ?? "")} />
            <TextField label="Spend up to, per run" value={cap} disabled={busy} inputMode="decimal" leading="$" invalid={badCap} error={badCap ? "$0 to $10." : undefined} onChange={(event) => setCap(event.target.value)} />
          </div>
        )}
        <p aria-live="polite" className="type-body text-muted-foreground">
          {summary}
          {projectName && <span className="block type-caption">{`It runs in ${projectName}.`}</span>}
          {working && !editing && <span className="block type-caption">The first run waits for your OK, since it spends money and may change a repo.</span>}
        </p>
        {problem && (
          <p role="alert" className="type-caption text-critical-text">
            {problem}
          </p>
        )}
      </form>
      {editing && (
        <section aria-label="Runs" className="flex flex-col pt-6">
          <SectionHeader title="Runs" level={3} />
          {runs === null ? null : runs.length === 0 ? (
            <p className="type-body text-muted-foreground">No runs yet.</p>
          ) : (
            <div role="list" aria-label="Runs">
              {runs.map((run) => (
                <ListRow
                  key={run.id}
                  role="listitem"
                  size="compact"
                  metaStyle="plain"
                  statusMark={{ icon: RUN_WORDS[run.outcome].icon, label: RUN_WORDS[run.outcome].words, tone: run.outcome === "failed" ? "critical" : "neutral" }}
                  title={RUN_WORDS[run.outcome].words}
                  meta={run.outcome === "failed" ? run.message : undefined}
                  status={<When at={run.at} />}
                  href={run.taskId ? `/tasks/${run.taskId}` : run.sessionId ? `/c/${run.sessionId}` : undefined}
                />
              ))}
            </div>
          )}
        </section>
      )}
      {editing && (
        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title={`Delete ${editing.title}?`}
          description="It stops running. What its runs made stays."
          confirmLabel="Delete"
          confirmIcon="trash-can"
          tone="destructive"
          onConfirm={async () => {
            await api.deleteAutomation(editing.id);
            onDeleted?.(editing.id);
            onOpenChange(false);
          }}
        />
      )}
    </AdaptiveDialog>
  );
}
