import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, type Page } from "@playwright/test";
import { pathFor, routeFor, type Route } from "../src/chat/route";
import { LAYERS, ROUTE_SAMPLES, routeShape } from "../src/chat/route-samples";
import { settled } from "./support/axe";
import { ITEMS, PLAN, PLAN_CHANGES } from "./support/docs-api";
import { task } from "./support/found";
import { BEANS, HARBOUR, PLANS, QUESTION, RUNNING, serve } from "./support/home-api";
import { DESKTOP } from "./support/sizes";

/**
 * `pnpm measure`: the design harness's crawl (IA-19 reach, CD-13 words on screen, UX-16 brief elements),
 * and the list of every address the code answers (IA-18), from src/chat/route-samples.ts.
 *
 * Starts at Home and does what a person can do with a pointer: follow a link, press a button, or open a
 * menu and pick from it (two clicks). Each place's depth is the fewest clicks to reach it from Home.
 * A place is a kind of address (`Route["kind"]`), so `/settings/profile` counts as Settings. Places no
 * click reaches are then opened by address, with no depth, so their words still count. Writes
 * .design-harness/measured/crawl.json at the repo root, stamped with the commit it measured.
 * Runs only with WARPCORE_MEASURE=1: it measures, it doesn't test.
 */

const root = resolve(import.meta.dirname, "../../..");
const git = (args: string) => execSync(`git ${args}`, { cwd: root, encoding: "utf8" }).trim();
type Kind = Route["kind"];
/** A task whose changes wait for review, so the review has a way in. */
const PROPOSED = task(4, PLANS, "Tidy the harbour README", "Tidy the harbour README", {
  state: "needs_you",
  projectId: HARBOUR,
  waiting: { kind: "proposal", summary: "Tidied the README.", files: [{ path: "README.md", change: "modified" }], applyBlocked: null, applyAs: "push" },
});
/** What Synapse says about the workspace, so Home's glance (and its way to Workspace) shows. */
const GLANCE = { app: "Synapse", workspace: "Personal MBP", locked: false, state: { dot: "review", words: "1 thing for you" }, forYou: [{ tone: "review", kind: "backup", title: "Backup failed last night", detail: "Check the disk" }], handled: 4, devices: [{ name: "Personal MBP", phone: false, this: true }] };
/** Real ids from the mocks, so a place opened by address shows something. */
const IDS: Partial<Record<Kind, string>> = { session: PLANS.id, project: HARBOUR, "project-settings": HARBOUR, doc: PLAN, task: QUESTION.id, "task-review": PROPOSED.id };
const SHAPE = Object.fromEntries(Object.entries(ROUTE_SAMPLES).map(([k, s]) => [k, routeShape(pathFor(s as Route))])) as Record<Kind, string>;
/** What a person can press. Hidden ones are left out when listed. */
const PRESSABLE = 'a[href], button, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="option"], [role="link"]';
/** Never pressed: it would leave the app, or stop the crawl. */
const SKIP = /sign out|log out|download|install/i;
const MAX_PRESSES = 70;

type Control = { i: number; label: string; href: string | null; shell: boolean };
type Place = { kind: Kind; route: string; url: string; depth: number | null; way_back: boolean; names: string[]; text: string; to: Set<Kind> };

const kindOf = (url: string): Kind => {
  const u = new URL(url);
  return routeFor(u.pathname, u.search).kind;
};

/** The Library's docs and pages, which Home's stand-in API doesn't answer. Registered later, so these win. */
async function docsToo(page: Page) {
  await page.route(/\/api\/pages(\?.*)?$/, (r) => r.fulfill({ json: { items: [], more: false } }));
  await page.route(/\/api\/docs(\?.*)?$/, (r) => r.fulfill({ json: { items: ITEMS } }));
  await page.route(/\/api\/docs\/[0-9a-f-]{36}$/, (r) => {
    const listed = ITEMS.find((i) => r.request().url().includes(i.id));
    return listed ? r.fulfill({ json: { doc: listed } }) : r.fulfill({ status: 404, json: { error: { code: "not_found", message: "Gone." } } });
  });
  await page.route("**/api/workspace/glance", (r) => r.fulfill({ json: { glance: GLANCE } }));
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/diff$/, (r) => r.fulfill({ json: { diff: "--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-old\n+new\n" } }));
  await page.route(/\/api\/docs\/[0-9a-f-]{36}\/changes$/, (r) => r.fulfill({ json: { changes: r.request().url().includes(PLAN) ? PLAN_CHANGES : [] } }));
}

