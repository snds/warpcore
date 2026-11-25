import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { FORM_FACTORS } from "./support/sizes";

/**
 * The shell at the sizes real devices give it, against Warpcore U-03's table. iPhone Duo's are
 * Safari's own, from https://webkit.org/blog/18486/webkit-features-for-safari-27-1/. A desktop browser
 * checks the layout at these sizes; what iOS itself does on a rotation still needs a real device.
 *
 * The width class picks the shell, and a short screen overrides it (Unicron's frame decides):
 *
 * - `phone`: the floating rows. The lockup and Settings at the top; Search, the tab bar and create at the foot.
 * - `rail`: height is scarce. No top row: a 48 px column 16 from the top, foot and trailing edge, with
 *   Settings at its top and, from its foot up, create, the tab bar turned vertical, then Search.
 * - `sidebar`: from 600 wide, the left sidebar, its rail at medium width and full from 1100, with the
 *   title row over the content.
 */
type Shell = "phone" | "rail" | "sidebar";
const U03: Record<string, { widthClass: string; layout: string; shell: Shell }> = {
  "small iPhone": { widthClass: "compact", layout: "phone", shell: "phone" },
  iPhone: { widthClass: "compact", layout: "phone", shell: "phone" },
  "Android foldable, cover": { widthClass: "compact", layout: "phone", shell: "phone" },
  "iPhone Duo folded": { widthClass: "compact", layout: "rail", shell: "rail" },
  "iPhone Duo, two windows": { widthClass: "compact", layout: "rail", shell: "rail" },
  "iPhone Duo folded, in landscape": { widthClass: "compact", layout: "rail", shell: "rail" },
  "small iPhone in landscape": { widthClass: "medium", layout: "rail", shell: "rail" },
  "iPhone in landscape": { widthClass: "medium", layout: "rail", shell: "rail" },
  "large iPhone in landscape": { widthClass: "medium", layout: "rail", shell: "rail" },
  "iPhone Duo open": { widthClass: "medium", layout: "medium", shell: "sidebar" },
  "iPhone Duo open, in landscape": { widthClass: "medium", layout: "medium", shell: "sidebar" },
  "Android foldable, open": { widthClass: "medium", layout: "medium", shell: "sidebar" },
  "iPad mini": { widthClass: "medium", layout: "medium", shell: "sidebar" },
  "iPad in portrait": { widthClass: "medium", layout: "medium", shell: "sidebar" },
  "iPad in landscape": { widthClass: "expanded", layout: "expanded", shell: "sidebar" },
};
const SIZES = FORM_FACTORS.map((size) => ({ ...size, ...U03[size.name]! }));

/** What Unicron's frame keeps between its floating chrome and the screen's edges, and the height of every floating control. */
const EDGE = 16;
const CONTROL = 48;

/** The phone's two floating rows. They go when a keyboard leaves too little room, and the top one on a short screen. */
const topRow = (page: Page) => page.locator('[data-slot="app-frame-top-row"]');
const bottomRow = (page: Page) => page.locator('[data-slot="app-frame-bottom-row"]');
/** The short screen's trailing column. */
const rail = (page: Page) => page.locator('[data-slot="app-frame-rail"]');
const sections = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const places = (page: Page) => page.getByRole("navigation", { name: "Places", exact: true });

/**
 * Every piece of floating chrome on screen: the rows' bars and buttons, the status strip, the rail's
 * buttons, the top bar. Each as its box.
 */
async function chromeBoxes(page: Page) {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '[data-slot="app-frame-top-row"] button, [data-slot="app-frame-top-row"] [data-slot="app-lockup"], [data-slot="app-frame-bottom-row-bar"], [data-slot="accessory"], [data-slot="app-frame-rail"] button, [data-slot="app-frame-rail"] nav, [data-slot="app-frame-top-bar"]',
      ),
    ]
      .filter((el) => el.checkVisibility())
      .map((el) => {
        const b = el.getBoundingClientRect();
        return { slot: el.dataset.slot ?? el.getAttribute("aria-label") ?? el.tagName, x: b.x, y: b.y, right: b.right, bottom: b.bottom };
      }),
  );
}

