import { Button, Icon } from "@unicron/ui";
import type { TaskWaiting } from "@warpcore/contracts";
import { ApiFailure } from "../chat/api";

type Hold = Extract<TaskWaiting, { kind: "monitor" }>;

/** Go on: the monitor lets go, and the question or changes it held come back. */
export async function releaseHold(taskId: string): Promise<void> {
  const response = await fetch(`/api/monitor/holds/${taskId}/release`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new ApiFailure(response.status, failure?.error?.message ?? "That didn't go through. Check your connection and try again.");
  }
}

/**
 * The session monitor paused this task. Shown, not explained: the shield, the rule's code and its line.
 * Triage opens Claude Desktop with the prompt filled in, for Sean to read and send.
 */
export function MonitorHold({ hold, busy, onGoOn }: { hold: Hold; busy: boolean; onGoOn: () => void }) {
  return (
    <div data-monitor-hold={hold.issueId} className="flex items-center gap-2 text-sm">
      <span className="inline-flex text-warning" aria-label="Paused by the monitor" role="img">
        <Icon name="shield--alert" />
      </span>
      <span className="shrink-0 rounded border px-1 font-mono text-xs text-muted-foreground" title={hold.issueId}>
        {hold.code}
      </span>
      <span className="min-w-0 flex-1 truncate" title={hold.title}>
        {hold.title}
      </span>
      <Button size="sm" variant="outline" onClick={() => window.location.assign(hold.triage)}>
        Triage
      </Button>
      {hold.resumable && (
        <Button size="sm" disabled={busy} onClick={onGoOn}>
          Go on
        </Button>
      )}
    </div>
  );
}
