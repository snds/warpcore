import { useEffect, useId, useState } from "react";
import {
  Button,
  CodeBlock,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FieldRow,
  FieldRowAction,
  Icon,
  LogRow,
  NativeSelect,
  NativeSelectOption,
  SectionHeader,
  ToggleRow,
  useAppFrame,
} from "@unicron/ui";
import type { UpdateCommandReason, UpdateMode, UpdateRecord, UpdateStatus } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { meta } from "../shell/format";
import { useClaimPrimary } from "../shell/primary";

/** The helper's steps, in a word or two each. */
const STEPS: Record<string, string> = {
  request: "Starting",
  pull: "Downloading",
  check: "Checking images",
  before: "Backing up",
  tag: "Restarting",
  recreate: "Restarting",
  after: "Health check",
  build: "Building",
};

/** How often to look while the server updates or restarts. */
const WAIT_MS = 3_000;

/** Where the server's setup help lives: the help docs, not this row. */
const HELP = "https://github.com/snds/warpcore/blob/main/deploy/updates.md";
const SETUP_HELP = `${HELP}#turn-it-on-sean`;
const BY_HAND_HELP = `${HELP}#when-an-update-needs-a-step-on-the-server`;

/** States that last through a restart: the page keeps looking until they end. */
const BUSY = new Set<UpdateStatus["state"]>(["updating", "reloading", "waiting", "rolling_back"]);

/** Where the server stands, in one line by state (Warpcore U-25). */
export function statusLine(status: UpdateStatus): string {
  if (status.state === "updating") return meta("Updating", STEPS[status.step ?? ""] ?? status.step ?? "Restarting");
  if (status.state === "reloading") return "Restarting";
  if (status.state === "waiting") return `Waiting for ${status.blockers.map((b) => b.title).join(", ") || "running work"}`;
  if (status.state === "rolling_back") return "Rolling back";
  if (status.state === "rolled_back") return status.error ?? "Rolled back";
  if (!status.enabled) return status.off ?? "Updates are off.";
  switch (status.state) {
    case "checking":
      return "Checking";
    case "up_to_date":
      return "Up to date";
    case "available":
      if (status.serviceApp?.host) return status.serviceApp.host.database ? `${status.offered} changes the database, so it waits for you` : `${status.offered} available`;
      if (status.serviceApp) return status.serviceApp.downloaded ? `${status.offered} downloaded, ready to install` : `${status.offered} downloading`;
      return `${status.offered} available`;
    case "failed":
      return status.error ?? "Couldn't check.";
    default:
      return "Not checked yet";
  }
}

/**
 * An update this page can't install: why, in a few words, the help that fixes it, and the command
 * behind a disclosure, wrapped so it reads whole on a phone.
 */
