/**
 * Deterministic checks for a run that's stuck, shared by every adapter. None of them needs a model: each
 * looks at the calls an engine makes, the results it gets back, the time between its lines, or its spend.
 * When one trips, the run is stopped, and the adapter keeps any work for review, saying why it stopped.
 */

export type TripKind = "loop" | "retry_storm" | "silence" | "spend";
/** `reason` finishes the sentence "The run was stopped here: the model …" and reads on its own after "because". */
export type Trip = { kind: TripKind; reason: string };

/**
 * A local model can finish its work and then fail to end its turn: it ran the same check 47 times, or announced it
 * was done through 40 different `echo` commands, until the deadline. Healthy runs repeated a call at most 3 times.
 */
export const LOOP_LIMIT = 8;
/**
 * The same failing call, a little changed each time: a flag swapped, a path tweaked, a quote moved. Healthy runs
 * fixed a failing command within 3 tries in the 2026-11-07 recordings, so 6 in a row is a storm.
 */
export const RETRY_LIMIT = 6;
/** How alike two calls have to be to count as one call retried. Token sets, so reordering doesn't hide it. */
const RETRY_LIKENESS = 0.6;
/**
 * The model is writing, with no tool running. Its longest healthy reply took 170 s on `coding` (2026-11-07), and
 * an 8,192-token reply at the slowest seen rate is about 4 minutes.
 */
export const MODEL_SILENCE_MS = 5 * 60_000;
/** A tool is running: an install or a build can be quiet for a long time and still be working. */
export const TOOL_SILENCE_MS = 20 * 60_000;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A command that only prints a message, perhaps several chained, perhaps after a cd: the model talking through a tool. */
const SAYS_PART = /^(?:cd\s+[^\s;&|`$<>]+|(?:echo|printf)\b[^>|;&`$<]*)$/;
export const onlySays = (command: string) => {
  const parts = command.split(/&&|;|\n/).map((part) => part.trim()).filter(Boolean);
  return parts.some((part) => /^(?:echo|printf)\b/.test(part)) && parts.every((part) => SAYS_PART.test(part));
};

