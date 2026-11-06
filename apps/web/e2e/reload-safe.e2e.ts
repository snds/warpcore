import { expect, test, type Page } from "@playwright/test";

/** What survives a reload, a link, and a deploy. In a real browser, because that's where these break. */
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
  test("the bare address opens the newest, and says so in the address bar", async ({ page }) => {
    await fakeApi(page);
    await page.goto("/");
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await expect(page).toHaveURL(`/c/${FIRST}`);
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
    await page.getByRole("combobox", { name: "Conversation" }).click();
    await page.getByRole("option", { name: "An older one" }).click();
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
    await page.getByRole("button", { name: "New conversation" }).click();
    await expect(page).toHaveURL("/new");
    await page.reload();
    await expect(page.getByText("Start a conversation")).toBeVisible();
    await expect(page).toHaveURL("/new");
  });

  test("an address that goes nowhere says so", async ({ page }) => {
    await fakeApi(page);
    const gone = "99999999-9999-4999-8999-999999999999";
    await page.route(`**/api/sessions/${gone}`, (r) => r.fulfill({ status: 404, json: { error: { message: "No such session." } } }));
    await page.goto(`/c/${gone}`);
    await expect(page.getByRole("alert")).toHaveText("That conversation isn't here any more.");
    await expect(page).toHaveURL("/new");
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
    await expect(page.getByRole("alert")).toHaveText("Your sign-in has expired. Your draft is saved.");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(box(page)).toHaveValue("Worth keeping");
  });

  test("a dropped connection still says it's the connection", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await page.route(`**/api/sessions/${FIRST}/messages*`, (r) =>
      r.request().method() === "POST" ? r.abort("internetdisconnected") : r.fulfill({ json: { messages: [] } }),
    );
    await box(page).fill("Worth keeping");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("alert")).toContainText("Check your connection");
    await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(0);
    await expect(box(page)).toHaveValue("Worth keeping");
  });
});

test.describe("a new deploy", () => {
  /** The server starts offering other files, as it does after a deploy. Only the check sees it. */
  async function deploy(page: Page) {
    await page.route("**/", async (r) => {
      if (r.request().resourceType() !== "fetch") return r.fallback();
      const response = await r.fetch();
      await r.fulfill({ response, body: (await response.text()).replace(/\/assets\/index-[^"]+\.js/, "/assets/index-newbuild.js") });
    });
  }

  const banner = (page: Page) => page.getByRole("status").filter({ hasText: "A new version of Warpcore is ready." });

  test("shows nothing while the build is current", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(300);
    await expect(banner(page)).toHaveCount(0);
  });

  test("offers a reload, and never reloads by itself", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await box(page).fill("Mid-task");
    await page.evaluate(() => ((window as never as { stillHere: boolean }).stillHere = true));

    await deploy(page);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(banner(page)).toBeVisible();
    expect(await page.evaluate(() => (window as never as { stillHere?: boolean }).stillHere)).toBe(true);
    await expect(box(page)).toHaveValue("Mid-task");

    await banner(page).getByRole("button", { name: "Reload" }).click();
    await expect(box(page)).toHaveValue("Mid-task");
    await expect(page).toHaveURL(`/c/${FIRST}`);
  });

  test("can wait", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await expect(page.getByText("Inside The newest one")).toBeVisible();
    await deploy(page);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await banner(page).getByRole("button", { name: "Not now" }).click();
    await expect(banner(page)).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(300);
    await expect(banner(page)).toHaveCount(0);
  });
});

test.describe("the slot on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a reload comes back to it", async ({ page }) => {
    await fakeApi(page);
    await page.goto(`/c/${FIRST}`);
    await page.getByRole("navigation", { name: "Slots" }).getByRole("button", { name: "Tasks" }).click();
    await page.reload();
    await expect(page.getByRole("region", { name: "Tasks" })).toBeVisible();
  });
});
