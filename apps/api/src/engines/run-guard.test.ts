import { afterEach, describe, expect, it, vi } from "vitest";
import { CallGuard, msUntilCap, watchSilence, watchSpend } from "./run-guard";

const bash = (id: string, command: string) => ({ id, name: "Bash", input: { command } });

describe("the retry-storm check", () => {
  /** Calls each command and has it fail, returning the first trip. */
  const storm = (guard: CallGuard, commands: string[], failed = true) => {
    for (const [at, command] of commands.entries()) {
      const id = `t${at}`;
      const trip = guard.call(bash(id, command)) ?? guard.result(id, failed);
      if (trip) return { trip, at };
    }
    return null;
  };

  it("stops the same failing call retried 6 times with small changes", () => {
    const commands = ["npm test -- --grep foo", "npm test -- --grep 'foo'", "npm test --grep foo", "npm  test -- -g foo", "npm test -- --grep foo2", "npm test -- --grep=foo", "npm test"];
    const tripped = storm(new CallGuard(), commands);
    expect(tripped).toMatchObject({ at: 5, trip: { kind: "retry_storm", reason: expect.stringContaining("`npm test -- --grep foo`") } });
  });

  it("leaves 5 failed tries alone", () => {
    expect(storm(new CallGuard(), ["pnpm build", "pnpm build --force", "pnpm build -r", "pnpm build --filter a", "pnpm  build"])).toBeNull();
  });

  it("starts again once the call it's retrying works", () => {
    const guard = new CallGuard();
    expect(storm(guard, ["node a.mjs 1", "node a.mjs 2", "node a.mjs 3", "node a.mjs 4", "node a.mjs 5"])).toBeNull();
    expect(storm(guard, ["node a.mjs 6"], false)).toBeNull();
    expect(storm(guard, ["node a.mjs 7", "node a.mjs 8", "node a.mjs 9", "node a.mjs 10", "node a.mjs 11"])).toBeNull();
  });

  it("isn't reset by a look at something else between tries", () => {
    const guard = new CallGuard();
    let trip = null;
    for (let at = 0; at < 6 && !trip; at++) {
      guard.call({ id: `r${at}`, name: "Read", input: { file_path: "/work/x.ts" } });
      guard.result(`r${at}`, false);
      trip = guard.call(bash(`b${at}`, `tsc -p . --noEmit ${at % 2 ? "--pretty" : ""}`)) ?? guard.result(`b${at}`, true);
    }
    expect(trip).toMatchObject({ kind: "retry_storm" });
  });

  it("doesn't count different failing calls as one", () => {
    expect(storm(new CallGuard(), ["ls missing", "cat nope.txt", "node broken.mjs", "git show bad", "npm run nothing", "grep -r x /none"])).toBeNull();
  });

  it("counts the same failing edit, retried, as a storm too", () => {
    const guard = new CallGuard();
    let trip = null;
    for (let at = 0; at < 6 && !trip; at++) {
      guard.call({ id: `e${at}`, name: "Edit", input: { file_path: "/work/a.ts", old_string: `const a = ${at};`, new_string: "const a = 2;" } });
      trip = guard.result(`e${at}`, true);
    }
    expect(trip).toMatchObject({ kind: "retry_storm", reason: expect.stringContaining("Edit") });
  });

  it("ignores a result for a call it never saw", () => {
    expect(new CallGuard().result("nope", true)).toBeNull();
  });
});

describe("the loop check", () => {
  it("stops the same call 8 times, and only then", () => {
    const guard = new CallGuard();
    const trips = Array.from({ length: 8 }, (_, at) => guard.call(bash(`t${at}`, "git status")));
    expect(trips.slice(0, 7).every((trip) => trip === null)).toBe(true);
    expect(trips[7]).toMatchObject({ kind: "loop", reason: "ran `git status` 8 times without finishing" });
  });
});

