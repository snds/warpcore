import { useEffect, useId, useState } from "react";
import { Button, CodeBlock, Collapsible, CollapsibleContent, CollapsibleTrigger, Icon, Label, Spinner, Switch } from "@unicron/ui";
import type { UpdateCommandReason, UpdateRecord, UpdateStatus } from "@warpcore/contracts";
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

/** Where the server's setup help lives: the help docs, not this row. */
const HELP = "https://github.com/snds/warpcore/blob/main/deploy/updates.md";
const SETUP_HELP = `${HELP}#turn-it-on-sean`;
const BY_HAND_HELP = `${HELP}#when-an-update-needs-a-step-on-the-server`;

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
        return [<Icon name="download" />, `Update ready · ${status.offered}`, "text-foreground"];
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
      {/* Wraps rather than cuts off: a version is one long word on a phone. */}
      <span className="min-w-0 wrap-anywhere">{text}</span>
    </p>
  );
}

/**
 * An update this page can't install: why, in a few words, the help that fixes it, and the command
 * behind a disclosure, wrapped so it reads whole on a phone.
 */
function ManualUpdate({ command, reason }: { command: string; reason: UpdateCommandReason }) {
  const [shown, setShown] = useState(false);
  const byHand = reason === "by-hand";
  return (
    <div className="flex flex-col gap-2">
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span aria-hidden className="flex shrink-0">
          <Icon name={byHand ? "terminal" : "settings"} />
        </span>
        <span>{byHand ? "This update needs a step on the server" : "Needs one-time server setup"}</span>
        <a href={byHand ? BY_HAND_HELP : SETUP_HELP} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1 text-primary-text underline-offset-4 hover:underline">
          {byHand ? "What to do" : "How to set up"}
          <Icon name="launch" />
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
  const checking = status.state === "checking";
  const install = status.install;
  // The one primary action: Update once the helper can take the offer; Check for updates otherwise.
  const canUpdate = install?.kind === "helper" && !!status.offered;
  const check = () => void act(() => (setStatus({ ...status, state: "checking" }), api.checkUpdates()));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <StatusLine status={status} />
        {canUpdate || status.state === "updating" ? (
          <Button size="sm" aria-busy={status.state === "updating" || undefined} disabled={busy || blocked} onClick={() => void act(() => api.updateServer(), "update")}>
            Update
          </Button>
        ) : (
          <Button variant="outline" size="sm" aria-busy={checking || undefined} disabled={!status.enabled || busy || checking} onClick={check}>
            Check for updates
          </Button>
        )}
      </div>
      {install?.kind === "command" && status.offered && !busy && <ManualUpdate command={install.command} reason={install.reason} />}
      {blocked && !busy && (
        <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span aria-hidden className="flex shrink-0">
            <Icon name="hourglass" />
          </span>
          <span className="min-w-0 wrap-anywhere">Waits for {status.blockers.map((b) => b.title).join(", ")}</span>
        </p>
      )}
      {status.history.length > 0 && <History records={status.history} />}
      {status.canReload && (
        <div className="flex">
          <Button variant="outline" size="sm" disabled={busy || blocked} onClick={() => void act(() => api.reloadServer(), "reload")}>
            Restart server
          </Button>
        </div>
      )}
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