function ManualUpdate({ command, reason }: { command: string; reason: UpdateCommandReason }) {
  const [shown, setShown] = useState(false);
  const byHand = reason === "by-hand";
  return (
    <div className="flex flex-col gap-2 pt-4">
      <p className="type-caption flex min-w-0 flex-wrap items-baseline gap-x-2 text-text-secondary">
        <span>{byHand ? "This update needs a step on the server" : "This server needs a one-time setup first"}</span>
        <a href={byHand ? BY_HAND_HELP : SETUP_HELP} target="_blank" rel="noreferrer noopener" className="text-primary-text underline-offset-4 hover:underline">
          {byHand ? "What to do" : "How to set up"}
        </a>
      </p>
      <Collapsible open={shown} onOpenChange={setShown}>
        <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
          <Icon name={shown ? "chevron--up" : "chevron--down"} data-icon="inline-start" />
          {shown ? "Hide the command" : "Show the command"}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="pt-2">
            <CodeBlock code={command} label="Run on the server" language="shell" copyLabel="Copy command" wrap />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

/** When an update started, as a log writes it: `Nov 9 03:15`. */
const when = (at: string) => {
  const d = new Date(at);
  // This device's clock, not UTC (audit G20).
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
};

/** Each recent update, how it ended, and the backup to restore to go back past it. */
function History({ records }: { records: UpdateRecord[] }) {
  return (
    <div className="pt-6">
      <SectionHeader title="Recent" level={4} />
      <ol aria-label="Recent updates" className="flex flex-col rounded-xl bg-surface-sunken px-4 py-2">
        {records.slice(0, 3).map((r) => (
          <LogRow key={`${r.version}-${r.at}`} render={<li />} time={when(r.at)} dateTime={r.at}>
            {meta(
              r.kind === "rollback" ? `rolled back to ${r.version}` : r.version,
              r.automatic && "automatically",
              !r.ok && (r.kind ? r.error : `stopped at ${STEPS[r.failedStep ?? ""]?.toLowerCase() ?? "start"}: ${r.error}`),
              r.ok && r.selfTest?.ok === false && "self-test failed",
              r.backup && `backup ${r.backup}`,
            )}
          </LogRow>
        ))}
      </ol>
    </div>
  );
}

/** The hours a window can start or end on, server time. */
const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);

/**
 * When the service app installs a downloaded update: the person's choice, in plain words. By hand is the
 * default. A window is in the server's own time; either automatic choice still waits for tasks holding a VM.
 */
function WhenToInstall({ mode, host, disabled, onChange }: { mode: UpdateMode; host: boolean; disabled: boolean; onChange: (mode: UpdateMode) => void }) {
  const modeId = useId();
  const fromId = useId();
  const toId = useId();
  const span = mode.mode === "window" ? mode : { mode: "window" as const, from: "03:00", to: "05:00" };
  return (
    <div className="pt-6">
      <SectionHeader title="Install updates" level={4} />
      <div className="flex flex-col gap-1">
        <label htmlFor={modeId} className="type-ui">
          Install updates
        </label>
        {/* A native select: the page's one choice of three, and nothing new in the bundle for it. */}
        <NativeSelect
          id={modeId}
          value={mode.mode}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value === "window" ? span : e.target.value === "nothing_lost" ? { mode: "nothing_lost" } : { mode: "manual" })}
        >
          <NativeSelectOption value="manual">When I choose</NativeSelectOption>
          <NativeSelectOption value="window">Automatically, overnight</NativeSelectOption>
          <NativeSelectOption value="nothing_lost">Automatically, when nothing would be lost</NativeSelectOption>
        </NativeSelect>
        {/* A server that updates itself downloads nothing ahead, and its choices say the rest. */}
        {!host && (
          <p className="type-caption text-text-secondary">
            {mode.mode === "manual"
              ? "Each update downloads ahead of time; it goes in when you press Restart to update."
              : mode.mode === "window"
                ? "Between the times below, server time, when nothing is running."
                : "As soon as it's downloaded and nothing is running."}
          </p>
        )}
      </div>
      {mode.mode === "window" && (
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <label htmlFor={fromId} className="type-caption text-text-secondary">
            From
          </label>
          <NativeSelect id={fromId} size="sm" value={span.from} disabled={disabled} onChange={(e) => onChange({ ...span, from: e.target.value })}>
            {HOURS.map((h) => (
              <NativeSelectOption key={h} value={h}>
                {h}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <label htmlFor={toId} className="type-caption text-text-secondary">
            to
          </label>
          <NativeSelect id={toId} size="sm" value={span.to} disabled={disabled} onChange={(e) => onChange({ ...span, to: e.target.value })}>
            {HOURS.map((h) => (
              <NativeSelectOption key={h} value={h}>
                {h}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      )}
    </div>
  );
}

/**
 * D12: the server's own updates, for its owners. Nothing renders for anyone else: the API answers them
 * 404. One button, in one place, follows the state: Check for updates, then Update once a newer build is
 * ready and the restart helper can install it; the page waits through the restart. Without the helper,
 * or for a build that changes files no image carries, it says so in a line, links the help, and keeps
 * the command behind "Show the command".
 */
export function ServerUpdates({ onVersion }: { onVersion?: (version: string | null) => void }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Set from the click until the server is back. */
  const [waiting, setWaiting] = useState<"update" | "reload" | "rollback" | null>(null);
  const lineId = useId();
  const reasonId = useId();
  const { phone } = useAppFrame();
  const show = (next: UpdateStatus) => {
    setStatus(next);
    onVersion?.(next.version);
  };

  useEffect(() => {
    api.updates().then((next) => {
      show(next);
      // Opened mid-update: follow it too.
      if (BUSY.has(next.state)) setWaiting(next.state === "reloading" ? "reload" : next.state === "rolling_back" ? "rollback" : "update");
    }, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Through the restart: the API goes away and comes back. Errors meanwhile are expected, so they're ignored.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      api.updates().then((next) => {
        show(next);
        if (BUSY.has(next.state)) return;
        setWaiting(null);
        const ended = next.history[0];
        // Back on the new build (or the kept one): load its page too, unless there's something to read first.
        if (waiting === "reload" ? !next.error : ended?.ok && ended.selfTest?.ok !== false) window.location.reload();
      }, () => {});
    }, WAIT_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  // The server's own updater looks when asked, which takes it a few seconds: wait for what it finds.
  const looking = !!status?.serviceApp?.host && status.state === "checking" && waiting === null;
  useEffect(() => {
    if (!looking) return;
    const timer = setInterval(() => void api.updates().then(show, () => {}), WAIT_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looking]);

  // Update to … is About's one solid action while the server offers one.
  useClaimPrimary((status?.install?.kind === "helper" || status?.install?.kind === "service-app") && !!status.offered);

  if (!status) return null;

  const act = async (run: () => Promise<UpdateStatus>, then?: "update" | "reload" | "rollback") => {
    setError(null);
    try {
      show(await run());
      if (then) setWaiting(then);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");
    }
  };

  const busy = waiting !== null || BUSY.has(status.state);
  const serviceApp = status.serviceApp ?? null;
  const blocked = status.blockers.length > 0;
  const checking = status.state === "checking";
  const install = status.install;
  // The one primary action: Update once the helper can take the offer.
  const canUpdate = (install?.kind === "helper" || install?.kind === "service-app") && !!status.offered;
  const canRollBack = !!serviceApp?.previous;
  const check = () => void act(() => (setStatus({ ...status, state: "checking" }), api.checkUpdates()));
  const failed = status.state === "failed" && status.enabled;
  const reason = blocked && !busy ? `Waits for ${status.blockers.map((b) => b.title).join(", ")}` : null;

  return (
    <div>
      <SectionHeader title="Server" level={3} />
      <FieldRow
        size={phone ? "stacked" : "default"}
        label="Version"
        description={
          <span id={lineId} role="status" className={failed ? "text-critical-text" : undefined}>
            {statusLine(status)}
          </span>
        }
        action={
          <FieldRowAction loading={checking} disabled={!status.enabled || busy || checking} focusableWhenDisabled aria-describedby={lineId} onClick={check}>
            Check for updates
          </FieldRowAction>
        }
      >
        {status.version ?? "Development build"}
      </FieldRow>
      {(canUpdate || status.state === "updating" || status.canReload || canRollBack) && (
        <div className="flex flex-col gap-2 pt-4">
          <div className="flex flex-wrap gap-2">
            {(canUpdate || status.state === "updating") && (
              <Button
                loading={status.state === "updating" || status.state === "waiting"}
                // The service app waits for tasks holding a VM by itself, and names them.
                disabled={busy || (blocked && !serviceApp)}
                focusableWhenDisabled
                aria-describedby={reason ? reasonId : undefined}
                onClick={() => void act(() => api.updateServer(), "update")}
              >
                {serviceApp?.host ? "Update now" : serviceApp ? "Restart to update" : status.offered ? `Update to ${status.offered}` : "Update"}
              </Button>
            )}
            {canRollBack && (
              <Button variant="secondary" loading={status.state === "rolling_back"} disabled={busy} focusableWhenDisabled onClick={() => void act(() => api.rollBackServer(), "rollback")}>
                {`Roll back to ${serviceApp?.previous}`}
              </Button>
            )}
            {status.canReload && (
              <Button variant="secondary" loading={status.state === "reloading"} disabled={busy || blocked} focusableWhenDisabled aria-describedby={reason ? reasonId : undefined} onClick={() => void act(() => api.reloadServer(), "reload")}>
                Reload server
              </Button>
            )}
          </div>
          {reason && (
            <p id={reasonId} className="type-caption text-text-secondary wrap-anywhere">
              {reason}
            </p>
          )}
        </div>
      )}
      {install?.kind === "command" && status.offered && !busy && <ManualUpdate command={install.command} reason={install.reason ?? (status.byHand ? "by-hand" : "no-helper")} />}
      {error && (
        <p role="alert" className="type-caption pt-2 text-critical-text">
          {error}
        </p>
      )}
      <div className="pt-4">
        <ToggleRow
          label="Check for updates automatically"
          description={serviceApp?.host ? undefined : "When the server starts, and every 6 hours."}
          checked={status.autoCheck}
          disabled={!status.enabled}
          onCheckedChange={(on: boolean) => void act(() => api.setUpdateAutoCheck(on))}
        />
      </div>
      {serviceApp && <WhenToInstall mode={serviceApp.mode} host={!!serviceApp.host} disabled={!status.enabled || busy} onChange={(mode) => void act(() => api.setUpdateMode(mode))} />}
      {status.history.length > 0 && <History records={status.history} />}
    </div>
  );
}
