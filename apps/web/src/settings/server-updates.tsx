import { useEffect, useId, useState } from "react";
import { Button, Icon, IconButton, InputGroup, InputGroupAddon, InputGroupInput, Label, Spinner, Switch } from "@unicron/ui";
import type { UpdateStatus } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";

/** One line, with a mark to read at a glance. */
function StatusLine({ status }: { status: UpdateStatus }) {
  const [icon, text, tone] = ((): [React.ReactNode, string, string] => {
    if (!status.enabled) return [<Icon name="block" />, status.off ?? "Updates are off.", "text-muted-foreground"];
    switch (status.state) {
      case "checking":
        return [<Spinner />, "Checking…", "text-muted-foreground"];
      case "up_to_date":
        return [<Icon name="check_circle" />, "Up to date", "text-muted-foreground"];
      case "available":
        return [<Icon name="download" />, `${status.offered} available`, "text-foreground"];
      case "failed":
        return [<Icon name="error" />, status.error ?? "Couldn't check.", "text-destructive"];
      default:
        return [<Icon name="schedule" />, "Not checked yet", "text-muted-foreground"];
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
          <IconButton label={copied ? "Copied" : "Copy command"} icon={copied ? "check" : "content_copy"} size="icon-sm" onClick={copy} />
        </InputGroupAddon>
    </InputGroup>
  );
}

/**
 * D12: the server's own updates, for its owners. Nothing renders for anyone else: the API answers them
 * 404. The command is the only way to take an update until the restart helper's Update (step 4) adds
 * `install.kind === "helper"`, which gets its button here.
 */
export function ServerUpdates({ onVersion }: { onVersion?: (version: string | null) => void }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const switchId = useId();

  const show = (next: UpdateStatus) => {
    setStatus(next);
    onVersion?.(next.version);
  };

  useEffect(() => {
    api.updates().then(show, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!status) return null;

  const act = async (run: () => Promise<UpdateStatus>) => {
    setError(null);
    try {
      show(await run());
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "That didn't go through. Try again.");
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <StatusLine status={status} />
        <Button variant="outline" size="sm" disabled={!status.enabled || status.state === "checking"} onClick={() => void act(() => (setStatus({ ...status, state: "checking" }), api.checkUpdates()))}>
          Check for updates
        </Button>
      </div>
      {status.install?.kind === "command" && <PasteCommand command={status.install.command} byHand={status.byHand} />}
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
