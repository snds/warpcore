import { expect, test, type BrowserContext, type Page } from "@playwright/test";

/** Losing the connection and getting it back, against a fake API that can go quiet. */

/** The app looks for the server every 5 s while it's away, if the browser doesn't say it's back first. */
const BACK = { timeout: 15_000 };
const ID = "11111111-1111-4111-8111-111111111111";
const REPLY = "44444444-4444-4444-8444-444444444444";
const AT = new Date(Date.UTC(2026, 10, 5, 12, 0)).toISOString();

const session = { id: ID, title: "Kept for the train", projectTag: null, partition: "personal", lastSeq: 1, createdAt: AT, updatedAt: AT };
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

type World = { down: boolean; sent: string[] };

async function serve(page: Page | BrowserContext, world: World) {
  // Everything under /api goes quiet while the world is down, as it does in a tunnel.
  await page.route("**/api/**", async (r) => {
    if (world.down) return r.abort("internetdisconnected");
    const url = new URL(r.request().url());
    const path = url.pathname;
    const method = r.request().method();
    if (path === "/api/me") return r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } });
    if (path === "/api/health") return r.fulfill({ json: { status: "ok", service: "warpcore-api", version: "0" } });
    if (path === "/api/aliases") return r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } });
    if (path === "/api/spend") return r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } });
    if (path === "/api/sessions") return r.fulfill({ json: { sessions: [session] } });
    if (path === `/api/sessions/${ID}`) return r.fulfill({ json: { session } });
    if (path === `/api/sessions/${ID}/messages` && method === "POST") {
      const { content } = r.request().postDataJSON() as { content: string };
      world.sent.push(content);
      return r.fulfill({ status: 201, json: { message: message(2, content, "user") } });
    }
    // What a real server holds, so a refresh on coming back agrees with what's on screen.
    if (path === `/api/sessions/${ID}/messages`) {
      const said = world.sent.length ? [message(2, world.sent.at(-1)!, "user"), message(3, "Answered once back")] : [];
      return r.fulfill({ json: { messages: [message(1, "Readable on the train"), ...said] } });
    }
    if (path === `/api/sessions/${ID}/replies/active`) return r.fulfill({ json: { reply: null } });
    if (path === `/api/sessions/${ID}/replies`) return r.fulfill({ status: 202, json: { reply: { id: REPLY, sessionId: ID, alias: "draft", state: "running" } } });
    if (path.startsWith(`/api/sessions/${ID}/replies/${REPLY}/events`)) {
      return r.fulfill({ headers: { "content-type": "text/event-stream" }, body: `id: 1\ndata: ${JSON.stringify({ type: "done", message: message(3, "Answered once back") })}\n\n` });
    }
    return r.fulfill({ status: 404, json: { error: { message: "No such route." } } });
  });
}

async function goOffline(context: BrowserContext, world: World, down: boolean) {
  world.down = down;
  await context.setOffline(down);
}

test("going offline shows one mark, keeps the box, and Send waits until it's back", async ({ page, context }) => {
  const world: World = { down: false, sent: [] };
  await serve(page, world);
  await page.goto(`/c/${ID}`);
  await expect(page.getByText("Readable on the train")).toBeVisible();
  await expect(page.getByText("Offline", { exact: true })).toHaveCount(0);

  await goOffline(context, world, true);
  await expect(page.getByText("Offline", { exact: true })).toBeVisible();

  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill("Written in the tunnel");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("button", { name: "Waiting to send. Cancel" })).toBeVisible();
  await expect(page.getByText("Your message will be sent when you're back online.")).toBeVisible();
  // Still editable while it waits.
  await box.fill("Written in the tunnel, and then some");
  expect(world.sent).toEqual([]);

  await goOffline(context, world, false);
  // In steps, so a failure says which one didn't happen.
  await expect(page.getByText("Offline", { exact: true })).toHaveCount(0, BACK);
  await expect.poll(() => world.sent, BACK).toEqual(["Written in the tunnel, and then some"]);
  await expect(page.getByText("Answered once back")).toBeVisible(BACK);
  expect(world.sent).toEqual(["Written in the tunnel, and then some"]);
  await expect(page.getByText("Offline", { exact: true })).toHaveCount(0);
});

