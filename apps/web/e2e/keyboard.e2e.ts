import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { settled } from "./support/axe";

/**
 * The core flows with a keyboard alone (w7-04): where focus goes after each step, and that the new
 * states pass axe. A real screen reader and real touch are still a person's job.
 */
const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const REPLY = "44444444-4444-4444-8444-444444444444";
const AT = new Date(Date.UTC(2026, 10, 5, 12, 0)).toISOString();
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const session = (id: string, title: string) => ({ id, title, projectTag: null, partition: "personal", lastSeq: 2, createdAt: AT, updatedAt: AT, pinnedAt: null, archivedAt: null as string | null });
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
  const world = { down: false, cancelled: false, rows:[session(ID, "First"), session(OTHER, "Second")] };
  await page.route("**/api/**", async (r) => {
    if (world.down) return r.abort("internetdisconnected");
    const url = new URL(r.request().url());
    const path = url.pathname;
    const method = r.request().method();
    if (path === "/api/me") return r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } });
    if (path === "/api/health") return r.fulfill({ json: { status: "ok", service: "warpcore-api", version: "0" } });
    if (path === "/api/aliases") return r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } });
    if (path === "/api/spend") return r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } });
    if (path === "/api/sessions") {
      const archived = url.searchParams.get("archived") === "true";
      return r.fulfill({ json: { sessions: world.rows.filter((s) => Boolean(s.archivedAt) === archived) } });
    }
    const one = /^\/api\/sessions\/([0-9a-f-]{36})$/.exec(path);
    if (one) {
      const row = world.rows.find((s) => s.id === one[1])!;
      if (method === "PATCH") {
        const change = r.request().postDataJSON() as { archived?: boolean };
        if ("archived" in change) row.archivedAt = change.archived ? AT : null;
      }
      return r.fulfill({ json: { session: row } });
    }
    if (path.endsWith("/messages") && method === "POST") return r.fulfill({ status: 201, json: { message: message(3, "Typed only", "user") } });
    if (path.endsWith("/messages")) return r.fulfill({ json: { messages: [message(1, "Asked", "user"), message(2, "Answered")] } });
    if (path.endsWith("/replies/active")) return r.fulfill({ json: { reply: null } });
    if (path.endsWith("/replies")) return r.fulfill({ status: 202, json: { reply: { id: REPLY, sessionId: ID, alias: "draft", state: "running" } } });
    if (path.includes(`/replies/${REPLY}/events`)) {
      const events = [{ type: "token", text: "Still going" }, ...(world.cancelled ? [{ type: "done", message: { ...message(4, "Still going"), status: "cancelled" } }] : [])];
      return r.fulfill({ headers: { "content-type": "text/event-stream" }, body: events.map((e, i) => `id: ${i + 1}\ndata: ${JSON.stringify(e)}\n\n`).join("") });
    }
    if (path.endsWith("/cancel")) {
      world.cancelled = true;
      return r.fulfill({ json: { reply: { id: REPLY, sessionId: ID, alias: "draft", state: "cancelled" } } });
    }
    return r.fulfill({ status: 404, json: { error: { message: "No such route." } } });
  });
  return world;
}

async function expectNoBlockingViolations(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));
  expect(blocking).toEqual([]);
}

test.use({ viewport: { width: 1440, height: 900 } });

test("send and stop by keyboard keep focus in the box", async ({ page }) => {
  await serve(page);
  await page.goto(`/c/${ID}`);
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill("Typed only");
  // Tab to Send and press it, as someone without a mouse would.
  await page.getByRole("button", { name: "Send" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  // Send went away under the keyboard. Focus didn't go to the top of the page.
  await expect(box).toBeFocused();
  // Words first: Stop before any would take the message back into the box instead.
  await expect(page.getByText("Still going")).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
  await expect(box).toBeFocused();
});

test("Shift+F10 on a chat opens its menu; archiving from it puts focus on Undo, and Undo brings the chat back", async ({ page }) => {
  await serve(page);
  // Every conversation, with its actions, is on its own screen.
  await page.goto("/chats");
  const row = page.getByRole("navigation", { name: "Chats" }).getByRole("listitem").filter({ hasText: "First" });
  await row.getByRole("link").focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Archive", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(row).toHaveCount(0);
  const undo = page.locator("[data-sonner-toast]").filter({ hasText: "Archived First" }).getByRole("button", { name: "Undo" });
  await expect(undo).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row).toBeVisible();
});

test("archiving by keyboard puts focus on Undo, in the toast that names it", async ({ page }) => {
  await serve(page);
  // Every conversation, with its actions, is on its own screen.
  await page.goto("/chats");
  const row = page.getByRole("navigation", { name: "Chats" }).getByRole("listitem").filter({ hasText: "First" });
  await row.getByRole("button", { name: "Conversation actions" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Archive", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(row).toHaveCount(0);
  // The row's menu went with the row. Undo, in the toast that names it, has the focus (Warpcore U-04).
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Archived First" });
  await expect(toast).toBeVisible();
  const undo = toast.getByRole("button", { name: "Undo" });
  await expect(undo).toBeFocused();
  await expectNoBlockingViolations(page);
});

test("offline and waiting to send pass axe", async ({ page, context }) => {
  const world = await serve(page);
  await page.goto(`/c/${ID}`);
  await expect(page.getByText("Answered")).toBeVisible();
  world.down = true;
  await context.setOffline(true);
  await expect(page.getByText("Offline", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "Message" }).fill("Later");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Waiting to send. Cancel" })).toBeVisible();
  // The reason is tied to the button, for a screen reader on it.
  await expect(page.getByRole("button", { name: "Waiting to send. Cancel" })).toHaveAccessibleDescription("Your message will be sent when you're back online.");
  await expectNoBlockingViolations(page);
  world.down = false;
  await context.setOffline(false);
});

test("Edit, Reply and Copy are in the tab order, and announce what they did", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await serve(page);
  await page.goto(`/c/${ID}`);
  await expect(page.getByText("Answered")).toBeVisible();
  // From the list, Tab reaches the person's Edit, Reply and Copy, then the reply's Reply and Copy (TH.8).
  await page.getByRole("group", { name: "Messages" }).focus();
  const reached: string[] = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    reached.push(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? ""));
  }
  expect(reached.slice(0, 3)).toEqual(["Edit message", "Reply", "Copy message"]);
  expect(reached.slice(3)).toEqual(expect.arrayContaining(["Reply", "Copy message"]));
  await page.getByRole("button", { name: "Copy message" }).last().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Copied" })).toBeFocused();
  await expectNoBlockingViolations(page);
});