/** Nothing of the content's sits under the chrome: the content's own controls overlap none of it. */
async function expectNothingUnderTheChrome(page: Page, names: string[]) {
  const chrome = await chromeBoxes(page);
  for (const name of names) {
    const control = page.getByRole(name === "Message" ? "textbox" : "button", { name, exact: true }).first();
    const b = (await control.boundingBox())!;
    const under = chrome.filter((c) => b.x < c.right && c.x < b.x + b.width && b.y < c.bottom && c.y < b.y + b.height);
    expect(under, `${name} is under the chrome`).toEqual([]);
  }
}

/**
 * The bars stacked at the foot of the screen: the bottom row, a strip above it, and a composer
 * standing on them. Rules.md 5.4: never more than two.
 */
async function barsAtTheBottom(page: Page) {
  return page.evaluate(() => {
    const bars = [...document.querySelectorAll<HTMLElement>('[data-slot="app-frame-bottom-row-bar"], [data-slot="accessory"], form')].filter(
      (el) => el.checkVisibility() && el.getBoundingClientRect().bottom > innerHeight - 200,
    );
    // A strip inside the row is part of the row.
    return bars.filter((el) => !el.parentElement?.closest('[data-slot="app-frame-bottom-row-bar"]')).length;
  });
}

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date(0).toISOString();
const session = { id: SESSION_ID, title: "A conversation", projectTag: null, partition: "personal", lastSeq: 40, createdAt: NOW, updatedAt: NOW };

const MESSAGES = Array.from({ length: 40 }, (_, i) => ({
  id: `33333333-3333-4333-8333-${String(i + 1).padStart(12, "0")}`,
  sessionId: SESSION_ID,
  seq: i + 1,
  role: i % 2 ? "assistant" : "user",
  content: `Message number ${i}. `.repeat(8),
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: "draft",
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
}));

