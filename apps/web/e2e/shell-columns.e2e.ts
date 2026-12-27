import { expect, test, type Page } from "@playwright/test";

/** The sidebar, the conversations it lists and the new chat's composer at the column's foot, at the sizes that change them. */
const ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date(0).toISOString();
const session = { id: ID, title: "Planning the shell", projectTag: null, partition: "personal", lastSeq: 1, createdAt: NOW, updatedAt: NOW };
const reply = {
  id: "33333333-3333-4333-8333-000000000001",
  sessionId: ID,
  seq: 1,
  role: "assistant",
  content: "Inside the conversation",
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
};

async function open(page: Page, path = "/new", sessions: object[] = [session]) {
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions } }));
  await page.route(`**/api/sessions/${ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${ID}/messages*`, (r) => r.fulfill({ json: { messages: [reply] } }));
  await page.route(`**/api/sessions/${ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
}

const sections = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const places = (page: Page) => page.getByRole("navigation", { name: "Places", exact: true });
/** Every conversation, on its own screen (/chats). */
const list = (page: Page) => page.getByRole("navigation", { name: "Chats" });
/** A chat's row is a link to it. (Its overflow button carries the title in its name too, so the role matters.) */
const row = (page: Page) => list(page).getByRole("link", { name: /Planning the shell/ });
/** The chat as the sidebar lists it. */
const sideRow = (page: Page) => places(page).getByRole("link", { name: "Planning the shell" });

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("reads left to right, then top to bottom: the sidebar, then the title row over the content", async ({ page }) => {
    await open(page);
    const side = (await places(page).boundingBox())!;
    const titleRow = (await page.locator('[data-slot="title-row"]').boundingBox())!;
    const content = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    // The sidebar runs the window's full height at its left edge, 240 wide.
    expect(side.x).toBe(0);
    expect(side.y).toBe(0);
    expect(side.width).toBeCloseTo(240, 0);
    expect(side.height).toBeCloseTo(900, 0);
    expect(titleRow.x).toBeGreaterThanOrEqual(side.x + side.width);
    expect(titleRow.height).toBeCloseTo(48, 0);
    expect(content.y).toBeGreaterThanOrEqual(titleRow.y + titleRow.height);
    expect(content.x).toBeGreaterThanOrEqual(side.x + side.width);
  });

  test("lists the newest conversations, marks the open one, and another can be chosen", async ({ page }) => {
    await open(page);
    await expect(sideRow(page)).not.toHaveAttribute("aria-current", "page");
    await sideRow(page).click();
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    await expect(sideRow(page)).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Planning the shell" })).toBeVisible();
    // The title row names it too.
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveText("Planning the shell");
  });

  test("All chats is the list's own screen: the title row names it and holds View options and New chat; no search of its own", async ({ page }) => {
    await open(page, `/c/${ID}`);
    await places(page).getByRole("link", { name: "All chats" }).click();
    await expect(page).toHaveURL("/chats");
    const screen = page.getByRole("region", { name: "Chats" });
    // Page review (2026-11-28): no second, giant title; the page's actions stand in the title row.
    await expect(screen.getByRole("heading", { name: "Chats", level: 1 })).toHaveClass(/sr-only/);
    const titleRow = page.locator('[data-slot="title-row"]');
    await expect(titleRow.getByRole("button", { name: /^View options/ })).toBeVisible();
    await expect(titleRow.getByRole("button", { name: "New chat" })).toBeVisible();
    await expect(screen.getByRole("searchbox")).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
    await row(page).click();
    await expect(page).toHaveURL(`/c/${ID}`);
    await expect(page.getByText("Inside the conversation")).toBeVisible();
  });

  test("Cmd or Ctrl + backslash folds the sidebar to its rail and back, and it's remembered", async ({ page }) => {
    await open(page, `/c/${ID}`);
    await page.getByRole("group", { name: "Messages" }).focus();
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(places(page)).toHaveAttribute("data-state", "rail");
    await expect(sideRow(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    await expect(places(page)).toHaveAttribute("data-state", "rail");
    await page.getByRole("button", { name: "Show sidebar" }).click();
    await expect(places(page)).not.toHaveAttribute("data-state", "rail");
    await expect(sideRow(page)).toBeVisible();
  });

  test("says who's signed in by name at the sidebar's foot, and the address only in Settings", async ({ page }) => {
    await open(page);
    await expect(page.locator('[data-slot="sidebar-foot-name"]')).toHaveText("Viewer");
    await expect(places(page).getByText("viewer@example.com")).toHaveCount(0);
    await places(page).getByRole("button", { name: /^Settings/ }).click();
    await expect(page.getByText("viewer@example.com")).toBeVisible();
  });
});

/** On a phone the list is reached from the chat head's Chat sheet: All chats (Warpcore U-06, U-07). */
async function showChatsOnPhone(page: Page) {
  await page.getByRole("button", { name: /Chat menu$/ }).click();
  await page.locator("[data-chat-sheet]").getByRole("link", { name: "All chats" }).click();
}

test.describe("iPhone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the list is the pushed /chats screen, and goes when one's chosen", async ({ page }) => {
    await open(page);
    await expect(list(page)).toHaveCount(0);
    await showChatsOnPhone(page);
    await expect(page).toHaveURL("/chats");
    await expect(row(page)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
    await row(page).click();
    await expect(list(page)).toHaveCount(0);
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    await expect(page).toHaveURL(`/c/${ID}`);
  });
});

for (const [name, width, height] of [["iPhone sideways", 844, 390]] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("the list comes up as a sheet, and goes when one's chosen", async ({ page }) => {
      await open(page);
      await expect(list(page)).toHaveCount(0);
      await showChatsOnPhone(page);
      await expect(row(page)).toBeVisible();
      // A sheet adds no step to go back through.
      await expect(page).toHaveURL("/new");
      await row(page).click();
      await expect(list(page)).toHaveCount(0);
      await expect(page.getByText("Inside the conversation")).toBeVisible();
      await expect(page).toHaveURL(`/c/${ID}`);
    });
  });
}

// At medium width the sidebar is its rail, the conversation has the one column, and the list is a screen of its own.
for (const [name, width, height] of [
  ["iPad portrait", 820, 1180],
  ["open Duo", 669, 867],
  ["open Duo sideways", 951, 585],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("the list is a screen of its own at /chats, reached from the sidebar, and goes when one's chosen", async ({ page }) => {
      await open(page);
      await expect(places(page)).toHaveAttribute("data-state", "rail");
      await places(page).getByRole("button", { name: "Expand sidebar" }).click();
      await places(page).getByRole("link", { name: "All chats" }).click();
      await expect(page).toHaveURL("/chats");
      // Choosing a place closes the drawer.
      await expect(page.getByRole("dialog", { name: "Places" })).toHaveCount(0);
      await expect(row(page)).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
      await row(page).click();
      await expect(list(page)).toHaveCount(0);
      await expect(page.getByText("Inside the conversation")).toBeVisible();
      await expect(page).toHaveURL(`/c/${ID}`);
      await page.goBack();
      await expect(page).toHaveURL("/chats");
      await page.goBack();
      await expect(page).toHaveURL("/new");
    });

    test("the conversation keeps to the reading column, with the sidebar and the panel a button away", async ({ page }) => {
      await open(page, `/c/${ID}`);
      await expect(page.getByText("Inside the conversation")).toBeVisible();
      // The messages scroll at the column's full width; what they say, and the box, keep to the measure inside it.
      const area = (await page.locator("[data-chat-composer]").boundingBox())!;
      expect(area.width).toBeLessThanOrEqual(720);
      const scroller = (await page.getByRole("group", { name: "Messages" }).boundingBox())!;
      expect(Math.round(scroller.x + scroller.width)).toBe(width);
      // Centred in the room the rail leaves.
      const rail = (await places(page).boundingBox())!;
      const room = rail.x + rail.width;
      expect(Math.abs(area.x + area.width / 2 - (room + (width - room) / 2))).toBeLessThanOrEqual(1);
      await expect(places(page).getByRole("button", { name: "Expand sidebar" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Show context/ })).toBeVisible();
    });
  });
}

// The sidebar, the conversation and its open panel fit side by side on an iPad in landscape.
test.describe("an iPad in landscape", () => {
  test.use({ viewport: { width: 1180, height: 820 } });
  const panel = (page: Page) => page.locator('[data-slot="context-panel"]');

  test("opening the panel keeps the sidebar and the conversation beside it", async ({ page }) => {
    await open(page, `/c/${ID}`);
    await expect(panel(page)).toHaveCount(0);
    await page.getByRole("button", { name: /^Show context/ }).click();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await expect(sideRow(page)).toBeVisible();
    await expect(page.getByText("Inside the conversation")).toBeVisible();
  });
});

test.describe("a new conversation", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("sits its words just over the composer, at the foot of the centred reading column", async ({ page }) => {
    await open(page);
    const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    expect(box.y).toBeGreaterThan(700);
    const title = (await page.getByRole("heading", { name: "What's next?" }).boundingBox())!;
    // The canvas's New chat: "What's next?" and its chips sit right above the field, not at the top.
    expect(title.y).toBeLessThan(box.y);
    expect(box.y - title.y).toBeLessThan(160);
    // In the centred reading column, as an open chat is (Warpcore 35), not flush with the sidebar beside it.
    const side = (await places(page).boundingBox())!;
    expect(box.x - (side.x + side.width)).toBeGreaterThan(40);
    expect(Math.abs(title.x - box.x)).toBeLessThanOrEqual(16);
  });

  test("moves it to the bottom once there's a conversation", async ({ page }) => {
    await open(page, `/c/${ID}`);
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    expect(box.y).toBeGreaterThan(700);
  });

  test("the composer stays at the bottom with the first message, and keeps focus", async ({ page }) => {
    await open(page, "/new", []);
    const created = { ...session, title: "Half a thought", lastSeq: 0 };
    await page.route("**/api/sessions", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 201, json: { session: created } }) : r.fulfill({ json: { sessions: [] } })));
    await page.route(`**/api/sessions/${ID}/messages*`, (r) =>
      r.request().method() === "POST" ? r.fulfill({ status: 201, json: { message: { ...reply, id: "33333333-3333-4333-8333-000000000009", role: "user", content: "Half a thought", alias: "draft" } } }) : r.fulfill({ json: { messages: [] } }),
    );
    await page.route(`**/api/sessions/${ID}/replies`, (r) => r.fulfill({ status: 202, json: { reply: { id: "22222222-2222-4222-8222-222222222222", sessionId: ID, alias: "draft", state: "running" } } }));
    await page.route(`**/api/sessions/${ID}/replies/*/events*`, (r) =>
      r.fulfill({ headers: { "content-type": "text/event-stream" }, body: `id: 1\ndata: ${JSON.stringify({ type: "done", message: { ...reply, seq: 2 } })}\n\n` }),
    );
    const box = page.getByRole("textbox", { name: "Message" });
    const before = (await box.boundingBox())!;
    expect(before.y).toBeGreaterThan(700);
    await box.fill("Half a thought");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    await expect(box).toBeFocused();
    await expect.poll(async () => (await box.boundingBox())!.y).toBeGreaterThan(700);
    // Nothing jumps sideways on the first send (Warpcore 35): the new chat was already in the reading column.
    expect((await box.boundingBox())!.x).toBeCloseTo(before.x, 0);
  });

  test("the draft and focus survive the move", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).fill("Half a thought");
    await sideRow(page).click();
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
    // Each chat keeps its own draft: the chat's box is empty, and the new chat's comes back with it.
    await sideRow(page).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("");
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
  });

  test("with no chats at all, the sidebar lists none, and the list's screen says so", async ({ page }) => {
    await open(page, "/new", []);
    await expect(page.getByText("What's next?")).toBeVisible();
    await expect(places(page).getByRole("group", { name: "Recents" }).getByRole("link")).toHaveText(["All chats"]);
    await places(page).getByRole("link", { name: "All chats" }).click();
    await expect(page.getByRole("region", { name: "Chats" })).toContainText("No chats yet");
  });
});

test.describe("a new conversation on a phone turned sideways", () => {
  test.use({ viewport: { width: 852, height: 393 } });

  test("keeps the composer at the foot of the conversation", async ({ page }) => {
    await open(page);
    const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    const area = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    expect(area.y + area.height - (box.y + box.height)).toBeLessThan(64);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeInViewport();
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("on Home the sections stay along the foot, and the composer sits above them", async ({ page }) => {
    await open(page, "/");
    const composer = (await page.getByRole("button", { name: "Send" }).boundingBox())!;
    const capsule = (await sections(page).boundingBox())!;
    expect(composer.y + composer.height).toBeLessThanOrEqual(capsule.y);
  });

  test("a new chat is a pushed screen: one top row, Back to Chats, and the composer over the tab bar", async ({ page }) => {
    await open(page);
    await expect(page.getByRole("heading", { level: 1, name: "New chat" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Back to Chats" })).toBeVisible();
    // As Claude's phone app (Sean, 2026-11-27): the tabs stay at the foot, under the composer.
    const composer = (await page.getByRole("button", { name: "Send" }).boundingBox())!;
    const capsule = (await sections(page).boundingBox())!;
    expect(composer.y + composer.height).toBeLessThanOrEqual(capsule.y);
  });
});
