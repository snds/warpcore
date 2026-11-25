import { expect, test, type Page } from "@playwright/test";

/**
 * What survives a reload and a link. In a real browser, because that's where these break. What a deploy does is in
 * settings.e2e.ts.
 */
const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";
const NOW = new Date(0).toISOString();
const session = (id: string, title: string) => ({ id, title, projectTag: null, partition: "personal", lastSeq: 2, createdAt: NOW, updatedAt: NOW });
const SESSIONS = [session(FIRST, "The newest one"), session(SECOND, "An older one")];

const message = (sessionId: string, content: string) => ({
  id: "33333333-3333-4333-8333-000000000001",
  sessionId,
  seq: 1,
  role: "assistant",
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

async function fakeApi(page: Page, { sessions = SESSIONS }: { sessions?: object[] } = {}) {
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) =>
    r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday questions", model: "ollama_chat/a", fallback: "anthropic/b" }] } }),
  );
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions } }));
  for (const s of SESSIONS) {
    await page.route(`**/api/sessions/${s.id}`, (r) => r.fulfill({ json: { session: s } }));
    await page.route(`**/api/sessions/${s.id}/messages*`, (r) => r.fulfill({ json: { messages: [message(s.id, `Inside ${s.title}`)] } }));
    await page.route(`**/api/sessions/${s.id}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  }
}

const box = (page: Page) => page.getByRole("textbox", { name: "Message" });

test.describe("a conversation's address", () => {
  test("the bare address is Home, and a reload stays there", async ({ page }) => {
    await fakeApi(page);
    await page.goto("/");
    await expect(page.getByRole("list", { name: "Recent conversations" }).getByRole("link", { name: /The newest one/ })).toBeVisible();
    await page.reload();
    await expect(page.locator('[data-slot="home"]')).toBeVisible();
    await expect(page).toHaveURL("/");
  });

  test("a link, and a reload, land on that conversation", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${SECOND}`);
    await expect(page.getByText("Inside An older one")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Inside An older one")).toBeVisible();
    await expect(page).toHaveURL(`/c/${SECOND}`);
  });

  test("back and forward move between conversations", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await page.getByRole("navigation", { name: "Places", exact: true }).getByRole("link", { name: /An older one/ }).click();
    await expect(page).toHaveURL(`/c/${SECOND}`);
    await expect(page.getByText("Inside An older one")).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await page.goForward();
    await expect(page.getByText("Inside An older one")).toBeVisible();
  });

  test("a new conversation is still new after a reload", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await page.getByRole("button", { name: "New chat" }).first().click();
    await expect(page).toHaveURL("/new");
    await page.reload();
    await expect(page.getByText("What's next?")).toBeVisible();
    await expect(page).toHaveURL("/new");
  });

  test("an address that goes nowhere says so", async ({ page }) => {
    await fakeApi(page);
    const gone = "99999999-9999-4999-8999-999999999999";
    await page.route(`**/api/sessions/${gone}`, (r) => r.fulfill({ status: 404, json: { error: { message: "No such session." } } }));
    await page.goto(`/c/${gone}`);
    // The address stays, and the chat says so, with the way on (U-07).
    await expect(page.getByText("This chat isn't here.")).toBeVisible();
    await expect(page.getByText("It may have been deleted on another device.")).toBeVisible();
    await expect(page).toHaveURL(`/c/${gone}`);
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
    // The top bar has its own New chat; this is the one in the empty state.
    await page.getByRole("region", { name: "Conversation" }).getByRole("button", { name: "New chat" }).click();
    await expect(page).toHaveURL("/new");
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  });
});

test.describe("unsent messages", () => {
  test("a draft survives a reload, and each conversation keeps its own", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await box(page).fill("For the newest");
    await page.reload();
    await expect(box(page)).toHaveValue("For the newest");

    await page.goto(`/c/${SECOND}`);
    await expect(box(page)).toHaveValue("");
    await box(page).fill("For the older");
    await page.goto(`/c/${FIRST}`);
    await expect(box(page)).toHaveValue("For the newest");
  });

  test("a draft in a new conversation survives a reload", async ({ page }) => {
    await fakeApi(page, { sessions: [] });
    await page.goto("/new");
    await box(page).fill("Half a thought");
    await page.reload();
    await expect(box(page)).toHaveValue("Half a thought");
  });

  test("what's saved stays until the server has it", async ({ page }) => {
    await fakeApi(page);
    await page.route(`**/api/sessions/${FIRST}/messages*`, async (r) => {
      if (r.request().method() === "POST") await new Promise(() => {}); // Never answers.
      else await r.fulfill({ json: { messages: [] } });
    });
    await page.goto(`/c/${FIRST}`);
    await box(page).fill("Don't lose this");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(box(page)).toHaveValue("");
    await page.reload();
    await expect(box(page)).toHaveValue("Don't lose this");
  });

  test("a sent message's draft is gone", async ({ page }) => {
    await fakeApi(page);
    await page.route(`**/api/sessions/${FIRST}/messages*`, (r) =>
      r.request().method() === "POST" ? r.fulfill({ status: 201, json: { message: { ...message(FIRST, "Sent"), role: "user" } } }) : r.fulfill({ json: { messages: [] } }),
    );
    await page.route(`**/api/sessions/${FIRST}/replies`, (r) => r.fulfill({ status: 500, json: { error: { message: "No." } } }));
    await page.goto(`/c/${FIRST}`);
    await box(page).fill("Sent");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await page.reload();
    await expect(box(page)).toHaveValue("");
  });
});

test.describe("an expired sign-in", () => {
  test("a send that fails because of it offers Sign in, and keeps the draft", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();

    // What Cloudflare Access does: a redirect to its own site, which a fetch can't follow.
    await page.route(`**/api/sessions/${FIRST}/messages*`, (r) =>
      r.request().method() === "POST" ? r.abort("accessdenied") : r.fulfill({ json: { messages: [] } }),
    );
    await page.route("**/api/me", (r) => r.fulfill({ status: 302, headers: { location: "https://example.cloudflareaccess.com/login" } }));

    await box(page).fill("Worth keeping");
    await page.getByRole("button", { name: "Send" }).click();
    // One critical banner, at the top of the section, said at once (Warpcore U-04): not a line in the conversation too.
    const alert = page.getByRole("alert");
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText("Your sign-in has expired.");
    await expect(alert).toContainText("Your draft is saved.");
    await expect(alert.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(box(page)).toHaveValue("Worth keeping");
  });

  test("a dropped connection says it's the connection, and waits for it", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await page.route(`**/api/sessions/${FIRST}/messages*`, (r) =>
      r.request().method() === "POST" ? r.abort("internetdisconnected") : r.fulfill({ json: { messages: [] } }),
    );
    await box(page).fill("Worth keeping");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("button", { name: "Waiting to send. Cancel" })).toBeVisible();
    await expect(page.getByText("Sends when you're back online.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(0);
    await expect(box(page)).toHaveValue("Worth keeping");
  });
});