const ALIASES = [{ alias: "draft", description: "Everyday questions and first drafts", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" }];

/** A task four minutes in, so the phone's status strip has something running to show. */
const RUNNING = {
  id: "22222222-2222-4222-8222-000000000001",
  sessionId: SESSION_ID,
  sessionTitle: "A conversation",
  title: "Add baseline drift check",
  instructions: "Add baseline drift check",
  plan: ["Read", "Write"],
  state: "working",
  stopping: false,
  progress: { step: 1, of: 2 },
  stepsDone: 0,
  alias: "coding",
  projectId: "33333333-3333-4333-8333-333333333333",
  engine: "claude-code",
  spendCapUsd: 2,
  spentUsd: 0.4,
  repo: { remote: "https://github.com/snds/hello.git", baseRef: "main" },
  projectTag: null,
  waiting: null,
  outcome: null,
  resolution: null,
  resultUrl: null,
  context: null,
  elapsedMs: 252_000,
  createdAt: NOW,
  updatedAt: NOW,
};

async function open(page: Page, { withMessages = false, path = "/" } = {}) {
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
    const state = new URL(r.request().url()).searchParams.get("state");
    return r.fulfill({ json: { tasks: !state || state === RUNNING.state ? [RUNNING] : [], available: true } });
  });
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: ALIASES } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 1, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: withMessages ? [session] : [] } }));
  await page.route(`**/api/sessions/${SESSION_ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${SESSION_ID}/messages*`, (r) => r.fulfill({ json: { messages: MESSAGES } }));
  await page.route(`**/api/sessions/${SESSION_ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  // The bare address is Home, so a chat with messages opens by its own address.
  await page.goto(path === "/" && withMessages ? `/c/${SESSION_ID}` : path);
  if (path === "/") await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  else await expect(page.locator('[data-slot="app-frame-main"]')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** The bug this file exists for: the page itself could scroll, so a rotation could leave it scrolled. */
async function expectFitsTheScreen(page: Page) {
  // The frame follows the browser's resize event, which comes just after setViewportSize returns.
  await expect(async () => {
    const fit = await page.evaluate(() => {
      const frame = document.querySelector('[data-slot="app-frame"]')!.getBoundingClientRect();
      const root = document.documentElement;
      const outside = [...document.querySelectorAll<HTMLElement>('[data-slot="app-frame"] *')]
        .filter((el) => {
          if (el.closest(".sr-only") || !el.checkVisibility()) return false;
          if (el.parentElement?.closest('[role="group"], .overflow-y-auto')) return false;
          const box = el.getBoundingClientRect();
          return box.width > 0 && (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1);
        })
        .map((el) => el.dataset.slot ?? el.tagName);
      return {
        pageScrolls: root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth,
        frame: [frame.top, frame.left, frame.right, frame.bottom],
        screen: [0, 0, innerWidth, innerHeight],
        outside,
      };
    });
    expect(fit.pageScrolls).toBe(false);
    expect(fit.frame).toEqual(fit.screen);
    expect(fit.outside).toEqual([]);
  }).toPass({ timeout: 2000 });
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    // Every one of these is a touch screen, so a control's touch target is what counts (contract 6.6).
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: true });

    test(`fits the screen, with U-03's ${size.shell === "sidebar" ? "sidebar" : size.shell === "rail" ? "side rail" : "phone rows"}, and everything needed is there`, async ({ page }) => {
      await open(page);
      await expectFitsTheScreen(page);
      const frame = page.locator('[data-slot="app-frame"]');
      await expect(frame).toHaveAttribute("data-width", size.widthClass);
      await expect(frame).toHaveAttribute("data-layout", size.layout);
      await expect(page.getByRole("button", { name: "Send" })).toBeInViewport();
      await expect(page.getByRole("button", { name: "Settings" })).toBeInViewport();

      const nav = size.shell === "sidebar" ? (await places(page).boundingBox())! : (await sections(page).boundingBox())!;
      if (size.shell === "sidebar") {
        // The sidebar runs the full height at the left edge, its rail at medium width; the title row sits over the content beside it.
        expect([nav.x, nav.y]).toEqual([0, 0]);
        expect(nav.height).toBeCloseTo(size.height, 0);
        await expect(places(page)).toHaveAttribute("data-state", size.width < 1100 ? "rail" : "expanded");
        const titleRow = (await page.locator('[data-slot="title-row"]').boundingBox())!;
        expect(titleRow.x).toBeGreaterThanOrEqual(nav.x + nav.width);
        const content = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
        expect(content.y).toBeGreaterThanOrEqual(titleRow.y + titleRow.height);
        await expect(bottomRow(page)).toHaveCount(0);
        await expect(topRow(page)).toHaveCount(0);
      } else if (size.shell === "phone") {
        // The top row: the lockup at the start, Settings at the end, 16 from the edges.
        await expect(topRow(page).locator('[data-slot="app-lockup"]')).toBeVisible();
        const settings = (await topRow(page).getByRole("button", { name: "Settings" }).boundingBox())!;
        expect(settings.x + settings.width).toBeCloseTo(size.width - EDGE, 0);
        // The bottom row: Search, the tab bar filling, create; 48 high, 16 from the sides and the foot.
        const search = (await bottomRow(page).getByRole("button", { name: "Search" }).boundingBox())!;
        const create = (await bottomRow(page).locator('[aria-haspopup="menu"]').boundingBox())!;
        expect([search.x, search.height, create.height, nav.height]).toEqual([EDGE, CONTROL, CONTROL, CONTROL]);
        expect(create.x + create.width).toBeCloseTo(size.width - EDGE, 0);
        expect(nav.y + nav.height).toBeCloseTo(size.height - EDGE, 0);
        expect(nav.x).toBeGreaterThan(search.x + search.width);
        expect(nav.x + nav.width).toBeLessThan(create.x);
        // One primary in the row: create.
        await expect(bottomRow(page).locator('[data-kind="primary"]')).toHaveCount(1);
      } else {
        // No top row: the strip of ground above the content holds no lockup and no buttons.
        await expect(topRow(page).locator('[data-slot="app-lockup"]')).toHaveCount(0);
        await expect(topRow(page).getByRole("button")).toHaveCount(0);
        // A 48 column 16 from the top, the foot and the trailing edge: Settings at its top...
        const settings = (await rail(page).getByRole("button", { name: "Settings" }).boundingBox())!;
        expect([settings.y, settings.width]).toEqual([EDGE, CONTROL]);
        expect(settings.x + settings.width).toBeCloseTo(size.width - EDGE, 0);
        // ...and from its foot up: create, the tab bar turned vertical, Search.
        const create = (await rail(page).locator('[aria-haspopup="menu"]').boundingBox())!;
        const search = (await rail(page).getByRole("button", { name: "Search" }).boundingBox())!;
        expect(create.y + create.height).toBeCloseTo(size.height - EDGE, 0);
        expect(create.x + create.width).toBeCloseTo(size.width - EDGE, 0);
        expect(nav.y + nav.height).toBeLessThanOrEqual(create.y);
        expect(search.y + search.height).toBeLessThanOrEqual(nav.y);
        expect(nav.width).toBe(CONTROL);
        expect(nav.height).toBeGreaterThan(nav.width);
        expect(nav.x + nav.width).toBeCloseTo(size.width - EDGE, 0);
        await expect(page.locator('[data-slot="tab-bar"]')).toHaveAttribute("data-orientation", "vertical");
      }
      await expectNothingUnderTheChrome(page, ["Send", "Message"]);
      for (const name of size.shell === "sidebar" ? ["Search", "Board", "Docs"] : ["Home", "Board", "Projects", "Chats"]) {
        // A link, in the sidebar or the tab bar.
        const item = (size.shell === "sidebar" ? places(page) : sections(page)).getByRole("link", { name: new RegExp(`^${name}`) });
        await expect(item).toBeInViewport();
        // WCAG 2.5.5, and Apple's minimum: the touch target, which Unicron extends past a smaller box on a touch screen.
        const target = await item.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const hit = getComputedStyle(el, "::before");
          const extends_ = hit.content !== "none" && hit.position === "absolute";
          return { width: Math.max(box.width, extends_ ? parseFloat(hit.width) : 0), height: Math.max(box.height, extends_ ? parseFloat(hit.height) : 0) };
        });
        expect(target.height).toBeGreaterThanOrEqual(44);
        expect(target.width).toBeGreaterThanOrEqual(44);
      }
      expect(await barsAtTheBottom(page)).toBeLessThanOrEqual(2);
    });

    test("a list screen: its strip, nothing under the chrome, never more than two bars at the bottom", async ({ page }) => {
      await open(page, { path: "/tasks" });
      await expect(page.getByRole("region", { name: "Board" })).toBeVisible();
      await expectFitsTheScreen(page);
      if (size.shell === "sidebar") await expect(page.locator('[data-slot="accessory"]')).toHaveCount(0);
      else await expect(page.locator('[data-slot="accessory"]')).toContainText("Add baseline drift check");
      expect(await barsAtTheBottom(page)).toBeLessThanOrEqual(2);
      // The list's last row can scroll clear of everything floating over it.
      const last = page.getByRole("region", { name: "Board" }).getByText("Add baseline drift check").first();
      await last.scrollIntoViewIfNeeded();
      const row = (await last.boundingBox())!;
      const chrome = (await chromeBoxes(page)).filter((c) => c.slot !== "app-frame-top-bar");
      const under = chrome.filter((c) => row.x < c.right && c.x < row.x + row.width && row.y < c.bottom && c.y < row.y + row.height);
      expect(under).toEqual([]);
    });

    test("leaves room to read", async ({ page }) => {
      await open(page, { withMessages: true });
      await expect(page.getByRole("group", { name: "Messages" })).toBeVisible();
      const list = (await page.getByRole("group", { name: "Messages" }).boundingBox())!;
      expect(list.height).toBeGreaterThanOrEqual(size.height < 480 ? 200 : 220);
      await expectFitsTheScreen(page);
    });

    test("axe finds nothing serious", async ({ page }) => {
      await open(page);
      await expectNoBlockingViolations(page);
    });
  });
}

