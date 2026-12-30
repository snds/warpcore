import { describe, expect, it } from "vitest";
import { asText, colorTheme, contrast, hex } from "./look";
import icons from "./icons/ui.json";

describe("VS Code's themes", () => {
  it.each(["light", "dark"] as const)("draws %s with the app's own colors, all in hex", (mode) => {
    const { colors, tokenColors } = colorTheme(mode);
    expect(colors["editor.background"]).toBe(hex("--surface-ground", mode));
    expect(colors["button.background"]).toBe(mode === "light" ? "#4F46E5" : "#5B54E8");
    for (const color of [...Object.values(colors), ...tokenColors.map((it) => it.settings.foreground)]) expect(color).toMatch(/^#[\dA-F]{6}([\dA-F]{2})?$/i);
  });

  it.each(["light", "dark"] as const)("keeps every color of code easy to read in %s", (mode) => {
    const { colors, tokenColors } = colorTheme(mode);
    for (const { scope, settings } of tokenColors) expect(contrast(settings.foreground, colors["editor.background"]!), scope.join()).toBeGreaterThanOrEqual(4.5);
    expect(contrast(asText("--text-faint", mode), colors["editor.background"]!)).toBeGreaterThanOrEqual(4.5);
  });

  it("has a drawing in its font for every icon it names", () => {
    const ids = new Set(icons.fonts.map((it) => it.id));
    expect(Object.entries(icons.iconDefinitions).filter(([, it]) => !ids.has(it.fontId))).toEqual([]);
  });
});