describe("the silence check", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives the model 5 minutes, and a running tool 20", () => {
    vi.useFakeTimers();
    const trips: string[] = [];
    const watch = watchSilence((trip) => trips.push(trip.reason));
    vi.advanceTimersByTime(4 * 60_000);
    watch.heard(true);
    vi.advanceTimersByTime(19 * 60_000);
    expect(trips).toEqual([]);
    watch.heard(false);
    vi.advanceTimersByTime(5 * 60_000);
    expect(trips).toEqual(["went quiet for 5 minutes without a reply or a tool call"]);
    watch.stop();
  });

  it("says when it was a command that went quiet, and trips only once", () => {
    vi.useFakeTimers();
    const trips: string[] = [];
    const watch = watchSilence((trip) => trips.push(trip.reason), { modelMs: 1000, toolMs: 3000 });
    watch.heard(true);
    vi.advanceTimersByTime(3000);
    watch.heard(false);
    vi.advanceTimersByTime(10_000);
    expect(trips).toEqual(["waited 3 seconds on a command that printed nothing"]);
  });

  it("stays quiet once stopped", () => {
    vi.useFakeTimers();
    const trips: string[] = [];
    watchSilence((trip) => trips.push(trip.reason), { modelMs: 10 }).stop();
    vi.advanceTimersByTime(1000);
    expect(trips).toEqual([]);
  });
});

describe("the spend check", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("projects from the recent rate", () => {
    // $0.10 a minute, $1.50 left: 15 minutes.
    expect(msUntilCap([{ at: 0, usd: 0.3 }, { at: 60_000, usd: 0.4 }, { at: 120_000, usd: 0.5 }], 2, 300_000)).toBeCloseTo(15 * 60_000);
  });

  it("doesn't hold an early burst against a run that slowed down", () => {
    const samples = [{ at: 0, usd: 0 }, { at: 60_000, usd: 1.5 }, { at: 600_000, usd: 1.5 }, { at: 660_000, usd: 1.5 }];
    expect(msUntilCap(samples, 2, 300_000)).toBeNull();
  });

  it("is 0 at the cap, and has nothing to say without a rate or a cap", () => {
    expect(msUntilCap([{ at: 0, usd: 2 }], 2, 1000)).toBe(0);
    expect(msUntilCap([{ at: 0, usd: 1 }], 2, 1000)).toBeNull();
    expect(msUntilCap([], 2, 1000)).toBeNull();
    expect(msUntilCap([{ at: 0, usd: 0 }, { at: 1000, usd: 5 }], 0, 1000)).toBeNull();
  });

  async function watch(spends: (number | null)[], capUsd: number) {
    vi.useFakeTimers();
    let clock = 0;
    const left = [...spends];
    const trips: string[] = [];
    const watcher = watchSpend(async () => (left.length ? (left.shift() as number | null) : null), capUsd, (trip) => trips.push(trip.reason), { pollMs: 30_000, windowMs: 300_000, horizonMs: 120_000, now: () => clock });
    for (let at = 0; at < spends.length + 1; at++) {
      clock += 30_000;
      await vi.advanceTimersByTimeAsync(30_000);
    }
    watcher.stop();
    return trips;
  }

  it("stops a run that's on course to pass its cap within 2 minutes", async () => {
    // $0.20 every 30 s: at $1.20, the $0.80 left is 2 minutes away.
    expect(await watch([0.6, 0.8, 1.0, 1.2, 1.4, 1.6], 2)).toEqual(["was on course to pass its $2.00 spend cap within 2 minutes, at $1.20 so far"]);
  });

  it("leaves a run alone that would take longer", async () => {
    expect(await watch([0.01, 0.02, 0.03, 0.04], 2)).toEqual([]);
  });

  it("says when the cap is reached", async () => {
    expect(await watch([2.5], 2)).toEqual(["reached its $2.00 spend cap"]);
  });

  it("leaves out spend it couldn't read, rather than guessing", async () => {
    expect(await watch([null, null, null], 2)).toEqual([]);
  });

  it("does nothing for a task with no budget, which only has the free model", async () => {
    expect(await watch([5, 10], 0)).toEqual([]);
  });
});
