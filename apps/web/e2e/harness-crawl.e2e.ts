import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ConnectedApp } from "@warpcore/contracts";
import { test, type Browser, type CDPSession, type Page, type Request } from "@playwright/test";
import { pathFor, routeFor, type Route } from "../src/chat/route";
import { LAYERS, ROUTE_SAMPLES, routeShape } from "../src/chat/route-samples";
import { settled } from "./support/axe";
import { ITEMS, PLAN, PLAN_CHANGES } from "./support/docs-api";
import { task } from "./support/found";
import { BEANS, HARBOUR, PLANS, QUESTION, RUNNING, serve } from "./support/home-api";
import { APP_ORIGIN } from "./support/ports";
import { standIn } from "./shots/world";
import { DESKTOP, PHONE, type Size } from "./support/sizes";

/**
 * `pnpm measure`: the design harness's crawl (IA-19 reach, CD-13 words on screen, UX-16 brief elements),
 * and the list of every address the code answers (IA-18), from src/chat/route-samples.ts.
 *
 * Starts at Home and does what a person can do with a pointer: follow a link, press a button, or open a
 * menu and pick from it (two clicks). Each place's depth is the fewest clicks to reach it from Home.
 * A place is a kind of address (`Route["kind"]`), so `/settings/profile` counts as Settings. Places no
 * click reaches are then opened by address, with no depth, so their words still count. A tab, dialog, menu
 * or list item that opens in place is written down under its place as `opened`, with what was new on screen.
 * Done twice, on a laptop and on a phone: .design-harness/measured/crawl.json and crawl.phone.json at the
 * repo root, stamped with the commit they measured.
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
const SYNAPSE = ConnectedApp.parse({ id: "synapse", name: "Synapse", where: "this-computer" });
/** Real ids from the mocks, so a place opened by address shows something. */
const IDS: Partial<Record<Kind, string>> = { session: PLANS.id, project: HARBOUR, "project-settings": HARBOUR, doc: PLAN, task: QUESTION.id, "task-review": PROPOSED.id };
const SHAPE = Object.fromEntries(Object.entries(ROUTE_SAMPLES).map(([k, s]) => [k, routeShape(pathFor(s as Route))])) as Record<Kind, string>;
/** What a person can press. Hidden ones are left out when listed. */
const PRESSABLE = 'a[href], button, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="option"], [role="link"], [role="radio"], [role="treeitem"], summary';
/** Never pressed: it would leave the app, or stop the crawl. */
const SKIP = /sign out|log out|download|install/i;
const MAX_PRESSES = 70;
/** How much of what one control opened is pressed in turn. */
const MAX_OFFERS = 25;
/** Browsers working at once, at each size. */
const VISITORS = 4;

type Control = { i: number; role: string; label: string; href: string | null; shell: boolean };
/** What a tab, dialog, menu or list item showed when it was opened in place. `by` is its role and name. */
type Opened = { by: string; names: string[]; text: string };
type Place = { kind: Kind; route: string; url: string; depth: number | null; way_back: boolean; names: string[]; text: string; opened: Opened[]; to: Set<Kind>; near: Set<Kind> };
/** A screen: its named things and its lines of text. */
type Shown = { names: string[]; text: string };
/** What pressing one control led to: addresses by how many clicks from the place, and what opened in place. */
type Found = { near: string[]; far: string[]; opened: Opened[] };

const kindOf = (url: string): Kind => {
  const u = new URL(url);
  return routeFor(u.pathname, u.search).kind;
};
const by = (c: Control) => `${c.role} ${c.label}`;

