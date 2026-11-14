import { useEffect, useId, useRef, useState } from "react";
import { Badge, Button, Icon, InputGroup, InputGroupAddon, InputGroupInput, Label, Spinner } from "@unicron/ui";
import { SPEND_CAP_LIMITS, SPEND_WARN_AT, SpendCaps, type Spend, type SpendState } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";

const FALLBACK_ERROR = "That didn't go through. Try again.";
const usd = (value: number) => `$${value.toFixed(2)}`;
// Ink while there's room: Unicron's primary is the app's identity colour now, and on graphite it sits under 3:1 on this track.
const FILL: Record<SpendState, string> = { ok: "bg-foreground", warning: "bg-warning", paused: "bg-destructive" };

/** A bar to the cap, with a tick where the warning starts. The words are for screen readers. */
export function SpendMeter({ label, todayUsd, capUsd, state }: { label: string; todayUsd: number; capUsd: number; state: SpendState }) {
  const share = capUsd > 0 ? Math.min(1, todayUsd / capUsd) : 1;
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={capUsd}
      aria-valuenow={Math.min(todayUsd, capUsd)}
      aria-valuetext={`${usd(todayUsd)} of ${usd(capUsd)}${state === "paused" ? ", paused" : ""}`}
      data-state={state}
      className="relative h-2 w-full overflow-hidden rounded-full bg-muted"
    >
      <div className={`h-full rounded-full ${FILL[state]}`} style={{ width: `${share * 100}%` }} />
      <div aria-hidden className="absolute inset-y-0 w-px bg-border" style={{ left: `${SPEND_WARN_AT * 100}%` }} />
    </div>
  );
}

/** Nothing while there's room; a word once it nears or reaches the cap. */
function stateMark(state: SpendState) {
  if (state === "paused")
    return (
      <Badge variant="destructive">
        <Icon name="pause" data-icon="inline-start" />
        Paused
      </Badge>
    );
  // Unicron's Badge has no warning variant yet.
  if (state === "warning")
    return (
      <span className="flex items-center gap-1 rounded-md bg-warning px-2 py-0.5 text-xs font-medium text-warning-foreground">
        <Icon name="warning--alt" />
        Near cap
      </span>
    );
  return null;
}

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

/** Today's spend against the caps, and the two caps (dec-02). The gateway enforces both. */
export function SpendSettings({ focus = false, onSaved }: { focus?: boolean; /** The caps changed, so today's figure reads against a new cap wherever else it shows. */ onSaved?: () => void }) {
  const [spend, setSpend] = useState<Spend | null>(null);
  const [saved, setSaved] = useState<SpendCaps | null>(null);
  const [daily, setDaily] = useState("");
  const [task, setTask] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const section = useRef<HTMLElement>(null);

  const show = (caps: SpendCaps) => {
    setSaved(caps);
    setDaily(String(caps.dailyUsd));
    setTask(String(caps.taskUsd));
  };

  useEffect(() => {
    void api.spend().then(setSpend, () => {});
    api.spendCaps().then(show, () => setUnavailable(true));
  }, []);

  useEffect(() => {
    if (focus) section.current?.scrollIntoView({ block: "start" });
  }, [focus]);

  const wanted = SpendCaps.safeParse({ dailyUsd: Number(daily), taskUsd: Number(task) });
  const invalid = saved !== null && (daily.trim() === "" || task.trim() === "" || !wanted.success);
  const changed = saved !== null && (invalid || (wanted.success && (wanted.data.dailyUsd !== saved.dailyUsd || wanted.data.taskUsd !== saved.taskUsd)));

  const save = async () => {
    if (!wanted.success) return;
    setBusy(true);
    setError(null);
    try {
      show(await api.setSpendCaps(wanted.data));
      void api.spend().then(setSpend, () => {});
      onSaved?.();
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : FALLBACK_ERROR);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section ref={section} id="settings-spend" aria-labelledby="settings-spend-title" className="flex scroll-mt-4 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 id="settings-spend-title" className="font-medium">
          Spend
        </h3>
        {spend && stateMark(spend.state)}
      </div>

      {spend && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span>Today</span>
            <span className="tabular-nums">
              {usd(spend.todayUsd)} / {usd(spend.capUsd)}
            </span>
          </div>
          <SpendMeter label="Today" todayUsd={spend.todayUsd} capUsd={spend.capUsd} state={spend.state} />
          {spend.aliases.length > 0 && (
            <ul aria-label="By alias" className="flex flex-col gap-2 pt-1">
              {spend.aliases.map((a) => (
                <li key={a.alias} data-alias={a.alias} data-state={a.state} className="flex items-center gap-2 text-xs">
                  <span className="w-20 shrink-0 truncate text-muted-foreground">{a.alias}</span>
                  <span className="min-w-0 flex-1">
                    <SpendMeter label={a.alias} todayUsd={a.todayUsd} capUsd={a.capUsd} state={a.state} />
                  </span>
                  <span className="flex shrink-0 items-center gap-1 tabular-nums">
                    {a.state === "paused" && <Icon name="pause" label="Paused" />}
                    {usd(a.todayUsd)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {unavailable ? (
        <p className="text-sm text-muted-foreground">Caps can't be changed right now.</p>
      ) : saved === null ? (
        <Spinner aria-label="Loading caps" />
      ) : (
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
      )}
    </section>
  );
}