async function load(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
  await settled(page);
}

/** Everything pressable on screen now, numbered in document order, with whether it sits in the app's frame. */
const controls = (page: Page): Promise<Control[]> =>
  page.$$eval(PRESSABLE, (els) =>
    els
      .map((el, i) => {
        const e = el as HTMLElement;
        const shown = e.checkVisibility?.() !== false && !e.closest("[inert],[aria-hidden='true']") && !(e as HTMLButtonElement).disabled;
        const label = (e.getAttribute("aria-label") || e.innerText || e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 80);
        const href = e instanceof HTMLAnchorElement ? e.href : null;
        return shown ? { i, label, href, shell: !!e.closest("nav, header, [role='navigation'], [role='banner']") } : null;
      })
      .filter((c): c is { i: number; label: string; href: string | null; shell: boolean } => c !== null),
  );

/** Presses control `c` (found again by number and label), then says every address the app went to. */
async function press(page: Page, c: Control): Promise<string[]> {
  const went: string[] = [];
  const seen = (f: { url(): string }) => void went.push(f.url());
  page.on("framenavigated", seen);
  try {
    const all = page.locator(PRESSABLE);
    const at = all.nth(c.i);
    const label = ((await at.getAttribute("aria-label", { timeout: 500 }).catch(() => null)) || (await at.innerText({ timeout: 500 }).catch(() => "")) || (await at.textContent({ timeout: 500 }).catch(() => "")) || "").trim().replace(/\s+/g, " ").slice(0, 80);
    await (label === c.label ? at : all.filter({ hasText: c.label }).first()).click({ timeout: 2_000 });
    await page.waitForTimeout(250);
    await settled(page);
  } catch {
    /* gone or covered: no way on from it */
  } finally {
    page.off("framenavigated", seen);
  }
  return [...went, page.url()];
}

