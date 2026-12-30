// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changeWords } from "../settings/sync";
import { followNow, hear, mineNow, setFollows, thisDevice } from "./follow";
import { CHOICES_HEARD } from "./heard";

const answer = (body: unknown, status = 200) => vi.fn(async (_url: string, _init?: RequestInit) => Response.json(body, { status }));
beforeEach(() => {
  localStorage.clear();
  window.matchMedia = ((query: string) => ({ matches: false, media: query })) as never;
});
afterEach(() => vi.unstubAllGlobals());

describe("choices that follow the person", () => {
  it("sends only what was chosen, and leaves what it doesn't know as it was", () => {
    localStorage.setItem("warpcore.theme", "system");
    localStorage.setItem("warpcore.textSize", "large");
    localStorage.setItem("warpcore.sendKey", "nonsense");
    expect(mineNow({})).toEqual({ "app/text-size": "large" });
    expect(mineNow({ "app/theme": "dark", "code/later": "x" })).toEqual({ "app/theme": "system", "app/text-size": "large", "code/later": "x" });
  });

  it("takes in what changed elsewhere, but nothing it can't use", () => {
    const heard = vi.fn();
    window.addEventListener(CHOICES_HEARD, heard);
    hear({ "app/theme": "dark", "app/text-size": "enormous", "app/finish-with": "commit" });
    expect(localStorage.getItem("warpcore.theme")).toBe("dark");
    expect(localStorage.getItem("warpcore.textSize")).toBeNull();
    expect(localStorage.getItem("warpcore.code.finish")).toBe("commit");
    expect(heard).toHaveBeenCalledTimes(1);
    hear({ "app/theme": "dark" });
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(CHOICES_HEARD, heard);
  });

  it("asks with what it had last time, and keeps a change made while it waited", async () => {
    localStorage.setItem("warpcore.theme", "light");
    const ask = answer({ choices: { "app/theme": "light", "app/finish-with": "commit" } });
    vi.stubGlobal("fetch", ask);
    expect(await followNow()).toBe(true);
    expect(JSON.parse(String(ask.mock.calls[0]![1]!.body))).toEqual({ device: thisDevice(), base: {}, mine: { "app/theme": "light" } });
    vi.stubGlobal("fetch", async () => {
      localStorage.setItem("warpcore.theme", "dark");
      return Response.json({ choices: { "app/theme": "light" } });
    });
    await followNow();
    expect(localStorage.getItem("warpcore.theme")).toBe("dark");
  });

  it("stops with a server that doesn't have them, waits for one out of reach, and takes nothing in while it's off", async () => {
    vi.stubGlobal("fetch", answer({}, 404));
    expect(await followNow()).toBe(false);
    vi.stubGlobal("fetch", answer({}, 502));
    expect(await followNow()).toBe(true);
    setFollows(false);
    vi.stubGlobal("fetch", answer({ choices: { "app/theme": "dark" } }));
    await followNow();
    expect(localStorage.getItem("warpcore.theme")).toBeNull();
  });

  it("says what a change did in a few words", () => {
    expect(changeWords({ "app/theme": ["light", "dark"] })).toBe("Theme, Light to Dark");
    expect(changeWords({ "app/text-size": [null, "large"] })).toBe("Text size, Large");
    expect(changeWords({ "app/theme": ["light", "dark"], "app/text-size": [null, "large"] })).toBe("Theme, Text size");
    expect(changeWords({ "code/setting/editor.fontSize": ["13", "14"] })).toBe("editor.fontSize, 13 to 14");
    expect(changeWords({ "code/setting/files.exclude": [null, '{"**/dist":true,"**/out":true}'] })).toBe("files.exclude");
    expect(changeWords({ "code/extension/a.b": [null, "yes"], "code/extension/a.c": [null, "yes"], "code/extension/a.d": ["yes", null] })).toBe("Added 2 extensions, Removed a.d");
    expect(changeWords({ "code/setting/a": [null, "1"], "code/setting/b": [null, "1"], "code/shortcuts/mac": [null, "[]"], "app/theme": ["light", "dark"] })).toBe("Theme, 2 settings, Shortcuts");
  });
});
