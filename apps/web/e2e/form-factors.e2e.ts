import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * The shell at the sizes real devices give it. iPhone Duo's are Safari's own, from
 * https://webkit.org/blog/18486/webkit-features-for-safari-27-1/. A desktop browser checks the layout
 * at these sizes; what iOS itself does on a rotation still needs a real device.
 */
/**
 * Where the places are. Unicron 1.0's frame decides: `bar` is its bottom row on a phone, `rail` its
 * trailing column where height is scarce, `top` its top bar from 600 wide.
 */
const SIZES = [
  { name: "small iPhone", width: 375, height: 667, nav: "bar" },
  { name: "iPhone", width: 390, height: 844, nav: "bar" },
  { name: "small iPhone in landscape", width: 667, height: 375, nav: "rail" },
  { name: "iPhone in landscape", width: 844, height: 390, nav: "rail" },
  { name: "large iPhone in landscape", width: 956, height: 440, nav: "rail" },
  { name: "iPhone Duo folded", width: 382, height: 580, nav: "rail" },
  { name: "iPhone Duo folded, in landscape", width: 594, height: 368, nav: "rail" },
  { name: "iPhone Duo open", width: 669, height: 867, nav: "top" },
  { name: "iPhone Duo open, in landscape", width: 951, height: 585, nav: "top" },
  { name: "iPhone Duo, two windows", width: 385, height: 571, nav: "rail" },
  { name: "Android foldable, cover", width: 344, height: 882, nav: "bar" },
  { name: "Android foldable, open", width: 884, height: 1104, nav: "top" },
  { name: "iPad mini", width: 744, height: 1133, nav: "top" },
  { name: "iPad in portrait", width: 820, height: 1180, nav: "top" },
  { name: "iPad in landscape", width: 1180, height: 820, nav: "top" },
] as const;

/** The phone's two floating rows. They go when a keyboard leaves too little room, and the top one on a short screen. */
const topRow = (page: Page) => page.locator('[data-slot="app-frame-top-row"]');
const bottomRow = (page: Page) => page.locator('[data-slot="app-frame-bottom-row"]');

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

async function open(page: Page, { withMessages = false } = {}) {
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: ALIASES } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 1, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: withMessages ? [session] : [] } }));
  await page.route(`**/api/sessions/${SESSION_ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${SESSION_ID}/messages*`, (r) => r.fulfill({ json: { messages: MESSAGES } }));
  await page.route(`**/api/sessions/${SESSION_ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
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
    test.use({ viewport: { width: size.width, height: size.height } });

    test("fits the screen, and everything needed is there", async ({ page }) => {
      await open(page);
      await expectFitsTheScreen(page);
      await expect(page.getByRole("button", { name: "Send" })).toBeInViewport();
      await expect(page.getByRole("button", { name: "Settings" })).toBeInViewport();

      const nav = page.getByRole("navigation", { name: "Sections" });
      const box = (await nav.boundingBox())!;
      const edge = 16; // What Unicron's frame keeps between its floating rows and the screen.
      if (size.nav === "top") {
        // In the top bar, which runs the width of the page between its gutters, above the content.
        const bar = (await page.locator('[data-slot="app-frame-top-bar"]').boundingBox())!;
        expect(bar.y).toBe(0);
        expect(bar.x + bar.width / 2).toBeCloseTo(size.width / 2, 0);
        expect(box.y).toBeGreaterThanOrEqual(bar.y);
        expect(box.y + box.height).toBeLessThanOrEqual(bar.y + bar.height);
        const content = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
        expect(content.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      } else {
        // Floating: clear of every edge, and all of it on screen.
        expect(box.y + box.height).toBeCloseTo(size.height - edge, 0);
        if (size.nav === "bar") {
          expect(box.x + box.width / 2).toBeCloseTo(size.width / 2, 0);
          expect(box.height).toBeLessThan(60);
        } else {
          // At the foot of the right edge, as iOS has it on iPhone Duo. Never centred.
          expect(box.x + box.width).toBeCloseTo(size.width - edge, 0);
          expect(box.width).toBeLessThan(60);
          expect(box.height).toBeGreaterThan(box.width);
        }
      }
      // Nothing of the content's sits under it.
      const send = (await page.getByRole("button", { name: "Send" }).boundingBox())!;
      const overlaps = send.x < box.x + box.width && box.x < send.x + send.width && send.y < box.y + box.height && box.y < send.y + send.height;
      expect(overlaps).toBe(false);
      for (const name of ["Chat", "Docs", "Tasks"]) {
        // A link in the top bar, a button in a phone's row.
        const item = nav.getByRole("link", { name }).or(nav.getByRole("button", { name }));
        await expect(item).toBeInViewport();
        // WCAG 2.5.5, and Apple's minimum.
        const target = (await item.boundingBox())!;
        expect(target.height).toBeGreaterThanOrEqual(44);
        expect(target.width).toBeGreaterThanOrEqual(44);
      }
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
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const blocking = violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));
      expect(blocking).toEqual([]);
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
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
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
  // The list is hidden, as the person left it, so the rebuild is all that changes.
  test("the reader keeps their place when a rotation rebuilds the layout", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.addInitScript(() => localStorage.setItem("warpcore.listCollapsed", "1"));
    await open(page, { withMessages: true });
    const list = page.getByRole("group", { name: "Messages" });
    await list.evaluate((el) => {
      el.scrollTop = 400;
      el.dispatchEvent(new Event("scroll"));
    });
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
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
        const first = [...el.querySelectorAll("p")].find((p) => p.getBoundingClientRect().bottom > top + 1);
        return /Message number (\d+)/.exec(first?.textContent ?? "")?.[1] ?? null;
      });
    const before = await reading();
    expect(before).not.toBeNull();
    await page.setViewportSize({ width: 951, height: 585 });
    await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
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
        await expect(topRow(page)).toBeHidden();
        await expect(bottomRow(page)).toBeHidden();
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
    const panel = page.getByRole("complementary", { name: "Conversation panel" });
    await expect(panel).toBeVisible();
    await expect(page.getByRole("separator")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show conversation panel" })).toHaveCount(0);
    const conversation = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    const box = (await panel.boundingBox())!;
    expect(conversation.x + conversation.width).toBe(330);
    expect(box.x).toBe(339);
    await expectFitsTheScreen(page);
  });

  test("tabletop pose: messages above the fold, the composer below it", async ({ page }) => {
    await open(page, { withMessages: true });
    await foldAt(page, "horizontal", 430);
    await expect.poll(async () => (await page.locator("form").boundingBox())!.y).toBe(430);
    const list = (await page.getByRole("group", { name: "Messages" }).boundingBox())!;
    expect(list.y + list.height).toBe(430);
    await expectFitsTheScreen(page);
  });
});
