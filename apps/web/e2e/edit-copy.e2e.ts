import { expect, test, type Page } from "@playwright/test";

/** Taking back the last message to change it, and copying any message, on a mouse and on a phone. */
const ID = "11111111-1111-4111-8111-111111111111";
const AT = new Date(Date.UTC(2026, 10, 5, 12, 0)).toISOString();

const session = { id: ID, title: "To be edited", projectTag: null, partition: "personal", lastSeq: 2, createdAt: AT, updatedAt: AT };
const message = (seq: number, content: string, role = "assistant") => ({
  id: `33333333-3333-4333-8333-${String(seq).padStart(12, "0")}`,
  sessionId: ID,
  seq,
  role,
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
  createdAt: AT,
});

async function serve(page: Page) {
  const world = { messages: [message(1, "Wrod with a typo", "user"), message(2, "Did you mean word?")], takenBack: 0 };
  await page.route("**/api/**", async (r) => {
    const path = new URL(r.request().url()).pathname;
    const method = r.request().method();
    if (path === "/api/me") return r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } });
    if (path === "/api/aliases") return r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } });
    if (path === "/api/spend") return r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } });
    if (path === "/api/sessions") return r.fulfill({ json: { sessions: [session] } });
    if (path === `/api/sessions/${ID}`) return r.fulfill({ json: { session } });
    if (path === `/api/sessions/${ID}/messages`) return r.fulfill({ json: { messages: world.messages } });
    if (path === `/api/sessions/${ID}/replies/active`) return r.fulfill({ json: { reply: null } });
    if (path === `/api/sessions/${ID}/turns/last` && method === "DELETE") {
      world.takenBack++;
      const mine = world.messages[0]!;
      world.messages = [];
      return r.fulfill({ json: { message: mine } });
    }
    return r.fulfill({ status: 404, json: { error: { message: "No such route." } } });
  });
  return world;
}

test("Edit takes the last message and its reply back into the box, ready to change", async ({ page }) => {
  const world = await serve(page);
  await page.goto(`/c/${ID}`);
  await expect(page.getByText("Did you mean word?")).toBeVisible();
  // A keyboard reaches it, which shows it.
  const edit = page.getByRole("button", { name: "Edit message" });
  await edit.focus();
  await expect(edit).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  const box = page.getByRole("textbox", { name: "Message" });
  await expect(box).toHaveValue("Wrod with a typo");
  await expect(box).toBeFocused();
  await expect(page.getByText("Did you mean word?")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(world.takenBack).toBe(1);
});

test("Copy says Copied for two seconds, with no toast", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await serve(page);
  await page.goto(`/c/${ID}`);
  await expect(page.getByText("Did you mean word?")).toBeVisible();
  const reply = page.locator('[data-slot="chat-message"][data-role="agent"]');
  await reply.hover();
  await reply.getByRole("button", { name: "Copy message" }).click();
  await expect(reply.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Did you mean word?");
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  const at = Date.now();
  await expect(reply.getByRole("button", { name: "Copy message" })).toBeVisible({ timeout: 4_000 });
  expect(Date.now() - at).toBeGreaterThan(1_500);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("Copy and Edit are always there", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await serve(page);
    await page.goto(`/c/${ID}`);
    await expect(page.getByText("Did you mean word?")).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit message" })).toHaveCSS("opacity", "1");
    const copy = page.getByRole("button", { name: "Copy message" }).last();
    await expect(copy).toHaveCSS("opacity", "1");
    await copy.tap();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  });
});