test.describe("with the app kept on the device", () => {
  test.use({ serviceWorkers: "allow" });

  test("it opens with no connection, shows what was read, and carries on once back", async ({ page, context }) => {
    const world: World = { down: false, sent: [] };
    // The context's routes see what a service worker passes on, which a page's may not.
    await serve(context, world);
    await page.goto(`/c/${ID}`);
    await expect(page.getByText("Readable on the train")).toBeVisible();
    // The worker has taken over and kept the app's files.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));
    });
    // Everything the page loaded, lazy files included, is kept before the connection goes.
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const assets = await caches.open("warpcore-assets-v1");
            // Only what arrived: a file that failed to load can't be kept, and isn't needed.
            const loaded = (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
              .filter((e) => (e.responseStatus ?? 200) === 200)
              .map((e) => new URL(e.name).pathname)
              .filter((p) => p.startsWith("/assets/"));
            const kept = await Promise.all(loaded.map(async (p) => ((await assets.match(p)) ? null : p)));
            return loaded.length === 0 ? ["nothing loaded"] : kept.filter(Boolean);
          }),
        { timeout: 15_000 },
      )
      .toEqual([]);

    const said: string[] = [];
    page.on("console", (m) => said.push(`${m.type()}: ${m.text()}`));
    page.on("pageerror", (e) => said.push(`pageerror: ${e.message}`));
    await goOffline(context, world, true);
    await page.reload();
    try {
      await expect(page.getByText("Readable on the train")).toBeVisible();
    } catch (err) {
      // What the kept page showed instead, for the CI log.
      const shown = await page.evaluate(async () => ({
        text: document.body.innerText.slice(0, 600),
        controlled: Boolean(navigator.serviceWorker.controller),
        dbs: (await indexedDB.databases?.())?.map((d) => d.name) ?? [],
      }));
      console.log("offline reload showed:", JSON.stringify(shown), said.join(" | "));
      throw err;
    }
    await expect(page.getByText("Offline", { exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeEditable();

    await goOffline(context, world, false);
    await expect(page.getByText("Offline", { exact: true })).toHaveCount(0, BACK);
    await page.getByRole("textbox", { name: "Message" }).fill("Back on land");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Answered once back")).toBeVisible();
    expect(world.sent).toEqual(["Back on land"]);
  });
  test("the worker never answers for the server: not build.json, not the API", async ({ page, context }) => {
    const world: World = { down: false, sent: [] };
    await serve(context, world);
    // A build no kept copy could name, changing on every look.
    let looks = 0;
    await context.route("**/build.json", (r) => (world.down ? r.abort("internetdisconnected") : r.fulfill({ json: { build: `server-${++looks}` }, headers: { "cache-control": "no-cache" } })));
    await page.goto(`/c/${ID}`);
    await expect(page.getByText("Readable on the train")).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));
    });

    const look = () =>
      page.evaluate(async () => {
        const build = await fetch("/build.json", { cache: "no-store" }).then((r) => r.json() as Promise<{ build: string }>);
        const health = await fetch("/api/health").then((r) => r.status);
        return { build: build.build, health };
      });
    // Online, each look is the server's newest answer, never a kept one.
    const first = await look();
    const second = await look();
    expect(first.build).toMatch(/^server-\d+$/);
    expect(second.build).not.toBe(first.build);
    expect(first.health).toBe(200);

    // And nothing of either was kept: not under their addresses, in any cache.
    const kept = await page.evaluate(async () => {
      const found: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) found.push(new URL(request.url).pathname);
      }
      return found.filter((path) => path === "/build.json" || path.startsWith("/api/"));
    });
    expect(kept).toEqual([]);

    // Offline, both fail, as they should: the worker doesn't make up an answer.
    await goOffline(context, world, true);
    const offline = await page.evaluate(async () => {
      const failed = (path: string) => fetch(path, { cache: "no-store" }).then(() => false, () => true);
      return { build: await failed("/build.json"), api: await failed("/api/health") };
    });
    expect(offline).toEqual({ build: true, api: true });
    await goOffline(context, world, false);
  });
});