/**
 * What Sean's iPhone did: 100vh and 100lvh are taller than the screen in a home-screen app
 * (https://bugs.webkit.org/show_bug.cgi?id=316008), which pushed the nav off the bottom. A browser
 * here can't reproduce that, but it can report a page shorter than its CSS viewport.
 */
test.describe("when the browser's CSS units are wrong", () => {
  test.use({ viewport: { width: 393, height: 852 } });

  test("the frame follows the measured height, and the nav stays on screen", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, "innerHeight", { configurable: true, value: 793 }));
    await open(page);
    const frame = (await page.locator('[data-slot="app-frame"]').boundingBox())!;
    expect(frame.height).toBe(793);
    const nav = (await page.getByRole("navigation", { name: "Sections" }).boundingBox())!;
    expect(nav.y + nav.height).toBeLessThanOrEqual(793);
    const send = (await page.getByRole("button", { name: "Send" }).boundingBox())!;
    expect(send.y + send.height).toBeLessThanOrEqual(nav.y);
  });
});

test.describe("turning and folding", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("turning sideways and back leaves nothing scrolled or stranded", async ({ page }) => {
    await open(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await expectFitsTheScreen(page);
    // Even if something scrolls the page anyway, as iOS does to show a focused field.
    await page.evaluate(() => window.scrollTo(0, 72));
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expectFitsTheScreen(page);
    await expect(page.getByRole("button", { name: "Settings" })).toBeInViewport();
    await expect(page.getByRole("navigation", { name: "Sections" })).toBeInViewport();
  });

  test("settings stay reachable on the rail, with the top row gone", async ({ page }) => {
    await open(page);
    await expect(topRow(page)).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    // On a short screen the top row is only the strip of ground above the content: its lockup and buttons are gone.
    await expect(topRow(page).locator('[data-slot="app-lockup"]')).toHaveCount(0);
    await expect(topRow(page).getByRole("button")).toHaveCount(0);
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  });

  test("a draft survives folding and unfolding a Duo", async ({ page }) => {
    await page.setViewportSize({ width: 382, height: 580 });
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).fill("Half a thought");

    for (const [width, height] of [[669, 867], [951, 585], [594, 368], [382, 580]] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
      await expectFitsTheScreen(page);
    }
  });

  // An iPad turned sideways: the panel's place goes from a sheet to beside the conversation, which rebuilds both.
  test("the reader keeps their place when a rotation rebuilds the layout", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await open(page, { withMessages: true });
    const list = page.getByRole("group", { name: "Messages" });
    await list.evaluate((el) => {
      el.scrollTop = 400;
      el.dispatchEvent(new Event("scroll"));
    });
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(places(page)).toBeVisible();
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(400);
  });

  // An open Duo turned sideways: Unicron 1.0 keeps one layout from 600 to 1023 wide, so the text only wraps again.
  test("the reader keeps their place when a rotation only wraps the text again", async ({ page }) => {
    await page.setViewportSize({ width: 669, height: 867 });
    await open(page, { withMessages: true });
    const list = page.getByRole("group", { name: "Messages" });
    await list.evaluate((el) => {
      el.scrollTop = 400;
      el.dispatchEvent(new Event("scroll"));
    });
    /** The message being read: the first one with any of it under the top of the list. */
    const reading = () =>
      list.evaluate((el) => {
        const top = el.getBoundingClientRect().top;
        const first = [...el.querySelectorAll('[data-slot="chat-message"]')].find((p) => p.getBoundingClientRect().bottom > top + 1);
        return /Message number (\d+)/.exec(first?.textContent ?? "")?.[1] ?? null;
      });
    const before = await reading();
    expect(before).not.toBeNull();
    await page.setViewportSize({ width: 951, height: 585 });
    await expect(places(page)).toBeVisible();
    await expect.poll(reading).toBe(before);
  });

  test("on a phone in landscape, the composer is one line beside its controls", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await open(page);
    const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    const send = (await page.getByRole("button", { name: "Send" }).boundingBox())!;
    expect(send.x).toBeGreaterThan(box.x + box.width - 1);
    // One line of a Unicron field: its control height.
    expect(box.height).toBeLessThanOrEqual(48);
  });
});

