import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settled } from "./support/axe";

/** The arrow that takes a reader to the newest thing, wherever they've scrolled to. */
const ID = "11111111-1111-4111-8111-111111111111";
const REPLY = "44444444-4444-4444-8444-444444444444";
const NOW = new Date(0).toISOString();
const session = { id: ID, title: "A long one", projectTag: null, partition: "personal", lastSeq: 40, createdAt: NOW, updatedAt: NOW };

const message = (seq: number, content: string) => ({
  id: `33333333-3333-4333-8333-${String(seq).padStart(12, "0")}`,
  sessionId: ID,
  seq,
  role: seq % 2 ? "user" : "assistant",
  content,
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
});
const LONG = Array.from({ length: 40 }, (_, i) => message(i + 1, `Message number ${i + 1}. `.repeat(8)));

async function open(page: Page, messages: object[], running = { value: false }) {
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [session] } }));
  await page.route(`**/api/sessions/${ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${ID}/messages*`, (r) => r.fulfill({ json: { messages } }));
  await page.route(`**/api/sessions/${ID}/replies/active`, (r) => r.fulfill({ json: { reply: running.value ? { id: REPLY, sessionId: ID, alias: "draft", state: "running" } : null } }));
  await page.route(`**/api/sessions/${ID}/replies/${REPLY}/events*`, (r) =>
    r.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: `id: 1\ndata: ${JSON.stringify({ type: "routing", alias: "draft", model: "ollama_chat/a", routing: "primary" })}\n\n`,
    }),
  );
  await page.goto(`/c/${ID}`);
  await expect(page.getByRole("group", { name: "Messages" })).toBeVisible();
}

const list = (page: Page) => page.getByRole("group", { name: "Messages" });
const arrow = (page: Page) => page.getByRole("button", { name: /^Skip to/ });
const scrollUp = (page: Page) =>
  list(page).evaluate((el) => {
    el.scrollTop = 0;
    el.dispatchEvent(new Event("scroll"));
  });
const gap = (page: Page) => list(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
const returnToApp = (page: Page) =>
  page.evaluate(() => {
    const set = (state: string) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    set("hidden");
    set("visible");
  });

test("isn't there at the end of a conversation", async ({ page }) => {
  await open(page, LONG);
  await expect.poll(() => gap(page)).toBeLessThan(32);
  await expect(arrow(page)).toHaveCount(0);
});

test("isn't there when everything fits", async ({ page }) => {
  await open(page, LONG.slice(0, 1));
  await expect(arrow(page)).toHaveCount(0);
});

test("appears when scrolled up, and takes the reader to the end", async ({ page }) => {
  await open(page, LONG);
  await scrollUp(page);
  await expect(arrow(page)).toBeVisible();
  await expect(arrow(page)).toHaveAccessibleName("Skip to the latest message");

  await arrow(page).click();
  await expect.poll(() => gap(page)).toBeLessThan(32);
  await expect(arrow(page)).toHaveCount(0);
  await expect(page.getByText("Message number 40.").first()).toBeInViewport();
  // The button went away, and focus didn't go with it.
  await expect(list(page)).toBeFocused();
});

test("goes away when the reader scrolls back by hand", async ({ page }) => {
  await open(page, LONG);
  await scrollUp(page);
  await expect(arrow(page)).toBeVisible();
  await list(page).evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event("scroll"));
  });
  await expect(arrow(page)).toHaveCount(0);
});

test("a conversation continued elsewhere doesn't move the reader, and the arrow takes them to it", async ({ page }) => {
  const messages = [...LONG];
  await open(page, messages);
  await scrollUp(page);
  await expect(arrow(page)).toBeVisible();

  messages.push(message(42, "Written on the other device"));
  await page.waitForTimeout(2100);
  await returnToApp(page);
  await expect(page.getByText("Written on the other device")).toBeAttached();
  expect(await list(page).evaluate((el) => el.scrollTop)).toBe(0);

  await arrow(page).click();
  await expect(page.getByText("Written on the other device")).toBeInViewport();
});

test("with a reply being written, it says so and goes to the thinking indicator", async ({ page }) => {
  const running = { value: true };
  await open(page, LONG, running);
  await expect(page.getByText("Thinking")).toBeAttached();
  await scrollUp(page);
  await expect(arrow(page)).toHaveAccessibleName("Skip to the reply being written");
  await arrow(page).click();
  await expect(page.getByText("Thinking")).toBeInViewport();
});

test("a keyboard can use it, and axe is happy with it", async ({ page }) => {
  await open(page, LONG);
  await scrollUp(page);
  await arrow(page).focus();
  // Until the icon font loads, an icon is its ligature's text, which axe reports as a label mismatch.
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  await page.keyboard.press("Enter");
  await expect.poll(() => gap(page)).toBeLessThan(32);
});

for (const [name, width, height] of [
  ["iPhone", 390, 844],
  ["iPhone sideways", 844, 390],
  ["folded Duo sideways", 594, 368],
] as const) {
  test(`it clears the composer: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, LONG);
    await scrollUp(page);
    const box = (await arrow(page).boundingBox())!;
    const area = (await list(page).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height);
    expect(box.width).toBeGreaterThanOrEqual(32);
    await expect(arrow(page)).toBeInViewport();
  });
}

test("with reduced motion, it goes straight there", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, LONG);
  await scrollUp(page);
  await arrow(page).click();
  expect(await gap(page)).toBeLessThan(32);
});
