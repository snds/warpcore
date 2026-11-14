import { useEffect, useId, useState } from "react";
import { AdaptiveDialog, Button, InputGroup, InputGroupAddon, InputGroupInput, Label, Spinner } from "@unicron/ui";
import { SPEND_CAP_LIMITS, SpendCaps } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useAppStatus } from "../chat/conversation-state";

const FALLBACK_ERROR = "That didn't go through. Try again.";

function CapField({ label, value, max, onChange, disabled }: { label: string; value: string; max: number; onChange: (value: string) => void; disabled: boolean }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <InputGroup>
        <InputGroupAddon>$</InputGroupAddon>
        <InputGroupInput id={id} type="number" inputMode="decimal" min={0} max={max} step={0.01} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        <InputGroupAddon align="inline-end">/ {max}</InputGroupAddon>
      </InputGroup>
    </div>
  );
}

/**
 * The two caps (dec-02): the most paid models may spend in a day, and the most one task may. It
 * reads them, and saves a change. The gateway enforces both.
 */
export function CapsForm({ onSaved }: { /** The caps changed, so today's figure reads against a new cap wherever it shows. */ onSaved?: () => void }) {
  const [saved, setSaved] = useState<SpendCaps | null>(null);
  const [daily, setDaily] = useState("");
  const [task, setTask] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const show = (caps: SpendCaps) => {
    setSaved(caps);
    setDaily(String(caps.dailyUsd));
    setTask(String(caps.taskUsd));
  };

  useEffect(() => {
    api.spendCaps().then(show, () => setUnavailable(true));
  }, []);

  const wanted = SpendCaps.safeParse({ dailyUsd: Number(daily), taskUsd: Number(task) });
  const invalid = saved !== null && (daily.trim() === "" || task.trim() === "" || !wanted.success);
  const changed = saved !== null && (invalid || (wanted.success && (wanted.data.dailyUsd !== saved.dailyUsd || wanted.data.taskUsd !== saved.taskUsd)));

  const save = async () => {
    if (!wanted.success) return;
    setBusy(true);
    setError(null);
    try {
      show(await api.setSpendCaps(wanted.data));
      onSaved?.();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : FALLBACK_ERROR);
    } finally {
      setBusy(false);
    }
  };

  if (unavailable) return <p className="text-sm text-muted-foreground">Caps can't be changed right now.</p>;
  if (saved === null) return <Spinner aria-label="Loading caps" />;
  return (
    <form
      aria-label="Spend caps"
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && !invalid && !busy) void save();
      }}
    >
      <div className="flex flex-wrap gap-3">
        <CapField label="Daily cap" value={daily} max={SPEND_CAP_LIMITS.dailyUsd.max} onChange={setDaily} disabled={busy} />
        <CapField label="Per task" value={task} max={SPEND_CAP_LIMITS.taskUsd.max} onChange={setTask} disabled={busy} />
      </div>
      <p className="text-xs text-muted-foreground">Warns at 80%. Paid models pause at 100% until 00:00 UTC.</p>
      {(error || invalid) && (
        <p role="alert" className="text-sm text-destructive">
          {error ?? `Daily $0–${SPEND_CAP_LIMITS.dailyUsd.max}, per task $0–${SPEND_CAP_LIMITS.taskUsd.max}.`}
        </p>
      )}
      {changed && (
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={busy || invalid}>
            {busy && <Spinner data-icon="inline-start" />}
            Save caps
          </Button>
        </div>
      )}
    </form>
  );
}

/**
 * The caps, as a layer over any screen: a dialog, a sheet on a phone. It holds the same form the
 * Spend page shows. A saved cap is read again by the top bar's status.
 */
export function CapsLayer({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { refreshSpend } = useAppStatus();
  return (
    <AdaptiveDialog open={open} onOpenChange={onOpenChange} size="form" title="Caps">
      {/* Read afresh each time it opens, so it never shows a cap another device has since changed. */}
      {open && <CapsForm onSaved={refreshSpend} />}
    </AdaptiveDialog>
  );
}
