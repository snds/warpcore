import { expect, test, type Page } from "@playwright/test";

/** Leaving the app and coming back, while another device carries on. The server's list is the only link. */
const OLD = "11111111-1111-4111-8111-111111111111";
const NEW = "22222222-2222-4222-8222-222222222222";
const REPLY = "44444444-4444-4444-8444-444444444444";
const AT = (minute: number) => new Date(Date.UTC(2026, 10, 5, 12, minute)).toISOString();

const session = (id: string, title: string, minute: number) => ({ id, title, projectTag: null, partition: "personal", lastSeq: 1, createdAt: AT(0), updatedAt: AT(minute) });
const message = (sessionId: string, seq: number, content: string) => ({
  id: `33333333-3333-4333-8333-${String(seq).padStart(12, "0")}`,
  sessionId,
  seq,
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
  createdAt: AT(0),
});

type World = { sessions: ReturnType<typeof session>[]; messages: Record<string, ReturnType<typeof message>[]>; running: Record<string, boolean>; listAsks: number };

async function open(page: Page, path: string, world: World) {
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => {
    world.listAsks++;
    return r.fulfill({ json: { sessions: world.sessions } });
  });
  for (const id of [OLD, NEW]) {
    await page.route(`**/api/sessions/${id}`, (r) => r.fulfill({ json: { session: world.sessions.find((s) => s.id === id) ?? session(id, "?", 0) } }));
    await page.route(`**/api/sessions/${id}/messages*`, (r) => r.fulfill({ json: { messages: world.messages[id] ?? [] } }));
    await page.route(`**/api/sessions/${id}/replies/active`, (r) =>
      r.fulfill({ json: { reply: world.running[id] ? { id: REPLY, sessionId: id, alias: "draft", state: "running" } : null } }),
    );
    await page.route(`**/api/sessions/${id}/replies/${REPLY}/events*`, (r) =>
      r.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: `id: 1\ndata: ${JSON.stringify({ type: "token", text: "Still being written on the desktop" })}\n\n`,
      }),
    );
  }
  await page.goto(path);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
}

/** Going away and coming back, as a browser reports it. */
async function leaveAndReturn(page: Page) {
  await page.evaluate(() => {
    const set = (state: string) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    set("hidden");
    set("visible");
  });
}

const starting = (): World => ({
  sessions: [session(OLD, "The old one", 1)],
  messages: { [OLD]: [message(OLD, 1, "Inside the old one")], [NEW]: [message(NEW, 1, "Started on the desktop")] },
  running: {},
  listAsks: 0,
});
const desktopStartsOne = (world: World) => world.sessions.unshift(session(NEW, "From the desktop", 5));

/** The chat's strip, not the frame's polite region, which keeps the strip's last words. */
const strip = (page: Page) => page.locator('[data-slot="accessory"]');

test("left on an older conversation, it comes back to the one started elsewhere", async ({ page }) => {
  const world = starting();
  await open(page, `/c/${OLD}`, world);
  await expect(page.getByText("Inside the old one")).toBeVisible();

  desktopStartsOne(world);
  await leaveAndReturn(page);

  await expect(page.getByText("Started on the desktop")).toBeVisible();
  await expect(page).toHaveURL(`/c/${NEW}`);

  // Back goes where they were, so nothing's lost by the move.
  await page.goBack();
  await expect(page.getByText("Inside the old one")).toBeVisible();
});

test("left on a new conversation, it does the same", async ({ page }) => {
  const world = starting();
  world.sessions = [];
  await open(page, "/new", world);
  desktopStartsOne(world);
  await leaveAndReturn(page);
  await expect(page.getByText("Started on the desktop")).toBeVisible();
  await expect(page).toHaveURL(`/c/${NEW}`);
});

test("a reply still being written elsewhere is picked up mid-stream", async ({ page }) => {
  const world = starting();
  await open(page, `/c/${OLD}`, world);
  desktopStartsOne(world);
  world.running[NEW] = true;
  await leaveAndReturn(page);
  await expect(page.getByText("Still being written on the desktop")).toBeVisible();
});

test("a half-written draft isn't interrupted: it offers the move instead", async ({ page }) => {
  const world = starting();
  await open(page, `/c/${OLD}`, world);
  await page.getByRole("textbox", { name: "Message" }).fill("Half a thought");

  desktopStartsOne(world);
  await leaveAndReturn(page);

  // The chat's strip above the composer (U-04): `New activity`, that chat's title, Open, Not now.
  const bar = strip(page).filter({ hasText: "From the desktop" });
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute("role", "status");
  await expect(bar.locator('[data-slot="accessory-meta"]')).toHaveText("New activity");
  await expect(page).toHaveURL(`/c/${OLD}`);
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");

  await bar.getByRole("button", { name: "Open" }).click();
  await expect(page.getByText("Started on the desktop")).toBeVisible();
  await expect(bar).toHaveCount(0);

  await page.goBack();
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("Half a thought");
});