/** A stand-in for iOS's keyboard: the page keeps its height and only the visual viewport shrinks. */
async function raiseKeyboard(page: Page, visible: number) {
  await page.evaluate((height) => {
    const visual = window.visualViewport!;
    Object.defineProperty(visual, "height", { configurable: true, value: height });
    visual.dispatchEvent(new Event("resize"));
  }, visible);
}

test.describe("with a keyboard up", () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const [name, width, height, keyboard, barsGo] of [
    ["iPhone", 390, 844, 336, true],
    ["iPhone in landscape", 844, 390, 170, true],
    ["iPhone Duo folded", 382, 580, 300, true],
    ["iPhone Duo folded, in landscape", 594, 368, 170, true],
    ["iPad in portrait", 820, 1180, 400, false],
  ] as const) {
    test(`${name}: the message box stays above it`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, { withMessages: true });
      await page.getByRole("textbox", { name: "Message" }).focus();
      await raiseKeyboard(page, height - keyboard);
      await expect(page.locator('[data-slot="app-frame"]')).toHaveAttribute("data-keyboard", "open");

      const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(height - keyboard);
      expect(box.y).toBeGreaterThanOrEqual(0);
      await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
      if (barsGo) {
        // Compact and short: all the floating chrome steps aside (Warpcore U-02, U-03).
        await expect(topRow(page)).toBeHidden();
        await expect(bottomRow(page)).toBeHidden();
        await expect(rail(page)).toBeHidden();
        await expect(page.locator('[data-slot="accessory"]')).toHaveCount(0);
      }

      // Bars gone, and the reader can still see some of the conversation.
      const list = (await page.getByRole("group", { name: "Messages" }).boundingBox())!;
      expect(list.height).toBeGreaterThanOrEqual(60);

      await page.getByRole("textbox", { name: "Message" }).blur();
      await raiseKeyboard(page, height);
      await expect(page.locator('[data-slot="app-frame"]')).not.toHaveAttribute("data-keyboard", "open");
      await expectFitsTheScreen(page);
    });
  }
});

