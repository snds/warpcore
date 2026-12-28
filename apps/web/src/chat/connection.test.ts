import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const answers = vi.fn<typeof fetch>();
const flush = () => new Promise((done) => setTimeout(done));

/** A fresh copy each time: it reads where it is as it loads. */
async function start({ desktop, host }: { desktop: boolean; host: string }) {
  vi.resetModules();
  vi.stubGlobal("location", { hostname: host });
  if (desktop) vi.stubGlobal("__TAURI_INTERNALS__", {});
  return import("./connection");
}

beforeEach(() => {
  vi.stubGlobal("fetch", answers);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  answers.mockReset();
});

describe("with no network", () => {
  it("the desktop app's own server is still there", async () => {
    answers.mockResolvedValue(new Response());
    const { isOnline, networkUp } = await start({ desktop: true, host: "127.0.0.1" });
    expect([isOnline(), networkUp()]).toEqual([true, true]);
    window.dispatchEvent(new Event("offline"));
    await flush();
    expect(isOnline()).toBe(true);
  });

  it("says so once that server doesn't answer", async () => {
    answers.mockRejectedValue(new TypeError("refused"));
    const { isOnline } = await start({ desktop: true, host: "127.0.0.1" });
    window.dispatchEvent(new Event("offline"));
    await flush();
    expect(isOnline()).toBe(false);
  });

  it.each([
    { desktop: true, host: "warpcore.example.com" },
    { desktop: false, host: "127.0.0.1" },
  ])("a server elsewhere, or a browser, is offline at once: $host", async (at) => {
    const { isOnline, networkUp } = await start(at);
    expect([isOnline(), networkUp()]).toEqual([false, false]);
  });
});