/** The Library's docs and pages, which Home's stand-in API doesn't answer. Registered later, so these win. */
async function docsToo(page: Page) {
  await page.route(/\/api\/pages(\?.*)?$/, (r) => r.fulfill({ json: { items: [], more: false } }));
  await page.route(/\/api\/docs(\?.*)?$/, (r) => r.fulfill({ json: { items: ITEMS } }));
  await page.route(/\/api\/docs\/[0-9a-f-]{36}$/, (r) => {
    const listed = ITEMS.find((i) => r.request().url().includes(i.id));
    return listed ? r.fulfill({ json: { doc: listed } }) : r.fulfill({ status: 404, json: { error: { code: "not_found", message: "Gone." } } });
  });
  // Synapse is connected, which is where Settings leads to Workspace from.
  await page.route("**/api/connectors", (r) => r.fulfill({ json: { connectors: [], apps: [SYNAPSE] } }));
  // None added of its own, and no phone to send notices to.
  await page.route("**/api/experts", (r) => r.fulfill({ json: { experts: [] } }));
  await page.route("**/api/skills", (r) => r.fulfill({ json: { skills: [] } }));
  await page.route("**/api/push", (r) => r.fulfill({ json: { publicKey: null } }));
  await page.route("**/api/workspace/glance", (r) => r.fulfill({ json: { glance: GLANCE } }));
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/diff$/, (r) => r.fulfill({ json: { diff: "--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-old\n+new\n" } }));
  await page.route(/\/api\/docs\/[0-9a-f-]{36}\/changes$/, (r) => r.fulfill({ json: { changes: r.request().url().includes(PLAN) ? PLAN_CHANGES : [] } }));
}

/** In ms. Longer than the 300 ms React can hold back a part that has just loaded, or that part reads as missing. */
const QUIET = 350;

/**
 * Waits until nothing on the page has changed for QUIET, every answer it asked for has come and the last is as
 * old, and it has stopped moving. On a busy machine an answer can take longer than the quiet, and a page
 * read before it came would be missing what it leads to. Quicker than Playwright's networkidle, whose half second
 * on every press adds up, and surer: an answer can arrive well before it's drawn. A clock that ticks each second
 * still leaves a gap.
 */
async function still(page: Page) {
  const until = Date.now() + 10_000;
  do {
    await page.evaluate(
      ([most, quietFor]) =>
        new Promise<void>((done) => {
          const end = () => (watch.disconnect(), clearTimeout(quiet), clearTimeout(last), done());
          let quiet = setTimeout(end, quietFor);
          const last = setTimeout(end, most);
          const watch = new MutationObserver(() => (clearTimeout(quiet), (quiet = setTimeout(end, quietFor))));
          watch.observe(document, { subtree: true, childList: true, characterData: true });
        }),
      [Math.max(QUIET, until - Date.now()), QUIET] as const,
    );
  } while (Date.now() < until && (waitingOn.get(page)!.size > 0 || Date.now() - (lastAsked.get(page) ?? 0) < QUIET));
  if (Date.now() >= until) console.log(`never still: ${page.url()}, waiting on ${[...waitingOn.get(page)!].map((r) => r.url()).join(" ") || "the page"}`);
  await settled(page);
}
const lastAsked = new WeakMap<Page, number>();
/** What the page has asked for and not been answered yet. */
const waitingOn = new WeakMap<Page, Set<Request>>();

/** Opens an address as a first visit: nothing kept from the press before, so the order of presses changes nothing. */
async function load(page: Page, url: string) {
  await page.goto("about:blank");
  waitingOn.get(page)!.clear();
  await forget(page);
  await page.goto(url);
  await still(page);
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
        const role = e.getAttribute("role") ?? (href ? "link" : "button");
        return shown ? { i, role, label, href, shell: !!e.closest("nav, header, [role='navigation'], [role='banner']") } : null;
      })
      .filter((c): c is Control => c !== null),
  );

