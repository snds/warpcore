import { expect, test, type Page } from "@playwright/test";

/** The pivot column, the conversation list and the centered composer, at the sizes that change them. */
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

const pivot = (page: Page) => page.getByRole("navigation", { name: "Slots" });
const list = (page: Page) => page.getByRole("navigation", { name: "Conversations" });
const row = (page: Page) => list(page).getByRole("button", { name: /Planning the shell/ });

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("reads left to right: places, list, content", async ({ page }) => {
    await open(page);
    const places = (await pivot(page).boundingBox())!;
    const conversations = (await list(page).boundingBox())!;
    const content = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    expect(places.x).toBe(0);
    expect(conversations.x).toBeGreaterThanOrEqual(places.x + places.width);
    expect(content.x).toBeGreaterThanOrEqual(conversations.x + conversations.width);
  });

  test("New conversation sits at the top of the list", async ({ page }) => {
    await open(page, `/c/${ID}`);
    const button = (await page.getByRole("button", { name: "New conversation" }).boundingBox())!;
    expect(button.y).toBeLessThan((await row(page).boundingBox())!.y);
    await page.getByRole("button", { name: "New conversation" }).click();
    await expect(page).toHaveURL("/new");
    await expect(page.getByText("What's next?")).toBeVisible();
  });

  test("the open conversation is marked, and another can be chosen", async ({ page }) => {
    await open(page);
    await expect(row(page)).not.toHaveAttribute("aria-current", "page");
    await row(page).click();
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    await expect(row(page)).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Planning the shell" })).toBeVisible();
  });

  test("the list collapses, comes back, and remembers", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Hide conversations" }).click();
    await expect(list(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(list(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Show conversations" }).click();
    await expect(list(page)).toBeVisible();
  });

  test("the pivot shows both slots on screen, and changes the companion", async ({ page }) => {
    await open(page);
    await expect(pivot(page).getByRole("button", { name: "Conversation" })).toHaveAttribute("aria-current", "page");
    await expect(pivot(page).getByRole("button", { name: "Canvas" })).toHaveAttribute("aria-current", "page");
    await pivot(page).getByRole("button", { name: "Tasks" }).click();
    await expect(page.getByRole("region", { name: "Tasks" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Canvas" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Conversation" })).toBeVisible();
  });

  test("says who's signed in", async ({ page }) => {
    await open(page);
    await expect(page.getByText("viewer@example.com")).toBeVisible();
  });
});

for (const [name, width, height] of [
  ["iPhone", 390, 844],
  ["iPhone sideways", 844, 390],
  ["iPad portrait", 820, 1180],
  ["open Duo", 669, 867],
  ["open Duo sideways", 951, 585],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("the list comes up as a sheet, and goes when one's chosen", async ({ page }) => {
      await open(page);
      await expect(list(page)).toHaveCount(0);
      await page.getByRole("button", { name: "Show conversations" }).click();
      await expect(row(page)).toBeVisible();
      await row(page).click();
      await expect(list(page)).toHaveCount(0);
      await expect(page.getByText("Inside the conversation")).toBeVisible();
      await expect(page).toHaveURL(`/c/${ID}`);
    });
  });
}

test.describe("a new conversation", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("puts the composer in the middle of the screen", async ({ page }) => {
    await open(page);
    const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    expect(box.y).toBeGreaterThan(300);
    expect(box.y).toBeLessThan(600);
  });

  test("moves it to the bottom once there's a conversation", async ({ page }) => {
    await open(page, `/c/${ID}`);
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    expect(box.y).toBeGreaterThan(700);
  });

  test("the draft and focus survive the move", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).fill("Half a thought");
    await row(page).click();
    await expect(page.getByText("Inside the conversation")).toBeVisible();
    await page.getByRole("button", { name: "New conversation" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
  });

  test("with no conversations at all, the list says what will go there", async ({ page }) => {
    await open(page, "/new", []);
    await expect(page.getByText("Your conversations will appear here.")).toBeVisible();
    await expect(page.getByText("What's next?")).toBeVisible();
  });
});

test.describe("a new conversation on a phone turned sideways", () => {
  test.use({ viewport: { width: 852, height: 393 } });

  test("still centers the composer", async ({ page }) => {
    await open(page);
    const box = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    const area = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    const middle = area.y + area.height / 2;
    expect(box.y).toBeGreaterThan(middle - 80);
    expect(box.y).toBeLessThan(middle + 40);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the capsule stays, and the composer sits above it", async ({ page }) => {
    await open(page);
    const composer = (await page.getByRole("button", { name: "Send" }).boundingBox())!;
    const capsule = (await pivot(page).boundingBox())!;
    expect(composer.y + composer.height).toBeLessThanOrEqual(capsule.y);
  });
});
