import { Icon } from "@unicron/ui";

/**
 * App-extension layer (D17): Warpcore's version of Unicron's coming StatusOrb (U2). Props are the
 * run lifecycle and nothing app-specific, so Unicron's can replace it where it's imported.
 */
export type OrbState = "planned" | "queued" | "thinking" | "working" | "paused" | "needs_you" | "done" | "stopped" | "failed";

/** Labels live here, not where it's used. */
export const ORB_COPY: Record<OrbState, string> = {
  planned: "Planned",
  queued: "Queued",
  thinking: "Thinking",
  working: "Working",
  paused: "Paused",
  needs_you: "Needs you",
  done: "Done",
  stopped: "Stopped",
  failed: "Failed",
};

export type OrbProgress = { step: number; of: number } | null;

/** "Working 2/5", "Stopping", "Needs you". */
export function orbLabel(state: OrbState, progress: OrbProgress = null, stopping = false): string {
  if (stopping) return "Stopping";
  if (state === "working" && progress) return `${ORB_COPY.working} ${progress.step}/${progress.of}`;
  return ORB_COPY[state];
}

const ICON_STATE = { done: "check_circle", stopped: "stop_circle", failed: "error", paused: "pause_circle" } as const;

/** "8s", "4m 10s", "1h 5m". */
export function elapsed(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/**
 * One glance at where a run is. Live states are a dot (pulsing while it works). Ended ones are an icon, and so is
 * paused: held, neither running nor done.
 * Its name is the label, so a screen reader hears what a sighted person sees.
 */
export function StatusOrb({ state, progress = null, stopping = false }: { state: OrbState; progress?: OrbProgress; stopping?: boolean }) {
  const label = orbLabel(state, progress, stopping);
  if (state === "done" || state === "stopped" || state === "failed" || state === "paused") {
    return (
      <span role="img" aria-label={label} data-orb={state} className={`inline-flex shrink-0 ${state === "failed" ? "text-destructive" : state === "done" ? "text-primary" : "text-muted-foreground"}`}>
        <Icon name={ICON_STATE[state]} fill={state !== "paused"} />
      </span>
    );
  }
  const tone =
    state === "needs_you" ? "bg-warning" : state === "thinking" || state === "working" ? (stopping ? "bg-muted-foreground" : "bg-primary") : "border-2 border-muted-foreground bg-transparent";
  const live = (state === "thinking" || state === "working") && !stopping;
  return (
    <span role="img" aria-label={label} data-orb={state} className="relative inline-flex size-4 shrink-0 items-center justify-center">
      {live && <span aria-hidden className="absolute inset-0 rounded-full bg-primary/30 motion-safe:animate-ping" />}
      <span aria-hidden className={`relative size-2.5 rounded-full ${tone}`} />
    </span>
  );
}