test.describe("with a keyboard up on a screen with a strip", () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const [name, width, height, keyboard] of [
    ["iPhone", 390, 844, 336],
    ["iPhone in landscape", 844, 390, 170],
  ] as const) {
    test(`${name}: the strip, the rows and the rail all step aside, and come back`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, { path: "/search" });
      await expect(page.locator('[data-slot="accessory"]')).toBeVisible();
      await page.getByRole("searchbox").focus();
      await raiseKeyboard(page, height - keyboard);
      await expect(page.locator('[data-slot="app-frame"]')).toHaveAttribute("data-keyboard", "open");
      await expect(page.locator('[data-slot="accessory"]')).toHaveCount(0);
      await expect(bottomRow(page)).toBeHidden();
      await expect(rail(page)).toBeHidden();
      const field = (await page.getByRole("searchbox").boundingBox())!;
      expect(field.y + field.height).toBeLessThanOrEqual(height - keyboard);

      await page.getByRole("searchbox").blur();
      await raiseKeyboard(page, height);
      await expect(page.locator('[data-slot="accessory"]')).toBeVisible();
      await expectFitsTheScreen(page);
    });
  }
});

/** Chromium can pretend a fold is there. The numbers are a half-folded Duo, open. */
async function foldAt(page: Page, orientation: "vertical" | "horizontal", offset: number, maskLength = 0) {
  const { width, height } = page.viewportSize()!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send(
    "Emulation.setDeviceMetricsOverride" as never,
    { width, height, deviceScaleFactor: 1, mobile: false, displayFeature: { orientation, offset, maskLength } } as never,
  );
}

test.describe("partly folded", () => {
  test.use({ viewport: { width: 669, height: 867 } });

  test("book pose: the conversation and its panel either side of the fold", async ({ page }) => {
    await open(page);
    await foldAt(page, "vertical", 330, 9);
    const panel = page.getByRole("complementary", { name: "Context" });
    await expect(panel).toBeVisible();
    await expect(page.getByRole("separator")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Show context/ })).toHaveCount(0);
    const conversation = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    const box = (await panel.boundingBox())!;
    expect(conversation.x + conversation.width).toBe(330);
    expect(box.x).toBe(339);
    await expectFitsTheScreen(page);
    // Nothing is drawn across the fold: each cluster of the chrome keeps to one half.
    const across = (await chromeBoxes(page)).filter((c) => c.x < 339 && c.right > 330);
    expect(across).toEqual([]);
    await expect(sections(page)).toBeInViewport();
    await expect(page.getByRole("button", { name: "Settings" })).toBeInViewport();
  });

  test("tabletop pose: messages above the fold, the composer below it", async ({ page }) => {
    await open(page, { withMessages: true });
    await foldAt(page, "horizontal", 430);
    await expect.poll(async () => (await page.locator("[data-chat-composer]").boundingBox())!.y).toBe(430);
    const list = (await page.getByRole("group", { name: "Messages" }).boundingBox())!;
    expect(list.y + list.height).toBe(430);
    await expectFitsTheScreen(page);
  });
});
