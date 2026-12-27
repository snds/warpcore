import { expect, test, type Page } from "@playwright/test";

/** A long conversation: the newest 200 open, and older pages arrive above as the reader scrolls up. */
const ID = "11111111-1111-4111-8111-111111111111";
const AT = new Date(Date.UTC(2026, 10, 5, 12, 0)).toISOString();
const session = { id: ID, title: "A long one", projectTag: null, partition: "personal", lastSeq: 300, createdAt: AT, updatedAt: AT };
const message = (seq: number) => ({
  id: `33333333-3333-4333-8333-${String(seq).padStart(12, "0")}`,
  sessionId: ID,
  seq,
  role: seq % 2 ? "user" : "assistant",
  content: `Message ${seq}`,
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: "draft",
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: AT,
});
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => message(from + i));

async function serve(page: Page) {
  const asked: number[] = [];
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname;
    if (path === "/api/me") return r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } });
    if (path === "/api/aliases") return r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } });
    if (path === "/api/spend") return r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } });
    if (path === "/api/sessions") return r.fulfill({ json: { sessions: [session] } });
    if (path === `/api/sessions/${ID}`) return r.fulfill({ json: { session } });
    if (path === `/api/sessions/${ID}/messages`) {
      const before = url.searchParams.get("before");
      // Opening asks for the newest 200; only an older page asks for 100.
      if (!before || url.searchParams.get("limit") === "200") return r.fulfill({ json: { messages: range(101, 300) } });
      asked.push(Number(before));
      // Slow enough to see the place before the page lands.
      await new Promise((done) => setTimeout(done, 500));
      const end = Number(before) - 1;
      return r.fulfill({ json: { messages: range(Math.max(1, end - 99), end) } });
    }
    if (path === `/api/sessions/${ID}/replies/active`) return r.fulfill({ json: { reply: null } });
    return r.fulfill({ status: 404, json: { error: { message: "No such route." } } });
  });
  return asked;
}

for (const viewport of [
  { name: "laptop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
]) {
  test(`on a ${viewport.name}, reading back loads what came before and keeps the reader's place`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const asked = await serve(page);
    await page.goto(`/c/${ID}`);
    await expect(page.getByText("Message 300", { exact: true })).toBeVisible();
    await expect(page.getByText("Message 100", { exact: true })).toHaveCount(0);

    const list = page.getByRole("group", { name: "Messages" });
    const reading = page.getByText("Message 101", { exact: true });
    await list.evaluate((el) => (el.scrollTop = 0));
    const before = await reading.boundingBox();
    await expect(page.getByText("Message 100", { exact: true })).toBeAttached();
    expect(asked).toEqual([101]);
    // Still where it was on screen, not pushed down by what arrived above it.
    const after = await reading.boundingBox();
    expect(Math.abs(after!.y - before!.y)).toBeLessThan(4);

    // The page reached the start, so scrolling up again asks for nothing.
    await expect(page.getByText("Message 1", { exact: true })).toBeAttached();
    await list.evaluate((el) => (el.scrollTop = 0));
    await page.waitForTimeout(700);
    expect(asked).toEqual([101]);
  });
}
