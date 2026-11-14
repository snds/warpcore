import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHECK_MS, createBuildWatch, HIDDEN_MS, IDLE_MS, readBuild, type WatchEnv } from "./build-watch";

describe("readBuild", () => {
  it("reads the build a build.json names", () => {
    expect(readBuild('{"build":"2c8d5fba86553f02"}\n')).toBe("2c8d5fba86553f02");
  });

  it("can't tell from anything else, and never calls it new", () => {
    // A sign-in page, an error page, a proxy's page.
    expect(readBuild("<!doctype html><title>Sign in</title>")).toBeNull();
    expect(readBuild("")).toBeNull();
    expect(readBuild("null")).toBeNull();
    expect(readBuild('"2c8d5fba86553f02"')).toBeNull();
    expect(readBuild('{"build":""}')).toBeNull();
    expect(readBuild('{"build":7}')).toBeNull();
    expect(readBuild('{"build":"<script>"}')).toBeNull();
    expect(readBuild('{"version":"0.1.0"}')).toBeNull();
  });
});

function setVisible(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("the build watch", () => {
  let served: string | null;
  let fails: boolean;
  let canReload: boolean;
  let auto: boolean;
  let reloadedFor: string | null;
  let reload: ReturnType<typeof vi.fn<() => void>>;
  let fetchBuild: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
  let watch: ReturnType<typeof createBuildWatch>;

  const make = (running: string | null = "old") => {
    const env: WatchEnv = {
      running,
      fetchBuild,
      now: () => Date.now(),
      canReload: () => canReload,
      auto: () => auto,
      reload,
      firstReloadFor: (build) => {
        if (reloadedFor === build) return false;
        reloadedFor = build;
        return true;
      },
    };
    watch = createBuildWatch(env);
    return watch;
  };
  /** Lets a look at build.json finish. */
  const settle = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
    served = "old";
    fails = false;
    canReload = true;
    auto = true;
    reloadedFor = null;
    reload = vi.fn<() => void>();
    fetchBuild = vi.fn(async () => {
      if (fails) throw new Error("offline");
      return served;
    });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  });

  afterEach(() => {
    watch?.stop();
    vi.useRealTimers();
  });

  it("looks at load, and shows nothing while the build is current", async () => {
    make().start();
    await settle();
    expect(fetchBuild).toHaveBeenCalledTimes(1);
    expect(watch.get()).toEqual({ running: "old", offered: null, blocked: false });
    expect(reload).not.toHaveBeenCalled();
  });

  it("watches nothing on a dev server, which has no build", async () => {
    make(null).start();
    await settle();
    await vi.advanceTimersByTimeAsync(CHECK_MS * 2);
    expect(fetchBuild).not.toHaveBeenCalled();
  });

  it("looks again every 15 minutes in view, when it comes back into view, and when the connection returns", async () => {
    make().start();
    await settle();
    await vi.advanceTimersByTimeAsync(CHECK_MS - 60_000);
    expect(fetchBuild).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchBuild).toHaveBeenCalledTimes(2);

    setVisible("hidden");
    await vi.advanceTimersByTimeAsync(CHECK_MS * 2);
    expect(fetchBuild).toHaveBeenCalledTimes(2);
    setVisible("visible");
    await settle();
    expect(fetchBuild).toHaveBeenCalledTimes(3);

    window.dispatchEvent(new Event("online"));
    await settle();
    expect(fetchBuild).toHaveBeenCalledTimes(4);
  });

  it("in view and in use, a new build is only offered", async () => {
    const heard = vi.fn();
    make().subscribe(heard);
    watch.start();
    await settle();
    served = "new";
    await watch.checkNow();
    expect(watch.get().offered).toBe("new");
    expect(heard).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it("an answer that can't be read, or a failed look, changes nothing", async () => {
    make().start();
    await settle();
    served = null;
    await watch.checkNow();
    fails = true;
    await watch.checkNow();
    expect(watch.get().offered).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads by itself once nobody has touched the page for 5 minutes", async () => {
    make().start();
    await settle();
    served = "new";
    await watch.checkNow();
    await vi.advanceTimersByTimeAsync(IDLE_MS - 60_000);
    expect(reload).not.toHaveBeenCalled();
    // Someone touches it: the wait starts over.
    window.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(IDLE_MS - 60_000);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("counts scrolling with the wheel as use: someone reading isn't away", async () => {
    make().start();
    await settle();
    served = "new";
    await watch.checkNow();
    await vi.advanceTimersByTimeAsync(IDLE_MS - 60_000);
    window.dispatchEvent(new Event("wheel"));
    await vi.advanceTimersByTimeAsync(IDLE_MS - 60_000);
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads by itself once the tab has been hidden for a minute", async () => {
    make().start();
    await settle();
    served = "new";
    await watch.checkNow();
    setVisible("hidden");
    await vi.advanceTimersByTimeAsync(HIDDEN_MS - 31_000);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(61_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("coming back after a minute away to a new build reloads; after a moment away it only offers", async () => {
    make().start();
    await settle();
    setVisible("hidden");
    served = "new";
    await vi.advanceTimersByTimeAsync(5_000);
    setVisible("visible");
    await settle();
    expect(watch.get().offered).toBe("new");
    expect(reload).not.toHaveBeenCalled();

    setVisible("hidden");
    await vi.advanceTimersByTimeAsync(HIDDEN_MS - 1);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    setVisible("visible");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("waits while work would be lost, and reloads once it wouldn't", async () => {
    canReload = false;
    make().start();
    await settle();
    served = "new";
    await watch.checkNow();
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(reload).not.toHaveBeenCalled();
    expect(watch.get().offered).toBe("new");
    canReload = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("never reloads by itself with updating turned off", async () => {
    auto = false;
    make().start();
    await settle();
    served = "new";
    await watch.checkNow();
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(reload).not.toHaveBeenCalled();
    expect(watch.get().offered).toBe("new");
  });

  it("reloads for a build once: a deploy that doesn't land can't loop", async () => {
    reloadedFor = "new";
    make().start();
    await settle();
    served = "new";
    await watch.checkNow();
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(reload).not.toHaveBeenCalled();
    expect(watch.get().offered).toBe("new");
  });

  it("Reload reloads at once, whatever the moment", async () => {
    canReload = false;
    make().start();
    await settle();
    watch.reload();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("takes the offer back if the server goes back to this build", async () => {
    make().start();
    await settle();
    served = "new";
    await watch.checkNow();
    served = "old";
    await watch.checkNow();
    expect(watch.get()).toEqual({ running: "old", offered: null, blocked: false });
  });

  describe("when a lazy file fails to load", () => {
    it("reloads at once for a new build, when nothing would be lost", async () => {
      make().start();
      await settle();
      served = "new";
      await expect(watch.lazyFileFailed()).resolves.toBe(true);
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it("says Reload to continue when work would be lost", async () => {
      canReload = false;
      make().start();
      await settle();
      served = "new";
      await expect(watch.lazyFileFailed()).resolves.toBe(true);
      expect(reload).not.toHaveBeenCalled();
      expect(watch.get()).toEqual({ running: "old", offered: "new", blocked: true });
      // And goes as soon as it wouldn't, without waiting for a quiet moment.
      canReload = true;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it("leaves any other failure alone: the build is the same, or can't be told", async () => {
      make().start();
      await settle();
      await expect(watch.lazyFileFailed()).resolves.toBe(false);
      fails = true;
      await expect(watch.lazyFileFailed()).resolves.toBe(false);
      expect(reload).not.toHaveBeenCalled();
      expect(watch.get().blocked).toBe(false);
    });
  });
});
