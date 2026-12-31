import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openSignIn, signsInOutside } from "./open-sign-in";

const PAGE = "https://linear.app/oauth/authorize?state=a";
const assign = vi.fn();
const fetched = vi.fn();
const at = (hostname: string) => {
  vi.stubGlobal("location", { hostname, assign });
  vi.stubGlobal("__TAURI_INTERNALS__", {});
};
beforeEach(() => {
  assign.mockReset();
  fetched.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => vi.unstubAllGlobals());

it("on this computer's own server, opens the person's browser and leaves the window alone", async () => {
  at("127.0.0.1");
  expect(await openSignIn(PAGE)).toBe(true);
  expect(fetched).toHaveBeenCalledWith("/api/this-computer/browser", expect.objectContaining({ body: JSON.stringify({ url: PAGE }) }));
  expect(assign).not.toHaveBeenCalled();
});

it("goes there itself on a server, or when the browser didn't open", async () => {
  at("warpcore.example.com");
  expect(await openSignIn(PAGE)).toBe(false);
  expect(fetched).not.toHaveBeenCalled();
  at("127.0.0.1");
  fetched.mockResolvedValue({ ok: false });
  expect(await openSignIn(PAGE)).toBe(false);
  expect(assign).toHaveBeenCalledTimes(2);
});

it("pointed at a server elsewhere, has the desktop app open the person's browser", async () => {
  at("warpcore.example.com");
  const open = vi.fn();
  vi.stubGlobal("open", open);
  expect(signsInOutside()).toBe(false);
  vi.stubGlobal("__WARPCORE_BROWSER__", true);
  expect(signsInOutside()).toBe(true);
  expect(await openSignIn(PAGE)).toBe(true);
  expect(open).toHaveBeenCalledWith(PAGE, "_blank", "noopener");
  expect(assign).not.toHaveBeenCalled();
});
