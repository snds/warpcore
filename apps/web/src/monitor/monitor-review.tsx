import { useState } from "react";
import { AdaptiveDialog, Badge, Button, DropdownMenuItem, EmptyState, Icon, ListRow, SectionHeader, useAdaptiveSheet } from "@unicron/ui";
import type { MonitorAttention, MonitorFlag, MonitorPaused } from "@warpcore/contracts";
import { taskPath } from "../chat/route";
import { count, meta } from "../shell/format";
import { metaLine, When } from "../shell/when";
import { navigate } from "../shell/navigation";

/** Opens the triage session in Claude Desktop, prompt filled in and not sent, and tells the monitor. */
export function openTriage(issueId: string, link: string) {
  void fetch(`/api/monitor/issues/${encodeURIComponent(issueId)}/triage/opened`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
  window.location.assign(link);
}

/** "Triage BND-001", and ", opened" once its session was opened. */
export const triageName = (code: string, opened: boolean) => `Triage ${code}${opened ? ", opened" : ""}`;

const sessionsWords = (n: number) => (n === 1 ? "1 session" : `${n} sessions`);
const severityWord = (flag: MonitorFlag) => (flag.severity === "urgent" ? "Urgent" : "Next review");

/** `Monitor // 02 paused // 01 flagged`: a list left empty is left out. */
export const reviewOverline = (seen: MonitorAttention) =>
  meta("Monitor", seen.paused.length > 0 && `${count(seen.paused.length)} paused`, seen.flagged.length > 0 && `${count(seen.flagged.length)} flagged`);

/** A plain render helper, not a component, so the Button stays Unicron's own rather than a look-alike. */
function triageButton(code: string, opened: boolean, onPress: () => void) {
  return (
    <Button variant="secondary" size="sm" aria-label={triageName(code, opened)} onClick={onPress}>
      {opened && <Icon name="checkmark" data-icon="inline-start" />}
      Triage
    </Button>
  );
}

/**
 * The monitor's review (Warpcore U-05): what the session monitor paused and what it flagged, each
 * with its triage session. A review-size dialog; a full-height sheet on a phone, where Triage and
 * Open task are in each row's menu. A paused row opens its task. No primary: Triage leaves the app.
 * The Monitor banner's Review and the Tasks page head's `Monitor // 03` open it.
 */
export function MonitorReview({ seen, open, onOpenChange }: { seen: MonitorAttention; open: boolean; onOpenChange: (open: boolean) => void }) {
  const sheet = useAdaptiveSheet();
  // Pressed here, before the next look says so.
  const [pressed, setPressed] = useState<ReadonlySet<string>>(new Set());
  const opened = new Set([...seen.flagged.filter((f) => f.triageOpenedAt !== null).map((f) => f.issueId), ...pressed]);

  const triage = (issueId: string, link: string) => {
    setPressed((now) => new Set(now).add(issueId));
    openTriage(issueId, link);
  };
  const openTask = (paused: MonitorPaused) => {
    onOpenChange(false);
    navigate(taskPath(paused.taskId));
  };

  const pausedRow = (paused: MonitorPaused) => {
    const done = opened.has(paused.issueId);
    return (
      <ListRow
        key={`${paused.taskId}:${paused.issueId}`}
        render={<li />}
        data-paused={paused.taskId}
        title={paused.title}
        meta={meta(paused.code, paused.issueId)}
        onClick={() => openTask(paused)}
        action={sheet ? undefined : triageButton(paused.code, done, () => triage(paused.issueId, paused.triage))}
        menu={
          sheet ? (
            <>
              <DropdownMenuItem aria-label={triageName(paused.code, done)} onClick={() => triage(paused.issueId, paused.triage)}>
                <Icon name={done ? "checkmark" : "launch"} />
                Triage
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => openTask(paused)}>
                <Icon name="arrow--right" />
                Open task
              </DropdownMenuItem>
            </>
          ) : undefined
        }
      />
    );
  };

  const flaggedRow = (flag: MonitorFlag) => {
    const done = opened.has(flag.issueId);
    const urgent = flag.severity === "urgent";
    return (
      <ListRow
        key={flag.issueId}
        render={<li />}
        data-flag={flag.issueId}
        data-severity={flag.severity}
        title={flag.title}
        meta={metaLine(flag.code, sheet && severityWord(flag).toLowerCase(), sessionsWords(flag.sessions), <When at={flag.lastSeen} />)}
        badge={sheet ? undefined : <Badge tone={urgent ? "critical" : "neutral"}>{severityWord(flag)}</Badge>}
        action={sheet ? undefined : triageButton(flag.code, done, () => triage(flag.issueId, flag.triage))}
        menu={
          sheet ? (
            <DropdownMenuItem aria-label={triageName(flag.code, done)} onClick={() => triage(flag.issueId, flag.triage)}>
              <Icon name={done ? "checkmark" : "launch"} />
              Triage
            </DropdownMenuItem>
          ) : undefined
        }
      />
    );
  };

  const empty = seen.paused.length + seen.flagged.length === 0;
  return (
    <AdaptiveDialog open={open} onOpenChange={onOpenChange} size="review" height="full" overline={empty ? undefined : reviewOverline(seen)} title="Monitor">
      {empty ? (
        <EmptyState overline="Monitor // 000" title="Nothing held." />
      ) : (
        <div className="flex flex-col gap-6" data-monitor-review="">
          {seen.paused.length > 0 && (
            <section aria-label="Paused" className="flex flex-col">
              <SectionHeader title="Paused" count={seen.paused.length} level={3} />
              <ul aria-label="Paused">{seen.paused.map(pausedRow)}</ul>
            </section>
          )}
          {seen.flagged.length > 0 && (
            <section aria-label="Flagged" className="flex flex-col">
              <SectionHeader title="Flagged" count={seen.flagged.length} level={3} />
              <ul aria-label="Flagged">{seen.flagged.map(flaggedRow)}</ul>
            </section>
          )}
          <p className="type-meta text-muted-foreground">Triage opens Claude Desktop, with the prompt filled in.</p>
        </div>
      )}
    </AdaptiveDialog>
  );
}
