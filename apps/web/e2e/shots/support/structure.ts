import type { Page } from "@playwright/test";

/**
 * A screen's visible structure, for `pnpm structure` (scripts/structure.mjs). It answers one question a picture
 * diff and a DOM check both miss: does the person looking at the screen see the groups the code has?
 *
 * A box only groups what's in it if you can see the box: a fill that differs from what's behind it, a line, or a
 * shadow. A box you can't see still moves its text (padding, gaps), and the eye reads that as odd spacing. So the
 * probe gives each piece of text the nearest box a person can see (its "surface"), and then looks at what each
 * surface holds:
 *
 * - mass: many pieces of text, tall, on one surface with nothing visible splitting them (a wall of text);
 * - edges: text on one surface starting at left edges a few pixels apart, so it reads as misaligned rather than
 *   indented, usually because an unseen box pads some of it;
 * - headings: a heading no nearer its own content than the block above it, so it doesn't read as that
 *   content's heading (the space above a heading should be clearly bigger than the space below it).
 *
 * Measures only; scripts/structure.mjs decides what counts as a finding. Warn-only during the pilot.
 */
export type Structure = {
  viewport: { width: number; height: number };
  surfaces: Surface[];
};
export type Surface = {
  /** A short CSS-ish path to the box, for finding it in the code. */
  at: string;
  kind: "page" | "fill" | "line" | "divider" | "shadow";
  box: Box;
  /** Pieces of text whose nearest visible box is this one. */
  items: number;
  /** Of those, labels and hints of form fields: a field's input is its visible box, so they don't add to a mass. */
  fields: number;
  /** Lines of text among them. */
  lines: number;
  /** Top of the first to bottom of the last. */
  span: number;
  /** Left edges the text starts at, rounded, with how many pieces start there. */
  edges: Record<string, number>;
  /** Headings whose space above isn't clearly more than the space below. */
  loose: { text: string; above: number; below: number }[];
  /** Vertical gaps between stacked pieces of text, rounded to 2px, counted. */
  gaps: Record<string, number>;
  /** The first words on the surface, so a person knows which one it is. */
  sample: string;
};
type Box = { x: number; y: number; w: number; h: number };