/** Presses control `c` (found again by role and label), then says every address the app went to. Null when it couldn't be pressed. */
async function press(page: Page, c: Control): Promise<string[] | null> {
  const same = (await controls(page)).filter((x) => x.role === c.role && x.label === c.label);
  const at = same.find((x) => x.i === c.i) ?? same[0];
  if (!at) return null;
  const went: string[] = [];
  const seen = (f: { url(): string }) => void went.push(f.url());
  page.on("framenavigated", seen);
  try {
    await page.locator(PRESSABLE).nth(at.i).click({ timeout: 3_000 });
    await page.waitForTimeout(50);
    await still(page);
  } catch {
    return null; // covered, or gone while it was pressed
  } finally {
    page.off("framenavigated", seen);
  }
  return [...went, page.url()];
}

/** What's on screen: every named thing (from the accessibility tree) and the visible text. */
async function shown(page: Page): Promise<Shown> {
  const names = (await page.locator("body").ariaSnapshot())
    .split("\n")
    .map((l) => l.trim().replace(/^- /, ""))
    .filter((l) => l.includes('"'));
  return { names, text: await page.locator("body").innerText() };
}

/** What `now` shows that `was` didn't, as one opening. Null when nothing new showed. */
function newIn(was: Shown, now: Shown, c: Control): Opened | null {
  const names = now.names.filter((n) => !was.names.includes(n));
  const before = new Set(was.text.split("\n").map((l) => l.trim()));
  const text = now.text.split("\n").filter((l) => l.trim() && !before.has(l.trim())).join("\n");
  return names.length || text ? { by: by(c), names, text } : null;
}

/** Presses `c` at `url`, then everything what it opened offers. `place` is the kind of place `url` is. */
async function follow(page: Page, url: string, place: Kind, c: Control): Promise<Found> {
  const found: Found = { near: [], far: [], opened: [] };
  const inPlace = (went: string[]) => went.every((u) => !ours(u) || kindOf(u) === place);
  await load(page, url);
  const before = new Set((await controls(page)).map((x) => `${by(x)}|${x.href}`));
  const was = await shown(page);
  let went = await press(page, c);
  if (!went) {
    // A busy machine can miss a press. One that's really covered is missed twice.
    await load(page, url);
    went = await press(page, c);
  }
  if (!went) return found;
  found.near.push(...went, ...(await layers(page, c.label)));
  if (!inPlace(went)) return found;
  // It opened something in place (a tab, a menu, a dialog): what that offers is one click further.
  const now = await shown(page);
  const first = newIn(was, now, c);
  if (!first) return found;
  found.opened.push(first);
  const offers = (await controls(page)).filter((x) => x.label && !SKIP.test(x.label) && !before.has(`${by(x)}|${x.href}`));
  found.far.push(...offers.flatMap((x) => (x.href ? [x.href] : [])));
  // A press that changed nothing leaves the opening as it was, so only a changed one is opened afresh.
  let fresh = true;
  for (const o of offers.filter((x) => !x.href).slice(0, MAX_OFFERS)) {
    if (!fresh) {
      await load(page, url);
      if (!(await press(page, c))) break;
    }
    fresh = false;
    let then = await press(page, o);
    if (!then) {
      await load(page, url);
      if (!(await press(page, c))) break;
      then = await press(page, o);
    }
    if (!then) continue;
    found.far.push(...then, ...(await layers(page, o.label)));
    const second = inPlace(then) ? newIn({ names: [...was.names, ...now.names], text: `${was.text}\n${now.text}` }, await shown(page), o) : null;
    if (second) found.opened.push(second);
  }
  return found;
}

const ours = (u: string) => u.startsWith(APP_ORIGIN);

