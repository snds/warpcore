import { useCallback, useState } from "react";
import { Badge, Button, Icon, Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMain, ItemMedia, ItemTitle, Sheet, SheetContent, SheetHeader, SheetTitle } from "@unicron/ui";
import { MonitorAttention, type MonitorFlag, type MonitorPaused } from "@warpcore/contracts";
import { ago } from "../chat/list-row";
import { useConversationPanel } from "../shell/list-panel";
import { usePolling } from "../tasks/tasks-state";

/** Often enough that a pause shows on every open device within a minute. */
const LOOK_MS = 30_000;

async function loadAttention(): Promise<MonitorAttention | null> {
  const response = await fetch("/api/monitor/attention");
  // No monitor on this server, or signed out: no banner.
  if (!response.ok) return null;
  return MonitorAttention.parse(await response.json());
}

/** Opens the triage session in Claude Desktop, prompt filled in and not sent, and tells the monitor. */
export function openTriage(issueId: string, link: string) {
  void fetch(`/api/monitor/issues/${encodeURIComponent(issueId)}/triage/opened`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
  window.location.assign(link);
}

/** What the banner is about, so "Not now" lasts until something new turns up. */
const keyOf = (seen: MonitorAttention) => [...seen.paused.map((p) => `${p.taskId}:${p.issueId}`), ...seen.flagged.map((f) => f.issueId)].sort().join();

function Code({ code, id }: { code: string; id: string }) {
  return (
    <span className="shrink-0 rounded border px-1 font-mono text-xs text-muted-foreground" title={id}>
      {code}
    </span>
  );
}

/** A plain render helper, so the Button stays Unicron's own rather than a look-alike. */
function triageButton(issueId: string, link: string, opened: boolean) {
  return (
    <Button size="sm" variant="outline" onClick={() => openTriage(issueId, link)} aria-label={opened ? "Triage, opened" : "Triage"}>
      {opened && <Icon name="check_circle" />}
      Triage
    </Button>
  );
}

function PausedRow({ paused, opened, onOpen }: { paused: MonitorPaused; opened: boolean; onOpen: () => void }) {
  return (
    <div role="listitem" data-paused={paused.taskId}>
      <Item size="xs">
        <ItemMain onClick={onOpen}>
          <ItemMedia>
            <span className="inline-flex text-warning" role="img" aria-label="Paused">
              <Icon name="pause_circle" />
            </span>
          </ItemMedia>
          <div className="min-w-0 flex-1">
            <ItemContent>
              <ItemTitle>
                <Code code={paused.code} id={paused.issueId} />
                <span className="line-clamp-1 wrap-anywhere">{paused.title}</span>
              </ItemTitle>
            </ItemContent>
          </div>
        </ItemMain>
        <ItemActions>
          {triageButton(paused.issueId, paused.triage, opened)}
        </ItemActions>
      </Item>
    </div>
  );
}

function FlagRow({ flag }: { flag: MonitorFlag }) {
  const urgent = flag.severity === "urgent";
  return (
    <div role="listitem" data-flag={flag.issueId} data-severity={flag.severity}>
      <Item size="xs">
        <ItemMedia>
          <span className={urgent ? "inline-flex text-destructive" : "inline-flex text-muted-foreground"} role="img" aria-label={urgent ? "Urgent" : "Next review"}>
            <Icon name={urgent ? "priority_high" : "flag"} />
          </span>
        </ItemMedia>
        <div className="min-w-0 flex-1">
          <ItemContent>
            <ItemTitle>
              <Code code={flag.code} id={flag.issueId} />
              <span className="line-clamp-1 wrap-anywhere">{flag.title}</span>
            </ItemTitle>
            <ItemDescription>
              {flag.sessions === 1 ? "1 session" : `${flag.sessions} sessions`} · {ago(flag.lastSeen)}
            </ItemDescription>
          </ItemContent>
        </div>
        <ItemActions>
          {triageButton(flag.issueId, flag.triage, flag.triageOpenedAt !== null)}
        </ItemActions>
      </Item>
    </div>
  );
}

/** The sheet behind the banner: paused tasks, then flagged issues, each with its triage session. */
export function MonitorSheet({ seen, open, onOpenChange }: { seen: MonitorAttention; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { showTask } = useConversationPanel();
  const openedFor = new Set(seen.flagged.filter((f) => f.triageOpenedAt !== null).map((f) => f.issueId));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" aria-label="Monitor">
        <SheetHeader>
          <SheetTitle>Monitor</SheetTitle>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-3">
          {seen.paused.length > 0 && (
            <ItemGroup aria-label="Paused">
              {seen.paused.map((paused) => (
                <PausedRow
                  key={`${paused.taskId}:${paused.issueId}`}
                  paused={paused}
                  opened={openedFor.has(paused.issueId)}
                  onOpen={() => {
                    onOpenChange(false);
                    showTask(paused.sessionId, paused.taskId);
                  }}
                />
              ))}
            </ItemGroup>
          )}
          {seen.flagged.length > 0 && (
            <ItemGroup aria-label="Flagged">
              {seen.flagged.map((flag) => (
                <FlagRow key={flag.issueId} flag={flag} />
              ))}
            </ItemGroup>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * w6-03: the plan's "a banner appears in every open surface session" when the monitor pauses or flags
 * something. A shield and counts, not sentences; the detail is one tap away, and the rest is in logs.
 */
export function MonitorBanner() {
  const [seen, setSeen] = useState<MonitorAttention | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const look = useCallback(() => {
    // Quiet when it fails: offline is normal, and the next look will do.
    loadAttention().then(setSeen, () => undefined);
  }, []);
  usePolling(look, LOOK_MS);

  if (!seen) return null;
  const paused = seen.paused.length;
  const urgent = seen.flagged.filter((f) => f.severity === "urgent").length;
  const flagged = seen.flagged.length;
  if (paused + flagged === 0) return null;
  const key = keyOf(seen);
  const hidden = dismissed === key && !open;

  return (
    <>
      {!hidden && (
        <div role="status" data-monitor-banner="" className="flex shrink-0 items-center gap-2 border-b bg-muted px-3 py-1.5 text-sm">
          <span className={paused + urgent > 0 ? "inline-flex text-warning" : "inline-flex text-muted-foreground"} aria-hidden="true">
            <Icon name="gpp_maybe" />
          </span>
          <span className="sr-only">Session monitor:</span>
          {paused > 0 && (
            <Badge variant="destructive" aria-label={`${paused} paused`}>
              <Icon name="pause" />
              {paused}
            </Badge>
          )}
          {flagged > 0 && (
            <Badge variant="secondary" aria-label={`${flagged} flagged`}>
              <Icon name="flag" />
              {flagged}
            </Badge>
          )}
          <span className="min-w-0 flex-1" />
          <Button variant="ghost" size="icon" aria-label="Not now" onClick={() => setDismissed(key)}>
            <Icon name="close" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            Review
          </Button>
        </div>
      )}
      <MonitorSheet seen={seen} open={open} onOpenChange={setOpen} />
    </>
  );
}