export async function structure(page: Page): Promise<Structure> {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    type RGBA = [number, number, number, number];
    const parse = (v: string): RGBA => {
      const m = v.match(/rgba?\(([^)]+)\)/);
      if (!m?.[1]) return [0, 0, 0, 0];
      const [r = 0, g = 0, b = 0, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [r, g, b, a];
    };
    const lum = ([r, g, b]: RGBA) => {
      const c = (x: number) => {
        x /= 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
    };
    const ratio = (a: RGBA, b: RGBA) => {
      const [x, y] = [lum(a), lum(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    const over = (top: RGBA, under: RGBA): RGBA => {
      const a = top[3];
      return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1];
    };

    // Contrast ratio below which a fill or line is as good as not there. Low, because dark grounds sit close together:
    // Warpcore's dark cards are about 1.06 against the page and still read as cards.
    const SEEN = 1.04;

    // What colour an element paints over: its own fill laid over whatever its parent paints.
    const painted = new Map<Element, RGBA>();
    const paint = (el: Element | null): RGBA => {
      if (!el) return [255, 255, 255, 1];
      const known = painted.get(el);
      if (known) return known;
      const own = parse(getComputedStyle(el).backgroundColor);
      const under = paint(el.parentElement);
      const out = own[3] > 0 ? over(own, under) : under;
      painted.set(el, out);
      return out;
    };

    // Box shadows, one by one: Unicron draws its hairlines (rule-t, rule-b, …) as inset shadows, and stacks empty
    // transparent layers in front, so the computed value is a list. Which sides a shadow draws a visible line on,
    // and whether it is a real drop shadow.
    const shadows = (el: Element, mine: RGBA) => {
      const out = { sides: new Set<string>(), drop: false, ring: false };
      const value = getComputedStyle(el).boxShadow;
      if (value === "none") return out;
      for (const layer of value.split(/,(?![^(]*\))/)) {
        const color = layer.match(/rgba?\([^)]+\)/)?.[0] ?? "";
        const c = parse(color);
        if (c[3] === 0 || ratio(over(c, mine), mine) < SEEN) continue;
        const [x = 0, y = 0, blur = 0, spread = 0] = (layer.replace(color, "").match(/-?[\d.]+px/g) ?? []).map(parseFloat);
        if (!layer.includes("inset")) {
          if (blur > 0 || x || y) out.drop = true;
          else if (spread > 0) out.ring = true;
          continue;
        }
        if (spread > 0 && !x && !y) out.ring = true;
        if (y > 0) out.sides.add("Top");
        if (y < 0) out.sides.add("Bottom");
        if (x > 0) out.sides.add("Left");
        if (x < 0) out.sides.add("Right");
      }
      return out;
    };
    const lineSides = (el: Element) => {
      const s = getComputedStyle(el);
      const mine = paint(el);
      const sides = new Set<string>(
        (["Top", "Right", "Bottom", "Left"] as const).filter(
          (side) => parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== "none" && ratio(over(parse(s[`border${side}Color`]), mine), mine) >= SEEN,
        ),
      );
      const sh = shadows(el, mine);
      for (const side of sh.sides) sides.add(side);
      return { sides, drop: sh.drop, ring: sh.ring };
    };

    // Can a person see this box's edge? A fill unlike what's behind it, a line round it, or a shadow. A hairline on
    // one side, or a neighbour's hairline facing it, is a divider: it splits a list into rows.
    const seen = new Map<Element, Surface["kind"] | null>();
    const visible = (el: Element): Surface["kind"] | null => {
      if (seen.has(el)) return seen.get(el) ?? null;
      let kind: Surface["kind"] | null = null;
      const box = el.getBoundingClientRect();
      if (box.width >= 8 && box.height >= 8) {
        const mine = paint(el);
        const behind = paint(el.parentElement);
        const { sides, drop, ring } = lineSides(el);
        const prev = el.previousElementSibling;
        const next = el.nextElementSibling;
        const facing = (prev && lineSides(prev).sides.has("Bottom")) || (next && lineSides(next).sides.has("Top"));
        if (parse(getComputedStyle(el).backgroundColor)[3] > 0 && ratio(mine, behind) >= SEEN) kind = "fill";
        else if (sides.size >= 3 || ring) kind = "line";
        else if (drop) kind = "shadow";
        else if (sides.size > 0 || facing) kind = "divider";
      }
      seen.set(el, kind);
      return kind;
    };

    const path = (el: Element) => {
      const parts: string[] = [];
      for (let e: Element | null = el; e && e !== document.body && parts.length < 4; e = e.parentElement) {
        const cls = Array.from(e.classList).filter((c) => !/^(svelte|css|_)-?[a-z0-9]{5,}$/i.test(c)).slice(0, 2);
        const role = e.getAttribute("role");
        parts.unshift(`${e.tagName.toLowerCase()}${role ? `[role=${role}]` : ""}${cls.map((c) => `.${c}`).join("")}`);
      }
      return parts.join(" > ");
    };

    // Every piece of text a person can see: its element, the box its glyphs take, and whether it's a heading.
    type Item = { el: Element; box: Box; lines: number; heading: boolean; text: string };
    const items = new Map<Element, Item>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim();
      const el = n.parentElement;
      if (!text || !el) continue;
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || Number(s.opacity) === 0 || el.closest("[aria-hidden=true], svg, script, style")) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw);
      if (!rects.length) continue;
      const x = Math.min(...rects.map((r) => r.left));
      const y = Math.min(...rects.map((r) => r.top));
      const box = { x, y, w: Math.max(...rects.map((r) => r.right)) - x, h: Math.max(...rects.map((r) => r.bottom)) - y };
      // Hidden behind a sheet or dialog: whatever is on top at its middle isn't it.
      const top = document.elementFromPoint(Math.min(vw - 1, box.x + Math.min(box.w / 2, 8)), Math.min(vh - 1, box.y + box.h / 2));
      if (top && !el.contains(top) && !top.contains(el)) continue;
      const lines = new Set(rects.map((r) => Math.round(r.top))).size;
      const had = items.get(el);
      if (had) {
        const x2 = Math.min(had.box.x, box.x);
        const y2 = Math.min(had.box.y, box.y);
        had.box = { x: x2, y: y2, w: Math.max(had.box.x + had.box.w, box.x + box.w) - x2, h: Math.max(had.box.y + had.box.h, box.y + box.h) - y2 };
        had.lines += lines;
        had.text += ` ${text}`;
        continue;
      }
      // Bold words inside prose (an answer, a doc) are emphasis, not a heading.
      const heading =
        !el.closest("[contenteditable=true], [data-slot=prose], label") &&
        (!!el.closest("h1,h2,h3,h4,h5,h6,[role=heading]") || (Number(s.fontWeight) >= 600 && text.length <= 40 && !el.closest("button,a,[role=button],[role=tab],[role=link]")));
      items.set(el, { el, box, lines, heading, text });
    }

    // A value truncated in the middle paints as two pieces side by side; they are one piece of text to a reader.
    const all = Array.from(items.values()).sort((p, q) => p.box.y - q.box.y || p.box.x - q.box.x);
    const pieces: Item[] = [];
    for (const it of all) {
      const join = pieces.find((p) => Math.abs(p.box.y - it.box.y) <= 2 && Math.abs(p.box.h - it.box.h) <= 2 && it.box.x - (p.box.x + p.box.w) >= -1 && it.box.x - (p.box.x + p.box.w) <= 2);
      if (join) {
        join.box.w = it.box.x + it.box.w - join.box.x;
        join.text += it.text;
      } else pieces.push(it);
    }

    // Each piece of text belongs to the nearest box a person can see.
    const ownerOf = new Map<Item, Element>();
    const kindOf = new Map<Element, Surface["kind"]>([[document.body, "page"]]);
    for (const item of pieces) {
      let owner: Element = document.body;
      for (let e = item.el.parentElement; e && e !== document.body; e = e.parentElement) {
        const k = visible(e);
        if (k) {
          owner = e;
          kindOf.set(e, k);
          break;
        }
      }
      ownerOf.set(item, owner);
    }

    // Stacked = the nearest piece below (or above) that shares some width with this one, whatever box it is in.
    const overlaps = (p: Item, q: Item, slack = 0) => q.box.x < p.box.x + p.box.w + slack && p.box.x < q.box.x + q.box.w + slack;
    const below = (i: number) => {
      const p = pieces[i];
      return p ? (pieces.slice(i + 1).find((q) => q.box.y >= p.box.y + p.box.h - 1 && overlaps(p, q)) ?? null) : null;
    };
    const above = (i: number) => {
      const p = pieces[i];
      return p ? (pieces.slice(0, i).reverse().find((q) => q.box.y + q.box.h <= p.box.y + 1 && overlaps(p, q, 120)) ?? null) : null;
    };
    const controls = Array.from(document.querySelectorAll("input:not([type=hidden]),textarea,select,[contenteditable=true],[role=textbox],[role=combobox]"))
      .map((c) => c.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
    const gapsOf = new Map<Element, Record<string, number>>();
    const looseOf = new Map<Element, Surface["loose"]>();
    pieces.forEach((it, i) => {
      const owner = ownerOf.get(it) ?? document.body;
      const next = below(i);
      if (next && ownerOf.get(next) === owner) {
        const gaps = gapsOf.get(owner) ?? {};
        const g = Math.round((next.box.y - (it.box.y + it.box.h)) / 2) * 2;
        gaps[g] = (gaps[g] ?? 0) + 1;
        gapsOf.set(owner, gaps);
      }
      if (!it.heading) return;
      // A heading has its row to itself, but for an action at the end of it. A bold label beside a value (a field
      // row) or in a row of chips or tabs isn't one.
      const crowded = pieces.some((o) => o !== it && o.box.y < it.box.y + it.box.h && it.box.y < o.box.y + o.box.h && !o.el.closest("button,a,[role=button],[role=link]"));
      const prev = above(i);
      const after = pieces.slice(i + 1).find((q) => q.box.y >= it.box.y + it.box.h - 1 && overlaps(it, q, 120));
      // A folded section has nothing under it to be near.
      if (it.el.closest("h1,h2,h3,h4,h5,h6,[role=heading]")?.querySelector("[aria-expanded=false]") || it.el.closest("[aria-expanded=false]")) return;
      if (crowded || !prev || !after) return;
      // A field's label sits over its input, which has no text of its own; that's a label, not a heading.
      if (controls.some((c) => c.top >= it.box.y + it.box.h - 2 && c.top < after.box.y && overlaps(it, { ...it, box: { x: c.left, y: c.top, w: c.width, h: c.height } }, 120))) return;
      // Measured to the edge a person sees: a neighbour inside a card counts from the card's edge, not its text.
      const edge = (q: Item) => {
        for (let o: Element | null = ownerOf.get(q) ?? null; o && o !== owner && o !== document.body; o = o.parentElement) {
          if (o.contains(it.el)) return null;
          const k = visible(o);
          if (k === "fill" || k === "line" || k === "shadow") return o.getBoundingClientRect();
        }
        return null;
      };
      const up = it.box.y - (edge(prev)?.bottom ?? prev.box.y + prev.box.h);
      const down = (edge(after)?.top ?? after.box.y) - (it.box.y + it.box.h);
      // Under 8px above, it's the second line of a title (an eyebrow and its title), not a section start.
      if (up >= 8 && down > 0 && up < down * 1.5) {
        const loose = looseOf.get(owner) ?? [];
        loose.push({ text: it.text.slice(0, 40), above: Math.round(up), below: Math.round(down) });
        looseOf.set(owner, loose);
      }
    });

    // A label just above a field, or a hint just below one, or anything inside a label.
    const isField = (it: Item) =>
      !!it.el.closest("label") ||
      controls.some((c) => overlaps(it, { ...it, box: { x: c.left, y: c.top, w: c.width, h: c.height } }) && ((c.top >= it.box.y + it.box.h - 2 && c.top - (it.box.y + it.box.h) <= 16) || (it.box.y >= c.bottom - 2 && it.box.y - c.bottom <= 12)));

    const surfaces: Surface[] = [];
    for (const owner of new Set(ownerOf.values())) {
      const list = pieces.filter((it) => ownerOf.get(it) === owner);
      const r = owner.getBoundingClientRect();
      const edges: Record<string, number> = {};
      for (const it of list) edges[Math.round(it.box.x)] = (edges[Math.round(it.box.x)] ?? 0) + 1;
      const top = Math.min(...list.map((it) => it.box.y));
      const bottom = Math.max(...list.map((it) => it.box.y + it.box.h));
      const shown = { x: Math.max(0, r.x), y: Math.max(0, r.y), w: Math.min(vw, r.right) - Math.max(0, r.x), h: Math.min(vh, r.bottom) - Math.max(0, r.y) };
      surfaces.push({
        at: owner === document.body ? "body" : path(owner),
        // A box that fills the screen is the page, whatever paints it (a phone sheet, a full-screen dialog).
        kind: shown.w * shown.h >= 0.9 * vw * vh ? "page" : (kindOf.get(owner) ?? "page"),
        box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        items: list.length,
        fields: list.filter(isField).length,
        lines: list.reduce((n, it) => n + it.lines, 0),
        span: Math.round(bottom - top),
        edges,
        loose: looseOf.get(owner) ?? [],
        gaps: gapsOf.get(owner) ?? {},
        sample: list
          .slice(0, 4)
          .map((it) => it.text.slice(0, 24))
          .join(" · "),
      });
    }
    surfaces.sort((a, b) => b.items - a.items);
    return { viewport: { width: vw, height: vh }, surfaces };
  });
}
