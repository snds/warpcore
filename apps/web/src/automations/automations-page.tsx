import { useCallback, useEffect, useState } from "react";
import { AppFrameColumn, AppFramePageHead, Button, EmptyState, FilterChip, FilterChipGroup, FloatButton, IconButton, ListRow, Skeleton, Switch, useAppFrame } from "@unicron/ui";
import { useSectionRefresh } from "../shell/refresh";
import { NEEDS_APPROVAL, type Automation, type AutomationKind } from "@warpcore/contracts";
import { api } from "../chat/api";
import { sessionPath, taskPath } from "../chat/route";
import { meta } from "../shell/format";
import { navigate } from "../shell/navigation";
import { ShellNotices } from "../shell/notices";
import { wordsFor } from "../tasks/task-block";
import { NewAutomation } from "./new-automation";
import { KIND_WORDS, nextWords, scheduleWords } from "./words";
import { PageAction } from "../shell/page-action";

type Filter = "all" | AutomationKind | "paused";

const FAILED = "Automations couldn't be loaded.";

export function AutomationRow({ automation, onChange, onProblem, onOpen }: { automation: Automation; onChange: (next: Automation) => void; onProblem: (words: string) => void; onOpen?: () => void }) {
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<Automation>) => {
    setBusy(true);
    try {
      onChange(await work());
    } catch (err) {
      onProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  // Run now opens what the run made (pi-desktop: Run now opens its history): the task, or the check-in's chat.
  // A reminder's run is the notice itself, so the row stays.
  const runNow = () =>
    act(async () => {
      const { automation: next, run } = await api.runAutomation(automation.id);
      const place = run.taskId ? taskPath(run.taskId) : run.sessionId ? sessionPath(run.sessionId) : null;
      if (place) navigate(place);
      return next;
    });
  // Runs that spend money or change a repo wait for the person's OK; Approve gives it and runs once now.
  const needsOk = NEEDS_APPROVAL.includes(automation.kind) && !automation.approved;
  return (
    <ListRow
      render={<li />}
      data-automation={automation.id}
      data-enabled={automation.enabled}
      title={automation.title}
      // Opening one edits it, with its runs and Delete (audit G8).
      onClick={onOpen}
      meta={meta(KIND_WORDS[automation.kind], scheduleWords(automation.schedule))}
      // A failed last run shows on the row, so it isn't lost (audit G8).
      statusMark={automation.lastOutcome === "failed" ? { icon: "warning--alt", label: "Last run failed", tone: "critical" } : undefined}
      status={needsOk ? "Needs your OK" : nextWords(automation)}
      action={
        <span className="flex items-center gap-3">
          {needsOk ? (
            <Button size="sm" loading={busy} aria-label={`Approve ${automation.title}`} onClick={() => void act(async () => (await api.approveAutomation(automation.id)).automation)}>
              Approve
            </Button>
          ) : (
            <IconButton size="icon-sm" icon="play" label={`Run ${automation.title} now`} disabled={busy} onClick={() => void runNow()} />
          )}
          <Switch
            checked={automation.enabled}
            disabled={busy}
            aria-label={`${automation.title}: ${automation.enabled ? "on" : "off"}`}
            onCheckedChange={(enabled) => void act(() => api.updateAutomation(automation.id, { enabled }))}
          />
        </span>
      }
    />
  );
}

/**
 * Automations (TH.6): the small jobs that run on a schedule. Type chips filter the list; each row says what it does
 * and when it runs next, with Run now and its on/off switch at the far right. New automation opens the dialog.
 */
/** The last list read, kept between visits so coming back draws it at once while it reads again (Sean, 2026-11-29: the page flashed its skeleton on every visit). */
let lastList: Automation[] | null = null;
/** Drops the kept list, so a test starts from a first visit. */
export const forgetLastAutomations = () => {
  lastList = null;
};

export function AutomationsPage() {
  const { phone } = useAppFrame();
  const [list, setList] = useState<Automation[] | null>(lastList);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [making, setMaking] = useState(false);
  const [editing, setEditing] = useState<Automation | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    return api.automations().then(setList, () => setFailed(true));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    lastList = list;
  }, [list]);
  // Pull to refresh on a phone, as every list has (audit G13).
  const refresh = useSectionRefresh(load);

  const replace = (next: Automation) => setList((rows) => rows?.map((a) => (a.id === next.id ? next : a)) ?? [next]);
  const shown = (list ?? []).filter((a) => (filter === "all" ? true : filter === "paused" ? !a.enabled : a.kind === filter));
  const kinds = (Object.keys(KIND_WORDS) as AutomationKind[]).filter((k) => list?.some((a) => a.kind === k));

  const head = (
    <AppFramePageHead
      bar
      // A phone draws "md" at its tab-title size, New automation on the same line. The title names the page,
      // so the overline only counts (phone QA, 2026-11-27: the word stood three times on an empty page).
      size={phone ? "md" : "lg"}
      overline={list && list.length > 0 ? `${list.length} ${list.length === 1 ? "automation" : "automations"}` : undefined}
      title="Automations"
      actions={<PageAction phone={phone} icon="add" label="New automation" primary onClick={() => setMaking(true)} />}
    />
  );

  return (
    <AppFrameColumn aria-label="Automations" list={!phone} onRefresh={refresh.onRefresh}>
      <ShellNotices />
      {head}
      {list === null && failed ? (
        <EmptyState tone="critical" title={FAILED} body="Check your connection and try again." actionLabel="Try again" onAction={() => void load()} />
      ) : list === null ? (
        <div className="flex flex-col" aria-busy aria-label="Loading automations">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      ) : list.length === 0 ? (
        // Centred with its icon, the action primary (page review, Automations: the empty list screen).
        <EmptyState size="sm" align="centred" icon="timer" title="Nothing scheduled yet" body="Reminders and other small jobs that run on a schedule show here." actionLabel="New automation" actionIcon="add" onAction={() => setMaking(true)} />
      ) : (
        <div className="flex flex-col gap-4 pb-6">
          <FilterChipGroup overflow label="Filter automations" value={filter} onValueChange={(value) => setFilter(value as Filter)}>
            <FilterChip value="all">
              All
            </FilterChip>
            {kinds.map((k) => (
              <FilterChip key={k} value={k}>
                {KIND_WORDS[k]}
              </FilterChip>
            ))}
            {list.some((a) => !a.enabled) && <FilterChip value="paused">Paused</FilterChip>}
          </FilterChipGroup>
          {problem && (
            <p role="alert" className="type-caption text-critical-text">
              {problem}
            </p>
          )}
          <ul aria-label="Automations">
            {shown.map((a) => (
              <AutomationRow
                key={a.id}
                automation={a}
                onChange={(next) => {
                  setProblem(null);
                  replace(next);
                }}
                onProblem={setProblem}
                onOpen={() => setEditing(a)}
              />
            ))}
          </ul>
        </div>
      )}
      <NewAutomation open={making} onOpenChange={setMaking} onMade={(made) => setList((rows) => [...(rows ?? []), made])} />
      <NewAutomation
        open={editing !== null}
        editing={editing}
        onOpenChange={(open) => !open && setEditing(null)}
        onMade={replace}
        onDeleted={(id) => setList((rows) => rows?.filter((a) => a.id !== id) ?? rows)}
      />
    </AppFrameColumn>
  );
}