/** Shares `jobs` between the pages, and keeps the answers in the jobs' order, so a run reads the same each time. */
async function share<T, R>(pages: Page[], jobs: T[], work: (page: Page, job: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(
    pages.map(async (page) => {
      for (let n = next++; n < jobs.length; n = next++) out[n] = await work(page, jobs[n]!);
    }),
  );
  return out;
}

/** Nothing the app kept in this browser stays for the next visit. */
async function forget(page: Page) {
  const cdp = sessions.get(page)!;
  await cdp.send("Storage.clearDataForOrigin", { origin: APP_ORIGIN, storageTypes: "local_storage,indexeddb,cache_storage,cookies" });
}
const sessions = new WeakMap<Page, CDPSession>();

/** A browser of its own, at one size, answered by the stand-in API. */
async function visitor(browser: Browser, size: Size): Promise<Page> {
  const phone = size.name === "phone";
  const context = await browser.newContext({ baseURL: APP_ORIGIN, viewport: { width: size.width, height: size.height }, serviceWorkers: "block", ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  const page = await context.newPage();
  sessions.set(page, await context.newCDPSession(page));
  const waiting = new Set<Request>();
  waitingOn.set(page, waiting);
  const asked = (r: Request) => (waiting.add(r), lastAsked.set(page, Date.now()));
  const answered = (r: Request) => (waiting.delete(r), lastAsked.set(page, Date.now()));
  page.on("request", asked).on("requestfinished", answered).on("requestfailed", answered);
  page.on("dialog", (d) => void d.dismiss());
  // A link to another site opens beside the app, where nothing stands in for the API.
  context.on("page", (other) => void (other !== page && other.close()));
  // A tab's own storage outlives a reload, so it's emptied as each visit starts.
  await page.addInitScript(() => sessionStorage.clear());
  // What neither answers, the pictures' world does (providers, connectors, limits), so a page isn't measured with its data missing.
  await standIn(page);
  await serve(page, { tasks: [QUESTION, RUNNING, BEANS, PROPOSED], rest: (r) => r.fallback() });
  await docsToo(page);
  return page;
}

/** The measured commit, on every file the crawl writes. */
const stamp = () => ({ commit: git("rev-parse HEAD"), dirty: git("status --porcelain -- apps packages") !== "", measured_at: new Date().toISOString() });
const out = resolve(root, ".design-harness/measured");

test("measure: list the addresses the code answers", () => {
  test.skip(process.env.WARPCORE_MEASURE !== "1", "measures, doesn't test: run with pnpm measure");
  const routes = [...new Set(Object.values(SHAPE))].sort();
  mkdirSync(out, { recursive: true });
  writeFileSync(resolve(out, "routes.json"), `${JSON.stringify({ ...stamp(), source: "apps/web/src/chat/route-samples.ts", routes }, null, 2)}\n`);
  console.log(`${routes.length} routes -> .design-harness/measured/routes.json`);
});

for (const [size, file] of [[DESKTOP, "crawl.json"], [PHONE, "crawl.phone.json"]] as const) {
  test(`measure: crawl the built app for the design harness, ${size.name}`, async ({ browser }) => {
    test.skip(process.env.WARPCORE_MEASURE !== "1", "measures, doesn't test: run with pnpm measure");
    test.setTimeout(30 * 60_000);
    const pages = await Promise.all(Array.from({ length: VISITORS }, () => visitor(browser, size)));
    const page = pages[0]!;
    const places = new Map<Kind, Place>();
    const best = new Map<Kind, { url: string; depth: number }>([["home", { url: "/", depth: 0 }]]);
    const pressedInFrame = new Set<string>();

    /** Looks at a place, then opens everything on it, sharing the presses between the visitors. */
    const visit = async (kind: Kind, url: string, depth: number | null) => {
      const reach = (urls: string[], clicks: number) => {
        for (const u of urls.filter((x) => ours(x))) {
          const k = kindOf(u);
          if (k === kind) continue;
          place.to.add(k);
          if (clicks === 1) place.near.add(k);
          const was = best.get(k);
          if (depth !== null && (!was || depth + clicks < was.depth)) best.set(k, { url: u.slice(APP_ORIGIN.length), depth: depth + clicks });
        }
      };
      await load(page, url);
      const place = await describe(page, kind, depth);
      places.set(kind, place);
      const list = (await controls(page)).filter((c) => c.label && !SKIP.test(c.label));
      // Links need no pressing: where they go is written on them. One to another part of this place (a
      // settings section, a tab with an address) opens in place, so it's pressed as well.
      reach(list.flatMap((c) => (c.href ? [c.href] : [])), 1);
      const within = (c: Control) => c.href !== null && ours(c.href) && kindOf(c.href) === kind && c.href !== page.url();
      // The app's frame is the same on every place, so its controls are pressed once, from the nearest place.
      const toPress = list.filter((c) => (!c.href || within(c)) && !(c.shell && !within(c) && pressedInFrame.has(by(c))));
      if (toPress.length > MAX_PRESSES) console.log(`${size.name} ${SHAPE[kind]}: ${toPress.length - MAX_PRESSES} controls left unpressed`);
      const pressed = toPress.slice(0, MAX_PRESSES);
      for (const c of pressed) if (c.shell) pressedInFrame.add(by(c));
      for (const found of await share(pages, pressed, (p, c) => follow(p, url, kind, c))) {
        reach(found.near, 1);
        reach(found.far, 2);
        // The same thing opened two ways (a menu in the sidebar and on the page) is written once.
        place.opened.push(...found.opened.filter((o) => !place.opened.some((x) => JSON.stringify(x) === JSON.stringify(o))));
      }
    };

    // Fewest clicks first: always open the nearest place not yet looked at.
    for (;;) {
      const next = [...best.entries()].filter(([k]) => !places.has(k)).sort((a, b) => a[1].depth - b[1].depth)[0];
      if (!next) break;
      await visit(next[0], next[1].url, next[1].depth);
    }

    // Places no click reached: opened by address, so their words still count; their depth stays unknown.
    for (const [kind, sample] of Object.entries(ROUTE_SAMPLES) as [Kind, Route][]) {
      if (places.has(kind)) continue;
      const id = IDS[kind];
      const url = pathFor(id && "id" in sample ? ({ ...sample, id } as Route) : sample);
      await visit(kind, url, null);
      places.get(kind)!.url = url;
    }

    // A way back: a Back control, or one click on to a place nearer Home. Two don't count: the way out may
    // belong to what the first one opened (an Exit on a next step).
    for (const p of places.values()) {
      p.way_back ||= [...p.near].some((k) => {
        const d = places.get(k)?.depth;
        return d !== undefined && d !== null && (p.depth === null || d < p.depth);
      });
    }

    const found = [...places.values()].sort((a, b) => a.route.localeCompare(b.route)).map(({ to, near: _near, ...p }) => ({ ...p, leads_to: [...to].map((k) => SHAPE[k]).sort() }));
    mkdirSync(out, { recursive: true });
    writeFileSync(resolve(out, file), `${JSON.stringify({ ...stamp(), start: "/", size: size.name, pages: found }, null, 2)}\n`);
    console.log(`${size.name}: ${found.length} places, ${found.filter((p) => p.depth !== null).length} reached by clicking, ${found.reduce((n, p) => n + p.opened.length, 0)} opened in place -> .design-harness/measured/${file}`);
    await Promise.all(pages.map((p) => p.context().close()));
  });
}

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

/** A place as it opens, before anything on it is pressed. */
async function describe(page: Page, kind: Kind, depth: number | null): Promise<Place> {
  const here = new URL(page.url());
  // A way back: Back, or closing the layer the place opens as (its Close or Cancel).
  const layer = page.getByRole("dialog").getByRole("button", { name: /^(Close|Cancel)$/ });
  const back = (await page.getByRole("button", { name: /^(Back|Go back)\b/ }).or(page.getByRole("link", { name: /^(Back|Go back)\b/ })).count()) + (LAYERS[kind] ? await layer.count() : 0);
  return { kind, route: SHAPE[kind], url: here.pathname + here.search, depth, way_back: back > 0, ...(await shown(page)), opened: [], to: new Set(), near: new Set() };
}
