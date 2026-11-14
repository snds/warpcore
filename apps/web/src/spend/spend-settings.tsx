import { useEffect, useRef, useState } from "react";
import { Badge, Icon } from "@unicron/ui";
import { SPEND_WARN_AT, type Spend, type SpendState } from "@warpcore/contracts";
import { api } from "../chat/api";
import { CapsForm } from "./caps-layer";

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

/** Today's spend against the caps, and the two caps (dec-02). The gateway enforces both. */
export function SpendSettings({ focus = false, onSaved }: { focus?: boolean; /** The caps changed, so today's figure reads against a new cap wherever else it shows. */ onSaved?: () => void }) {
  const [spend, setSpend] = useState<Spend | null>(null);
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    void api.spend().then(setSpend, () => {});
  }, []);

  useEffect(() => {
    if (focus) section.current?.scrollIntoView({ block: "start" });
  }, [focus]);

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

      <CapsForm
        onSaved={() => {
          void api.spend().then(setSpend, () => {});
          onSaved?.();
        }}
      />
    </section>
  );
}