test("the offer can be turned down", async ({ page }) => {
  const world = starting();
  await open(page, `/c/${OLD}`, world);
  await page.getByRole("textbox", { name: "Message" }).fill("Half a thought");
  desktopStartsOne(world);
  await leaveAndReturn(page);
  const bar = strip(page).filter({ hasText: "New activity" });
  await bar.getByRole("button", { name: "Not now" }).click();
  await expect(bar).toHaveCount(0);
  await expect(page).toHaveURL(`/c/${OLD}`);
});

test("with nothing new, coming back stays put", async ({ page }) => {
  const world = starting();
  world.sessions.push(session(NEW, "An older one still", 0));
  await open(page, `/c/${NEW}`, world);
  await expect(page.getByText("Started on the desktop")).toBeVisible();
  await page.waitForTimeout(2100);
  await leaveAndReturn(page);
  await expect.poll(() => world.listAsks).toBeGreaterThan(1);
  await expect(page).toHaveURL(`/c/${NEW}`);
  await expect(strip(page).filter({ hasText: "New activity" })).toHaveCount(0);
});

test("coming back shows new messages in the conversation that's open", async ({ page }) => {
  const world = starting();
  await open(page, `/c/${OLD}`, world);
  world.messages[OLD]!.push(message(OLD, 2, "Added on the phone's other half"));
  world.sessions[0] = session(OLD, "The old one", 9);
  await leaveAndReturn(page);
  await expect(page.getByText("Added on the phone's other half")).toBeVisible();
  await expect(page).toHaveURL(`/c/${OLD}`);
});

test("it still refreshes after a reply has finished here", async ({ page }) => {
  const world = starting();
  await open(page, `/c/${OLD}`, world);
  await page.route(`**/api/sessions/${OLD}/messages*`, (r) =>
    r.request().method() === "POST"
      ? r.fulfill({ status: 201, json: { message: { ...message(OLD, 2, "Hello"), role: "user" } } })
      : r.fulfill({ json: { messages: world.messages[OLD] } }),
  );
  await page.route(`**/api/sessions/${OLD}/replies`, (r) => r.fulfill({ status: 202, json: { reply: { id: REPLY, sessionId: OLD, alias: "draft", state: "running" } } }));
  await page.route(`**/api/sessions/${OLD}/replies/${REPLY}/events*`, (r) =>
    r.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: `id: 1\ndata: ${JSON.stringify({ type: "done", message: message(OLD, 3, "Finished here") })}\n\n`,
    }),
  );
  await page.getByRole("textbox", { name: "Message" }).fill("Hello");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Finished here")).toBeVisible();

  world.messages[OLD]!.push(message(OLD, 4, "Then the desktop added this"));
  await page.waitForTimeout(2100);
  await leaveAndReturn(page);
  await expect(page.getByText("Then the desktop added this")).toBeVisible();
});

test("a frozen app that only reports focus still catches up", async ({ page }) => {
  const world = starting();
  await open(page, `/c/${OLD}`, world);
  desktopStartsOne(world);
  await page.waitForTimeout(2100);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Started on the desktop")).toBeVisible();
});

test.describe("left open in view", () => {
  test("it notices by itself, and offers rather than moves", async ({ page }) => {
    await page.clock.install();
    const world = starting();
    await open(page, `/c/${OLD}`, world);
    await expect(page.getByText("Inside the old one")).toBeVisible();

    world.messages[OLD]!.push(message(OLD, 2, "Added while it sat open"));
    desktopStartsOne(world);
    await page.clock.fastForward(16_000);

    await expect(page.getByText("Added while it sat open")).toBeVisible();
    await expect(strip(page).filter({ hasText: "From the desktop" })).toBeVisible();
    await expect(page).toHaveURL(`/c/${OLD}`);
  });

  test("it doesn't ask while hidden", async ({ page }) => {
    await page.clock.install();
    const world = starting();
    await open(page, `/c/${OLD}`, world);
    await page.evaluate(() => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }));
    const before = world.listAsks;
    await page.clock.fastForward(60_000);
    await page.waitForTimeout(100);
    expect(world.listAsks).toBe(before);
  });
});
