import type { Page } from "@playwright/test";

/**
 * A screen's style fingerprint, for `pnpm drift` (scripts/drift.mjs): every distinct value the visible screen
 * paints with, counted. Fonts, type steps, colours, fills, lines, corner radii, shadows, spacing, and the left
 * edges text lines up on. Two fingerprints of the same screen differ only when what the screen agrees on has
 * changed, which a picture diff either misses or buries in anti-aliasing noise.
 *
 * Taken from Ghost's steering-control (github.com/block/ghost), which scores whether runs agree on accent, radius
 * and font stack; here it is per screen and per iteration instead of per run.
 */
export type Fingerprint = Record<Category, Record<string, number>>;
export type Category = "fonts" | "type" | "colors" | "fills" | "lines" | "radii" | "shadows" | "spacing" | "edges";

export async function fingerprint(page: Page): Promise<Fingerprint> {
  return page.evaluate(() => {
    const out: Record<string, Record<string, number>> = {};
    for (const c of ["fonts", "type", "colors", "fills", "lines", "radii", "shadows", "spacing", "edges"]) out[c] = {};
    const add = (c: string, v: string) => {
      const counts = (out[c] ??= {});
      counts[v] = (counts[v] ?? 0) + 1;
    };
    const px = (v: string) => (v === "normal" ? v : `${Math.round(parseFloat(v) * 10) / 10}`);
    const clear = (v: string) => v === "rgba(0, 0, 0, 0)" || v === "transparent";
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      const box = el.getBoundingClientRect();
      if (box.width < 1 || box.height < 1 || box.bottom < 0 || box.right < 0 || box.top > vh || box.left > vw) continue;
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0) continue;

      // Text this element paints itself, not its children's.
      const ownText = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      if (ownText) {
        add("fonts", (s.fontFamily.split(",")[0] ?? "").replace(/["']/g, "").trim());
        add("type", `${px(s.fontSize)}/${px(s.lineHeight)} ${s.fontWeight}${s.textTransform === "uppercase" ? " caps" : ""}`);
        add("colors", s.color);
        add("edges", `${Math.round(box.left)}`);
      }
      if (!clear(s.backgroundColor)) add("fills", s.backgroundColor);
      for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
        if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== "none" && !clear(s[`border${side}Color`])) {
          add("lines", `${px(s[`border${side}Width`])} ${s[`border${side}Color`]}`);
        }
      }
      if (parseFloat(s.borderTopLeftRadius) > 0) add("radii", px(s.borderTopLeftRadius));
      if (s.boxShadow !== "none") add("shadows", s.boxShadow);
      for (const v of [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft, s.rowGap, s.columnGap]) {
        if (v && v !== "normal" && parseFloat(v) > 0) add("spacing", px(v));
      }
    }
    return out as Record<string, Record<string, number>>;
  }) as Promise<Fingerprint>;
}