/** What a call looks like for comparing: its words, lower-cased, without numbers, quotes or punctuation. */
function tokens(name: string, input: Record<string, unknown>): Set<string> {
  const text = `${name} ${typeof input.command === "string" ? input.command : JSON.stringify(input)}`;
  return new Set(
    text
      .toLowerCase()
      .replace(/\d+/g, "#")
      .split(/[^a-z#_./-]+/)
      .filter((word) => word.length > 0),
  );
}

function likeness(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / (a.size + b.size - shared);
}

export type ToolCall = { id: string; name: string; input: Record<string, unknown> };

/** Watches one run's calls and results. Feed it every call and every result, in order; it says when to stop. */
export class CallGuard {
  private readonly repeats = new Map<string, number>();
  private readonly calls = new Map<string, { name: string; input: Record<string, unknown>; words: Set<string> }>();
  /** The failing call being retried, and how many times it has failed so far. */
  private storm: { name: string; first: Set<string>; last: Set<string>; failures: number; shown: string } | null = null;

  constructor(private readonly limits: { loop?: number; retry?: number } = {}) {}

  call(tool: ToolCall): Trip | null {
    const command = typeof tool.input.command === "string" ? tool.input.command : null;
    this.calls.set(tool.id, { name: tool.name, input: tool.input, words: tokens(tool.name, tool.input) });
    const talking = command !== null && onlySays(command);
    const key = talking ? "say" : `${tool.name} ${JSON.stringify(tool.input)}`;
    const times = (this.repeats.get(key) ?? 0) + 1;
    this.repeats.set(key, times);
    const limit = this.limits.loop ?? LOOP_LIMIT;
    if (times < limit) return null;
    const what = talking ? "commands that only print a message" : command !== null ? `\`${clip(command.trim(), 200)}\`` : `${tool.name} with the same input`;
    return { kind: "loop", reason: `ran ${what} ${limit} times without finishing` };
  }

  /** A call it made has answered. Only failures of one call, retried with small changes, build a storm. */
  result(toolId: string, failed: boolean): Trip | null {
    const call = this.calls.get(toolId);
    this.calls.delete(toolId);
    if (!call) return null;
    // Alike either the first try or the last, so a call that drifts a little each time still counts as one.
    const same = this.storm !== null && this.storm.name === call.name && Math.max(likeness(this.storm.first, call.words), likeness(this.storm.last, call.words)) >= RETRY_LIKENESS;
    if (!failed) {
      // The call it was retrying works now. Anything else succeeding, like a look at a file between tries, doesn't count.
      if (same) this.storm = null;
      return null;
    }
    if (same && this.storm) {
      this.storm.failures++;
      this.storm.last = call.words;
    } else {
      const shown = typeof call.input.command === "string" ? `\`${clip(call.input.command.trim(), 200)}\`` : call.name;
      this.storm = { name: call.name, first: call.words, last: call.words, failures: 1, shown };
    }
    const limit = this.limits.retry ?? RETRY_LIMIT;
    if (this.storm.failures < limit) return null;
    return { kind: "retry_storm", reason: `retried a failing call ${limit} times with small changes, starting with ${this.storm.shown}` };
  }
}

/**
 * Calls `onQuiet` once, if nothing is heard for long enough. A tool running gets longer than the model writing.
 * `heard` says whether a tool is running now.
 */
export function watchSilence(onQuiet: (trip: Trip) => void, limits: { modelMs?: number; toolMs?: number } = {}) {
  const modelMs = limits.modelMs ?? MODEL_SILENCE_MS;
  const toolMs = limits.toolMs ?? TOOL_SILENCE_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;
  const minutes = (ms: number) => (ms >= 60_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 1000)} seconds`);
  const arm = (toolRunning: boolean) => {
    if (done) return;
    if (timer) clearTimeout(timer);
    const ms = toolRunning ? toolMs : modelMs;
    timer = setTimeout(() => {
      done = true;
      onQuiet({ kind: "silence", reason: toolRunning ? `waited ${minutes(ms)} on a command that printed nothing` : `went quiet for ${minutes(ms)} without a reply or a tool call` });
    }, ms);
  };
  arm(false);
  return {
    heard: arm,
    stop() {
      done = true;
      if (timer) clearTimeout(timer);
    },
  };
}

export type SpendSample = { at: number; usd: number };

/**
 * When, at its recent rate, a run will pass its cap, in ms from the last sample, or null if it won't. The rate is
 * taken over the samples inside `windowMs` of the last one, so a burst early on doesn't condemn a run that slowed.
 */
export function msUntilCap(samples: readonly SpendSample[], capUsd: number, windowMs: number): number | null {
  const last = samples.at(-1);
  if (!last || capUsd <= 0) return null;
  if (last.usd >= capUsd) return 0;
  const first = samples.find((sample) => sample.at >= last.at - windowMs);
  if (!first || first === last || last.at === first.at) return null;
  const rate = (last.usd - first.usd) / (last.at - first.at);
  if (rate <= 0) return null;
  return (capUsd - last.usd) / rate;
}

/** Spend is sampled this often, and a run that would pass its cap within the horizon is stopped now. */
export const SPEND_POLL_MS = 30_000;
export const SPEND_WINDOW_MS = 5 * 60_000;
export const SPEND_HORIZON_MS = 2 * 60_000;

/**
 * Polls a run's spend and calls `onRunaway` once if it's on course to pass its cap within the horizon. Spend that
 * can't be read is left out, never guessed. Past the cap, the gateway stops paid calls anyway; this ends the run
 * visibly first, while its work can still be kept.
 */
export function watchSpend(
  read: () => Promise<number | null>,
  capUsd: number,
  onRunaway: (trip: Trip) => void,
  options: { pollMs?: number; windowMs?: number; horizonMs?: number; now?: () => number } = {},
) {
  const pollMs = options.pollMs ?? SPEND_POLL_MS;
  const windowMs = options.windowMs ?? SPEND_WINDOW_MS;
  const horizonMs = options.horizonMs ?? SPEND_HORIZON_MS;
  const now = options.now ?? Date.now;
  const samples: SpendSample[] = [];
  let done = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const tick = async () => {
    if (done) return;
    const usd = await read().catch(() => null);
    if (done) return;
    if (usd !== null) {
      samples.push({ at: now(), usd });
      while (samples.length > 2 && (samples[0] as SpendSample).at < now() - windowMs * 2) samples.shift();
      const until = msUntilCap(samples, capUsd, windowMs);
      if (until !== null && until <= horizonMs) {
        done = true;
        const cap = `$${capUsd.toFixed(2)}`;
        onRunaway({ kind: "spend", reason: until === 0 ? `reached its ${cap} spend cap` : `was on course to pass its ${cap} spend cap within ${Math.max(1, Math.round(until / 60_000))} minutes, at $${usd.toFixed(2)} so far` });
        return;
      }
    }
    timer = setTimeout(() => void tick(), pollMs);
  };
  if (capUsd > 0) timer = setTimeout(() => void tick(), pollMs);
  return {
    samples,
    stop() {
      done = true;
      if (timer) clearTimeout(timer);
    },
  };
}

/** What a stopped run's summary says, after whatever the model last wrote. */
export const stoppedNote = (trip: Trip) => `The run was stopped here: the model ${trip.reason}.`;
/** What a stopped run with no work to review fails with. */
export const stoppedFailure = (trip: Trip) => `The model ${trip.reason}, so the run was stopped.`;

/** Why a run was ended early: as it ends the summary of work kept for review, and as the failure if there's none. */
/** `final`: trying again wouldn't help. */
export type Halt = { note: string; failure: string; final?: boolean };
export const haltFor = (trip: Trip): Halt => ({ note: stoppedNote(trip), failure: stoppedFailure(trip) });