test("measure: crawl the built app for the design harness", async ({ page }) => {
  test.skip(process.env.WARPCORE_MEASURE !== "1", "measures, doesn't test: run with pnpm measure");
  test.setTimeout(30 * 60_000);
  await page.setViewportSize({ width: DESKTOP.width, height: DESKTOP.height });
  page.on("dialog", (d) => void d.dismiss());
  await serve(page, { tasks: [QUESTION, RUNNING, BEANS, PROPOSED] });
  await docsToo(page);
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const places = new Map<Kind, Place>();
  const best = new Map<Kind, { url: string; depth: number }>([["home", { url: "/", depth: 0 }]]);
  const pressedInFrame = new Set<string>();
  const ours = (u: string) => u.startsWith(origin);

  const reach = (from: Place, urls: string[], depth: number) => {
    for (const u of urls.filter(ours)) {
      const k = kindOf(u);
      if (k === from.kind) continue;
      from.to.add(k);
      const was = best.get(k);
      if (!was || depth < was.depth) best.set(k, { url: u.slice(origin.length), depth });
    }
  };

  // Fewest clicks first: always open the nearest place not yet looked at.
  for (;;) {
    const next = [...best.entries()].filter(([k]) => !places.has(k)).sort((a, b) => a[1].depth - b[1].depth)[0];
    if (!next) break;
    const [kind, { url, depth }] = next;
    await load(page, url);
    const place = await describe(page, kind, depth);
    places.set(kind, place);
    const list = (await controls(page)).filter((c) => c.label && !SKIP.test(c.label));
    // Links need no pressing: where they go is written on them.
    reach(place, list.flatMap((c) => (c.href ? [c.href] : [])), depth + 1);
    // The app's frame is the same on every place, so its buttons are pressed once, from the nearest place.
    const toPress = list.filter((c) => !c.href && !(c.shell && pressedInFrame.has(c.label))).slice(0, MAX_PRESSES);
    for (const c of toPress) {
      if (c.shell) pressedInFrame.add(c.label);
      await load(page, url);
      const before = new Set((await controls(page)).map((x) => `${x.label}|${x.href}`));
      const went = await press(page, c);
      reach(place, [...went, ...(await layers(page, c.label))], depth + 1);
      if (went.some((u) => ours(u) && kindOf(u) !== kind)) continue;
      // It opened something in place (a menu, a dialog): what that offers is one click further.
      const opened = (await controls(page)).filter((x) => x.label && !SKIP.test(x.label) && !before.has(`${x.label}|${x.href}`));
      reach(place, opened.flatMap((x) => (x.href ? [x.href] : [])), depth + 2);
      for (const o of opened.filter((x) => !x.href).slice(0, 25)) {
        await load(page, url);
        await press(page, c);
        reach(place, [...(await press(page, o)), ...(await layers(page, o.label))], depth + 2);
      }
    }
  }

  // Places no click reached: opened by address, so their words still count; their depth stays unknown.
  for (const [kind, sample] of Object.entries(ROUTE_SAMPLES) as [Kind, Route][]) {
    if (places.has(kind)) continue;
    const id = IDS[kind];
    const url = pathFor(id && "id" in sample ? ({ ...sample, id } as Route) : sample);
    await load(page, url);
    const place = await describe(page, kind, null);
    place.url = url;
    places.set(kind, place);
    for (const c of await controls(page)) if (c.href && ours(c.href)) place.to.add(kindOf(c.href));
  }

  // A way back: a Back control, or a way on to a place fewer clicks from Home.
  for (const p of places.values()) {
    p.way_back ||= [...p.to].some((k) => {
      const d = places.get(k)?.depth;
      return d !== undefined && d !== null && (p.depth === null || d < p.depth);
    });
  }

  const out = resolve(root, ".design-harness/measured");
  mkdirSync(out, { recursive: true });
  const stamp = { commit: git("rev-parse HEAD"), dirty: git("status --porcelain -- apps packages") !== "", measured_at: new Date().toISOString() };
  const routes = [...new Set(Object.values(SHAPE))].sort();
  writeFileSync(resolve(out, "routes.json"), `${JSON.stringify({ ...stamp, source: "apps/web/src/chat/route-samples.ts", routes }, null, 2)}\n`);
  const pages = [...places.values()]
    .sort((a, b) => a.route.localeCompare(b.route))
    .map(({ to, ...p }) => ({ ...p, leads_to: [...to].map((k) => SHAPE[k]).sort() }));
  writeFileSync(
    resolve(out, "crawl.json"),
    `${JSON.stringify({ ...stamp, start: "/", size: DESKTOP.name, pages }, null, 2)}\n`,
  );
  console.log(`${routes.length} routes -> .design-harness/measured/routes.json`);
  console.log(`${pages.length} places, ${pages.filter((p) => p.depth !== null).length} reached by clicking -> .design-harness/measured/crawl.json`);
});

/**
 * Places open now as a layer (LAYERS), as addresses, so reaching one counts as reaching its place. A layer
 * can load late (its code is fetched on first use), so after pressing a control named like one, wait for it.
 */
async function layers(page: Page, pressed?: string): Promise<string[]> {
  const open: string[] = [];
  for (const [kind, name] of Object.entries(LAYERS) as [Kind, string][]) {
    const layer = page.getByRole("dialog", { name, exact: true });
    if (pressed === name) await layer.waitFor({ state: "visible", timeout: 3_000 }).catch(() => {});
    if (await layer.isVisible().catch(() => false)) open.push(new URL(pathFor(ROUTE_SAMPLES[kind] as Route), page.url()).href);
  }
  return open;
}

/** What a place shows: every named thing (from the accessibility tree) and its visible text. */
async function describe(page: Page, kind: Kind, depth: number | null): Promise<Place> {
  const here = new URL(page.url());
  const names = (await page.locator("body").ariaSnapshot())
    .split("\n")
    .map((l) => l.trim().replace(/^- /, ""))
    .filter((l) => l.includes('"'));
  const text = await page.locator("body").innerText();
  // A way back: Back, or closing the layer the place opens as (New task's Close or Cancel).
  const layer = page.getByRole("dialog").getByRole("button", { name: /^(Close|Cancel)$/ });
  const back = (await page.getByRole("button", { name: /^(Back|Go back)\b/ }).or(page.getByRole("link", { name: /^(Back|Go back)\b/ })).count()) + (LAYERS[kind] ? await layer.count() : 0);
  return { kind, route: SHAPE[kind], url: here.pathname + here.search, depth, way_back: back > 0, names, text, to: new Set() };
}
