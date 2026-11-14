import { useEffect, useId, useState } from "react";
import { Button, Icon, IconButton, InputGroup, InputGroupAddon, InputGroupInput, Label, Spinner, Switch } from "@unicron/ui";
import type { UpdateRecord, UpdateStatus } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";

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

/** One line, with a mark to read at a glance. */
function StatusLine({ status }: { status: UpdateStatus }) {
  const [icon, text, tone] = ((): [React.ReactNode, string, string] => {
    if (status.state === "updating") return [<Spinner />, `Updating · ${STEPS[status.step ?? ""] ?? "Restarting"}`, "text-foreground"];
    if (status.state === "reloading") return [<Spinner />, "Restarting…", "text-foreground"];
    if (!status.enabled) return [<Icon name="error" />, status.off ?? "Updates are off.", "text-muted-foreground"];
    switch (status.state) {
      case "checking":
        return [<Spinner />, "Checking…", "text-muted-foreground"];
      case "up_to_date":
        return [<Icon name="checkmark--outline" />, "Up to date", "text-muted-foreground"];
      case "available":
        return [<Icon name="download" />, `${status.offered} available`, "text-foreground"];
      case "failed":
        return [<Icon name="warning" />, status.error ?? "Couldn't check.", "text-destructive"];
      default:
        return [<Icon name="time" />, "Not checked yet", "text-muted-foreground"];
    }
  })();
  return (
    <p role="status" className={`flex min-w-0 items-center gap-2 text-sm ${tone}`}>
      <span aria-hidden className="flex shrink-0">
        {icon}
      </span>
      <span className="min-w-0 truncate">{text}</span>
    </p>
  );
}

/** What to paste on the server, with a copy button. */
function PasteCommand({ command, byHand }: { command: string; byHand: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard?.writeText(command).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      },
      () => {},
    );
  return (
    <InputGroup>
      <InputGroupInput readOnly aria-label={byHand ? "Update command (pulls the checkout too)" : "Update command"} value={command} onFocus={(e) => e.currentTarget.select()} />
      <InputGroupAddon align="inline-end">
        <IconButton label={copied ? "Copied" : "Copy command"} icon={copied ? "checkmark" : "copy"} size="icon-sm" onClick={copy} />
      </InputGroupAddon>
    </InputGroup>
  );
}

/** Each recent update, how it ended, and the backup to restore to go back past it. */
function History({ records }: { records: UpdateRecord[] }) {
  return (
    <ul aria-label="Recent updates" className="flex flex-col gap-1 text-xs text-muted-foreground">
      {records.slice(0, 3).map((r) => {
        const failed = !r.ok || r.selfTest?.ok === false;
        return (
          <li key={`${r.version}-${r.at}`} className="flex min-w-0 items-center gap-2">
            <span aria-hidden className={`flex shrink-0 ${failed ? "text-destructive" : ""}`}>
              <Icon name={failed ? "warning" : "checkmark--outline"} />
            </span>
            <span className="min-w-0 truncate">
              {r.version}
              {!r.ok && ` · stopped at ${STEPS[r.failedStep ?? ""]?.toLowerCase() ?? "start"}: ${r.error}`}
              {r.ok && r.selfTest?.ok === false && " · self-test failed"}
              {r.backup && ` · backup ${r.backup}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * D12: the server's own updates, for its owners. Nothing renders for anyone else: the API answers them
 * 404. With the restart helper, Update and Reload take one click and the page waits through the restart;
 * without it, or for a build that changes files no image carries, the command to paste.
 */
export function ServerUpdates({ onVersion }: { onVersion?: (version: string | null) => void }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Set from the click until the server is back. */
  const [waiting, setWaiting] = useState<"update" | "reload" | null>(null);
  const switchId = useId();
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

  if (!status) return null;

  const act = async (run: () => Promise<UpdateStatus>, then?: "update" | "reload") => {
    setError(null);
    try {
      show(await run());
      if (then) setWaiting(then);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "That didn't go through. Try again.");
    }
  };

  const busy = waiting !== null || status.state === "updating" || status.state === "reloading";
  const blocked = status.blockers.length > 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <StatusLine status={status} />
        <Button variant="outline" size="sm" disabled={!status.enabled || busy || status.state === "checking"} onClick={() => void act(() => (setStatus({ ...status, state: "checking" }), api.checkUpdates()))}>
          Check for updates
        </Button>
      </div>
      {status.install?.kind === "command" && <PasteCommand command={status.install.command} byHand={status.byHand} />}
      {(status.install?.kind === "helper" || status.canReload) && (
        <div className="flex flex-wrap items-center gap-2">
          {status.install?.kind === "helper" && status.offered && (
            <Button size="sm" disabled={busy || blocked} onClick={() => void act(() => api.updateServer(), "update")}>
              Update to {status.offered}
            </Button>
          )}
          {status.canReload && (
            <Button variant="outline" size="sm" disabled={busy || blocked} onClick={() => void act(() => api.reloadServer(), "reload")}>
              Reload server
            </Button>
          )}
        </div>
      )}
      {blocked && !busy && (
        <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span aria-hidden className="flex shrink-0">
            <Icon name="hourglass" />
          </span>
          <span className="min-w-0 truncate">Waits for {status.blockers.map((b) => b.title).join(", ")}</span>
        </p>
      )}
      {status.history.length > 0 && <History records={status.history} />}
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={switchId}>Check every 6 hours</Label>
        <Switch id={switchId} checked={status.autoCheck} disabled={!status.enabled} onCheckedChange={(on: boolean) => void act(() => api.setUpdateAutoCheck(on))} />
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
