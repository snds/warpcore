import { useEffect, useId, useState } from "react";
import { Button, CodeBlock, Collapsible, CollapsibleContent, CollapsibleTrigger, FieldRow, FieldRowAction, Icon, LogRow, SectionHeader, ToggleRow, useAppFrame } from "@unicron/ui";
import type { UpdateCommandReason, UpdateRecord, UpdateStatus } from "@warpcore/contracts";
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
  after: "Self-test",
};

/** How often to look while the server updates or restarts. */
const WAIT_MS = 3_000;

/** Where the server's setup help lives: the help docs, not this row. */
const HELP = "https://github.com/snds/warpcore/blob/main/deploy/updates.md";
const SETUP_HELP = `${HELP}#turn-it-on-sean`;
const BY_HAND_HELP = `${HELP}#when-an-update-needs-a-step-on-the-server`;

/** Where the server stands, in one line by state (Warpcore U-25). */
export function statusLine(status: UpdateStatus): string {
  if (status.state === "updating") return meta("Updating", STEPS[status.step ?? ""] ?? "Restarting");
  if (status.state === "reloading") return "Restarting";
  if (!status.enabled) return status.off ?? "Updates are off.";
  switch (status.state) {
    case "checking":
      return "Checking";
    case "up_to_date":
      return "Up to date";
    case "available":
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
        <span>{byHand ? "This update needs a step on the server" : "Needs one-time server setup"}</span>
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
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} ${d.toISOString().slice(11, 16)}`;
};

/** Each recent update, how it ended, and the backup to restore to go back past it. */
function History({ records }: { records: UpdateRecord[] }) {
  return (
    <div className="pt-6">
      <SectionHeader title="Recent" level={4} />
      <ol aria-label="Recent updates">
        {records.slice(0, 3).map((r) => (
          <LogRow key={`${r.version}-${r.at}`} render={<li />} time={when(r.at)} dateTime={r.at}>
            {meta(
              r.version,
              !r.ok && `stopped at ${STEPS[r.failedStep ?? ""]?.toLowerCase() ?? "start"}: ${r.error}`,
              r.ok && r.selfTest?.ok === false && "self-test failed",
              r.backup && `backup ${r.backup}`,
            )}
          </LogRow>
        ))}
      </ol>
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
  const [waiting, setWaiting] = useState<"update" | "reload" | null>(null);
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
      if (next.state === "updating" || next.state === "reloading") setWaiting(next.state === "updating" ? "update" : "reload");
    }, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Through the restart: the API goes away and comes back. Errors meanwhile are expected, so they're ignored.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      api.updates().then((next) => {
        show(next);
        if (next.state === "updating" || next.state === "reloading") return;
        setWaiting(null);
        const ended = next.history[0];
        // Back on the new build: load its page too, unless there's something to read first.
        if (waiting === "reload" ? !next.error : ended?.ok && ended.selfTest?.ok !== false) window.location.reload();
      }, () => {});
    }, WAIT_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  // Update to … is About's one solid action while the server offers one.
  useClaimPrimary(status?.install?.kind === "helper" && !!status.offered);

  if (!status) return null;

  const act = async (run: () => Promise<UpdateStatus>, then?: "update" | "reload") => {
    setError(null);
    try {
      show(await run());
      if (then) setWaiting(then);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "That didn't go through. Check your connection and try again.");
    }
  };

  const busy = waiting !== null || status.state === "updating" || status.state === "reloading";
  const blocked = status.blockers.length > 0;
  const checking = status.state === "checking";
  const install = status.install;
  // The one primary action: Update once the helper can take the offer.
  const canUpdate = install?.kind === "helper" && !!status.offered;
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
      {(canUpdate || status.state === "updating" || status.canReload) && (
        <div className="flex flex-col gap-2 pt-4">
          <div className="flex flex-wrap gap-2">
            {(canUpdate || status.state === "updating") && (
              <Button loading={status.state === "updating"} disabled={busy || blocked} focusableWhenDisabled aria-describedby={reason ? reasonId : undefined} onClick={() => void act(() => api.updateServer(), "update")}>
                {status.offered ? `Update to ${status.offered}` : "Update"}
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
          description="When the server starts, and every 6 hours."
          checked={status.autoCheck}
          disabled={!status.enabled}
          onCheckedChange={(on: boolean) => void act(() => api.setUpdateAutoCheck(on))}
        />
      </div>
      {status.history.length > 0 && <History records={status.history} />}
    </div>
  );
}
