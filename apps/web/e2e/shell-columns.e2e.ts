import { expect, test, type Page } from "@playwright/test";

/** The sections, the conversation list and the new chat's composer at the column's foot, at the sizes that change them. */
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
const list = (page: Page) => page.getByRole("navigation", { name: "Chats" });
/** A chat's row is a link to it. (Its overflow button carries the title in its name too, so the role matters.) */
const row = (page: Page) => list(page).getByRole("link", { name: /Planning the shell/ });

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("reads top to bottom, then left to right: sections, then list and content", async ({ page }) => {
    await open(page);
    const bar = (await page.locator('[data-slot="app-frame-top-bar"]').boundingBox())!;
    const places = (await sections(page).boundingBox())!;
    const conversations = (await list(page).boundingBox())!;
    const content = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    // The sections are in the top bar, which is above everything else.
    expect(bar.y).toBe(0);
    expect(places.y).toBeGreaterThanOrEqual(bar.y);
    expect(places.y + places.height).toBeLessThanOrEqual(bar.y + bar.height);
    expect(conversations.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(content.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(content.x).toBeGreaterThanOrEqual(conversations.x + conversations.width);
  });

  test("the column's head is Chats with its count, View options and Hide chats, above the rows", async ({ page }) => {
    await open(page, `/c/${ID}`);
    const column = page.getByRole("complementary", { name: "Conversation list" });
    const head = column.getByRole("heading", { name: /^Chats \/\/ \d{3}$/ });
    await expect(head).toBeVisible();
    const hide = column.getByRole("button", { name: "Hide chats" });
    expect((await hide.boundingBox())!.y).toBeLessThan((await row(page).boundingBox())!.y);
    await expect(column.getByRole("button", { name: /^View options/ })).toBeVisible();
    // No New button and no search field of its own: the top bar's New chat and Search do those jobs.
    await expect(column.getByRole("button", { name: /New/ })).toHaveCount(0);
    await expect(column.getByRole("searchbox")).toHaveCount(0);
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page).toHaveURL("/new");
    await expect(page.getByText("What's next?")).toBeVisible();
  });

  test("Hide chats puts the column away and Show chats brings it back, focus following", async ({ page }) => {
    await open(page, `/c/${ID}`);
    await page.getByRole("button", { name: "Hide chats" }).click();
    await expect(list(page)).toHaveCount(0);
    const show = page.getByRole("button", { name: "Show chats" });
    await expect(show).toBeVisible();
    await show.click();
    await expect(list(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Hide chats" })).toBeVisible();
  });

  test("the open conversation is marked, and another can be chosen", async ({ page }) => {
    await open(page);
    await expect(row(page)).not.toHaveAttribute("aria-current", "page");
    await row(page).click();
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    await expect(row(page)).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Planning the shell" })).toBeVisible();
  });

  test("the list is a 270 px column, and Cmd or Ctrl + backslash hides and shows it", async ({ page }) => {
    await open(page, `/c/${ID}`);
    const column = page.getByRole("complementary", { name: "Conversation list" });
    // 270 for the rows, and 12 to the rule after them.
    expect((await column.boundingBox())!.width).toBeCloseTo(282 + 4, -1);
    await page.getByRole("group", { name: "Messages" }).focus();
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(list(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show chats" })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(list(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Show chats" })).toHaveCount(0);
  });

  test("the list collapses, comes back, and remembers", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Hide chats" }).click();
    await expect(list(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(list(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Show chats" }).click();
    await expect(list(page)).toBeVisible();
  });

  test("the sections show one active, and bring the list back", async ({ page }) => {
    await open(page);
    // Three sections, each a link. Settings sits beside them in the same bar, and isn't a section.
    await expect(sections(page).getByRole("link")).toHaveCount(3);
    await expect(page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "Settings" })).toBeVisible();
    await expect(sections(page).locator('[aria-current="page"]')).toHaveCount(1);
    await page.getByRole("button", { name: "Hide chats" }).click();
    await sections(page).getByRole("link", { name: "Chat" }).click();
    await expect(list(page)).toBeVisible();
    // Chat's root is the chat that's open: its own tab doesn't leave it.
    await expect(page).toHaveURL("/new");
  });

  test("says who's signed in in Settings, not at the foot of the chat list", async ({ page }) => {
    await open(page);
    await expect(list(page)).toBeVisible();
    await expect(list(page).getByText("viewer@example.com")).toHaveCount(0);
    await page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "Settings" }).click();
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

// At medium width the conversation has the one column, and the list is a screen of its own.
for (const [name, width, height] of [
  ["iPad portrait", 820, 1180],
  ["open Duo", 669, 867],
  ["open Duo sideways", 951, 585],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("the list is a screen of its own at /chats, and goes when one's chosen", async ({ page }) => {
      await open(page);
      await expect(list(page)).toHaveCount(0);
      await page.getByRole("button", { name: "Show chats" }).click();
      await expect(page).toHaveURL("/chats");
      await expect(row(page)).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
      await row(page).click();
      await expect(list(page)).toHaveCount(0);
      await expect(page.getByText("Inside the conversation")).toBeVisible();
      await expect(page).toHaveURL(`/c/${ID}`);
    });

    test("Back pops the list, from the bar's button and from the browser's", async ({ page }) => {
      await open(page);
      await page.getByRole("button", { name: "Show chats" }).click();
      await expect(page).toHaveURL("/chats");
      await page.locator('[data-slot="app-frame-top-bar"]').getByRole("button", { name: "Back" }).click();
      await expect(page).toHaveURL("/new");
      await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
      await page.goForward();
      await expect(row(page)).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL("/new");
    });

    test("the conversation keeps to the reading column, with the list and the panel a button away", async ({ page }) => {
      await open(page, `/c/${ID}`);
      await expect(page.getByText("Inside the conversation")).toBeVisible();
      const area = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
      expect(area.width).toBeLessThanOrEqual(720);
      // Centred in the room there is.
      expect(Math.abs(area.x + area.width / 2 - width / 2)).toBeLessThanOrEqual(1);
      await expect(page.getByRole("button", { name: "Show chats" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Show context/ })).toBeVisible();
    });
  });
}

// The list, the conversation and its open panel fit side by side from 1280 px. In an expanded window under that, two
// of them do; the panel's 48 px rail always fits.
test.describe("an iPad in landscape, where the list and the open panel don't both fit", () => {
  test.use({ viewport: { width: 1180, height: 820 } });
  const panel = (page: Page) => page.locator('[data-slot="context-panel"]');

  test("opening the panel hides the list, and showing the list turns the panel to its rail", async ({ page }) => {
    await open(page, `/c/${ID}`);
    await expect(list(page)).toBeVisible();
    await expect(panel(page)).toHaveAttribute("data-state", "rail");
    await page.getByRole("button", { name: "Expand context" }).click();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await expect(list(page)).toHaveCount(0);
    await expect(page.getByText("Inside the conversation")).toBeVisible();

    await page.getByRole("button", { name: "Show chats" }).click();
    await expect(list(page)).toBeVisible();
    await expect(panel(page)).toHaveAttribute("data-state", "rail");
    // The list wasn't put away by the person, so it's there for a chat with no panel too.
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(list(page)).toBeVisible();
  });

  test("a panel left open before comes back open, with the list behind its button", async ({ page }) => {
    // The key the panel kept before the chat workspace: open, then, is open now.
    await page.addInitScript(() => localStorage.setItem("warpcore.panelOpen", "1"));
    await open(page, `/c/${ID}`);
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await expect(list(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Collapse context" }).click();
    await expect(list(page)).toBeVisible();
  });
});

test.describe("a laptop from 1280 px", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("keeps the list beside the conversation and its open panel", async ({ page }) => {
    await open(page, `/c/${ID}`);
    await page.getByRole("button", { name: "Expand context" }).click();
    await expect(page.locator('[data-slot="context-panel"]')).toHaveAttribute("data-state", "open");
    await expect(list(page)).toBeVisible();
  });
});

test.describe("a new conversation", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("starts its words at the top of the centred reading column and keeps the composer at the foot", async ({ page }) => {
    await open(page);
    const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    expect(box.y).toBeGreaterThan(700);
    const title = (await page.getByRole("heading", { name: "What's next?" }).boundingBox())!;
    expect(title.y).toBeLessThan(250);
    // In the centred reading column, as an open chat is (Warpcore 35), not flush with the list beside it.
    const list = (await page.getByRole("complementary", { name: "Conversation list" }).boundingBox())!;
    expect(box.x - (list.x + list.width)).toBeGreaterThan(40);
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
    await row(page).click();
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
    // Each chat keeps its own draft: the chat's box is empty, and the new chat's comes back with it.
    await row(page).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("");
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
  });

  test("with no chats at all, the list says what will go there", async ({ page }) => {
    await open(page, "/new", []);
    await expect(page.getByRole("heading", { name: "Chats // 000" })).toBeVisible();
    await expect(page.getByText("Your chats will be listed here.")).toBeVisible();
    await expect(page.getByText("What's next?")).toBeVisible();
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

  test("the sections stay along the foot, and the composer sits above them", async ({ page }) => {
    await open(page);
    const composer = (await page.getByRole("button", { name: "Send" }).boundingBox())!;
    const capsule = (await sections(page).boundingBox())!;
    expect(composer.y + composer.height).toBeLessThanOrEqual(capsule.y);
  });
});
