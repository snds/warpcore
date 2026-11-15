import { Button, NeedsYou } from "@unicron/ui";
import type { TaskWaiting } from "@warpcore/contracts";
import { ApiFailure } from "../chat/api";
import { meta } from "../shell/format";

type Hold = Extract<TaskWaiting, { kind: "monitor" }>;

/** Go on: the monitor lets go, and the question or changes it held come back. */
export async function releaseHold(taskId: string): Promise<void> {
  const response = await fetch(`/api/monitor/holds/${taskId}/release`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new ApiFailure(response.status, failure?.error?.message ?? "That didn't go through. Check your connection and try again.");
  }
}

/** Where Triage goes, said in the block: its `claude://` link does nothing on a device without Claude Desktop. */
export const TRIAGE_WHERE = "Triage opens Claude Desktop, with the prompt filled in.";

/**
 * The session monitor held this task (Warpcore U-14): the screen's one needs-you, titled with the
 * rule's code and the ledger's issue. Triage is the solid action: look first. Go on, the quiet one,
 * only when the hold can be let go (`resumable`); a held run that was stopped has nothing to go on to.
 */
export function MonitorHold({ hold, busy, more, onGoOn }: { hold: Hold; busy: boolean; more?: number; onGoOn: () => void }) {
  return (
    <NeedsYou
      data-monitor-hold={hold.issueId}
      title={meta("Monitor", hold.code, hold.issueId)}
      more={more || undefined}
      body={
        <>
          {hold.title}
          <br />
          {TRIAGE_WHERE}
        </>
      }
      action={
        <Button variant="needs-you" onClick={() => window.location.assign(hold.triage)}>
          Triage
        </Button>
      }
      secondaryAction={
        hold.resumable ? (
          <Button variant="needs-you-text" loading={busy} onClick={onGoOn}>
            Go on
          </Button>
        ) : undefined
      }
    />
  );
}
