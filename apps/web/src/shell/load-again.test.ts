import { afterEach, describe, expect, it, vi } from "vitest";
import { reportDown, reportUp, resetConnection } from "../chat/connection";
import { loadAgain } from "./load-again";

/**
 * A section whose code was on its way when the network dropped is fetched again once the device is
 * back, rather than failing for good and taking the whole app down with it.
 */
describe("loadAgain", () => {
  afterEach(() => {
    vi.useRealTimers();
    resetConnection();
  });

  it("returns what arrives the first time", async () => {
    const load = vi.fn().mockResolvedValue("docs");
    await expect(loadAgain(load)).resolves.toBe("docs");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("waits for the server to answer again, then fetches again", async () => {
    reportDown();
    const load = vi.fn().mockRejectedValueOnce(new Error("Failed to fetch dynamically imported module")).mockResolvedValue("docs");
    const loaded = loadAgain(load);
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    // Still offline: no second try yet.
    await new Promise((done) => setTimeout(done, 20));
    expect(load).toHaveBeenCalledTimes(1);
    reportUp();
    await expect(loaded).resolves.toBe("docs");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("gives up after three tries while online", async () => {
    vi.useFakeTimers();
    const failure = new Error("gone from the server");
    const load = vi.fn().mockRejectedValue(failure);
    const loaded = loadAgain(load);
    const settled = expect(loaded).rejects.toBe(failure);
    await vi.runAllTimersAsync();
    await settled;
    expect(load).toHaveBeenCalledTimes(3);
  });
});
