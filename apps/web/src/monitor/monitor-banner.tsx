import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Banner, Button, Icon, Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMain, ItemMedia, ItemTitle, Sheet, SheetContent, SheetHeader, SheetTitle } from "@unicron/ui";
import { MonitorAttention, type MonitorFlag, type MonitorPaused } from "@warpcore/contracts";
import { ago, count, meta } from "../shell/format";
import { taskPath } from "../chat/route";
import { navigate } from "../shell/navigation";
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
      {opened && <Icon name="checkmark--outline" />}
      Triage
    </Button>
  );
}

function PausedRow({ paused, opened, onOpen }: { paused: MonitorPaused; opened: boolean; onOpen: () => void }) {
  return (
    <div data-paused={paused.taskId}>
      <Item size="xs">
        <ItemMain onClick={onOpen}>
          <ItemMedia>
            <span className="inline-flex text-warning" role="img" aria-label="Paused">
              <Icon name="pause--outline" />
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
    <div data-flag={flag.issueId} data-severity={flag.severity}>
      <Item size="xs">
        <ItemMedia>
          <span className={urgent ? "inline-flex text-destructive" : "inline-flex text-muted-foreground"} role="img" aria-label={urgent ? "Urgent" : "Next review"}>
            <Icon name={urgent ? "important" : "flag"} />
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
                    navigate(taskPath(paused.taskId));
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

type Monitor = {
  /** The banner has something to say, and the person hasn't put this lot away. */
  show: boolean;
  seen: MonitorAttention | null;
  dismiss: () => void;
  review: () => void;
};

const MonitorContext = createContext<Monitor | null>(null);

/**
 * w6-03: the plan's "a banner appears in every open surface session" when the monitor pauses or flags
 * something. It looks every 30 s and holds what it saw above every section, so going from one place
 * to another never brings back a banner the person put away, and the sheet behind it opens anywhere.
 * Not now lasts until something new turns up.
 */
export function MonitorProvider({ children }: { children: ReactNode }) {
  const [seen, setSeen] = useState<MonitorAttention | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const look = useCallback(() => {
    // Quiet when it fails: offline is normal, and the next look will do.
    loadAttention().then(setSeen, () => undefined);
  }, []);
  usePolling(look, LOOK_MS);

  const key = seen ? keyOf(seen) : "";
  const some = seen !== null && seen.paused.length + seen.flagged.length > 0;
  const value = useMemo<Monitor>(
    () => ({ show: some && dismissed !== key, seen, dismiss: () => setDismissed(key), review: () => setOpen(true) }),
    [dismissed, key, seen, some],
  );
  return (
    <MonitorContext.Provider value={value}>
      {children}
      {seen && some && <MonitorSheet seen={seen} open={open} onOpenChange={setOpen} />}
    </MonitorContext.Provider>
  );
}

/** Whether the monitor's banner has something to say now (the shell shows one banner at a time). */
export function useMonitorShowing(): boolean {
  return useContext(MonitorContext)?.show ?? false;
}

/**
 * The Tasks page head's way into the monitor (Warpcore U-05's entry): how many things it paused or
 * flagged, and what opens its list. Null while there's nothing, so the entry shows only then, and
 * still shows after the banner was put away.
 */
export function useMonitorEntry(): { count: number; review: () => void } | null {
  const monitor = useContext(MonitorContext);
  const seen = monitor?.seen;
  const n = seen ? seen.paused.length + seen.flagged.length : 0;
  return monitor && n > 0 ? { count: n, review: monitor.review } : null;
}

/**
 * The monitor's banner (Warpcore U-04, channel 5): a shield, "Monitor", and counts, not sentences;
 * the detail is one press away (Review), and the rest is in logs. Warning when anything is paused or
 * urgent, info otherwise. Compact on a short screen. Under a `MonitorProvider`.
 */
export function MonitorNotice({ compact = false }: { compact?: boolean }) {
  const monitor = useContext(MonitorContext);
  if (!monitor?.show || !monitor.seen) return null;
  const { seen } = monitor;
  const paused = seen.paused.length;
  const urgent = seen.flagged.filter((f) => f.severity === "urgent").length;
  const flagged = seen.flagged.length;
  return (
    <Banner
      data-monitor-banner=""
      tone={paused + urgent > 0 ? "warning" : "info"}
      size={compact ? "compact" : "default"}
      icon="security"
      title="Monitor"
      body={meta(paused > 0 && `${count(paused)} paused`, flagged > 0 && `${count(flagged)} flagged`)}
      action={
        <Button variant="secondary" size="sm" onClick={monitor.review}>
          Review
        </Button>
      }
      onDismiss={monitor.dismiss}
      dismissLabel="Not now"
    />
  );
}
