import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat, task, type Chat, type Task } from "./support/found";

/**
 * The shell's notices and the states that close the whole app (Warpcore U-04, U-26; cross-app
 * decisions §1 to §4): one yellow shape per screen, the phone's one strip, one banner at a time,
 * toasts, the update mark, and the focus frame. Against a small stand-in for the API. Runs in CI,
 * never on Windows.
 */

const HERE = chat(1, "Harbour plans");
const OTHERS = [chat(2, "Budget for audits"), chat(3, "Tide tables"), chat(4, "Recipes"), chat(5, "Reading list")];
const MINUTE = 60_000;
/** Waiting longest: a question with 28:14 left, as U-04 writes it. */
const QUESTION = task(1, HERE, "Add axe to the dev dependencies", "Add axe", {
  state: "needs_you",
  waiting: { kind: "question", question: "Can I add @axe-core/playwright to the dev dependencies?", permission: true, expiresInMs: 28 * MINUTE + 14_000 },
  updatedAt: new Date(Date.UTC(2026, 5, 15, 9, 0)).toISOString(),
});
const FILES = ["auth/login.ts", "auth/opaque.ts", "auth/session.ts", "sdk/client.ts", "tests/login.test.ts", "tests/opaque.test.ts"].map((path) => ({ path, change: "modified" }));
const REVIEW = task(2, HERE, "Migrate vault login to OPAQUE", "Migrate", {
  state: "needs_you",
  waiting: { kind: "proposal", summary: "Six files.", files: FILES, applyBlocked: null, applyAs: "pull_request" },
  updatedAt: new Date(Date.UTC(2026, 5, 15, 10, 0)).toISOString(),
});
const DIFF = ["--- a/auth/login.ts", "+++ b/auth/login.ts", "+one", "+two", "-three", " same"].join("\n");
const ATTENTION = {
  paused: [{ taskId: QUESTION.id, sessionId: HERE.id, issueId: "MON-0007", code: "BND-001", title: "Secret in a log", triage: "claude://claude.ai/new?q=Triage", resumable: true }],
  flagged: [{ issueId: "MON-0007", code: "BND-001", title: "Secret in a log", severity: "urgent", sessions: 1, lastSeen: new Date(0).toISOString(), triage: "claude://claude.ai/new?q=Triage", triageOpenedAt: null }],
};
const ALIAS = { alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" };

type World = {
  tasks: Task[];
  chats: Chat[];
  aliases: object[];
  canEdit: boolean;
  attention: { paused: object[]; flagged: object[] };
  spend: Record<string, unknown>;
  /** From now on, every request answers 401: the sign-in ran out. */
  signedOut: boolean;
  /** Nothing reaches the server. */
  down: boolean;
  /** The start itself answers this. */
  start: "ok" | "401" | "down" | "slow";
};

const make = (changes: Partial<World> = {}): World => ({
  tasks: [QUESTION, REVIEW],
  chats: [HERE, ...OTHERS],
  aliases: [ALIAS],
  canEdit: true,
  attention: { paused: [], flagged: [] },
  spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] },
  signedOut: false,
  down: false,
  start: "ok",
  ...changes,
});

/** Answers the app from `world`, which a test may change as it goes. */
async function serve(page: Page, world: World) {
  const asked = { needsYou: 0, release: () => {} };
  const released = new Promise<void>((done) => (asked.release = done));
  const sent = ({ said: _said, ...row }: Chat) => row;
  const expired = { status: 401, json: { error: { code: "unauthenticated", message: "Sign in." } } };
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown) => r.fulfill({ json: body });
    if (world.down) return r.abort("internetdisconnected");
    if (world.signedOut && path !== "/me") return r.fulfill(expired);
    if (path === "/me") return world.signedOut ? r.fulfill(expired) : json({ identity: { email: "viewer@example.com", sub: "u1" } });
    if (path === "/sessions" && url.searchParams.get("archived") !== "true") {
      if (world.start === "401") return r.fulfill(expired);
      if (world.start === "down") return r.abort();
      if (world.start === "slow") await released;
      return json({ sessions: world.chats.filter((c) => !c.archivedAt).map(sent) });
    }
    if (path === "/sessions") return json({ sessions: world.chats.filter((c) => c.archivedAt).map(sent) });
    if (path === "/aliases") return json({ aliases: world.aliases });
    if (path === "/spend") return json({ spend: world.spend });
    if (path === "/spend/caps") return json({ caps: { dailyUsd: 10, taskUsd: 2 } });
    if (path === "/providers") return json({ providers: [], hidden: [], canEdit: world.canEdit });
    if (path === "/sources") return json({ sources: [], keysAllowed: true });
    if (path === "/updates") return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
    if (path === "/monitor/attention") return json(world.attention);
    if (path === "/sessions/search") return json({ results: [] });
    if (path === "/docs") return json({ items: [] });
    if (path === "/tasks") {
      const state = url.searchParams.get("state");
      if (state === "needs_you") asked.needsYou += 1;
      const sessionId = url.searchParams.get("sessionId");
      return json({ tasks: world.tasks.filter((t) => (!state || t.state === state) && (!sessionId || t.sessionId === sessionId)), available: true });
    }
    const one = /^\/tasks\/([0-9a-f-]{36})(\/diff)?$/.exec(path);
    if (one) {
      const found = world.tasks.find((t) => t.id === one[1]);
      if (!found) return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such task." } } });
      return one[2] ? json({ diff: DIFF }) : json({ task: found, trace: [] });
    }
    const conversation = /^\/sessions\/([0-9a-f-]{36})(\/.*)?$/.exec(path);
    const found = conversation && world.chats.find((c) => c.id === conversation[1]);
    if (found && conversation) {
      if (r.request().method() === "PATCH") {
        const change = r.request().postDataJSON() as { archived?: boolean };
        if ("archived" in change) found.archivedAt = change.archived ? new Date().toISOString() : null;
        return json({ session: sent(found) });
      }
      if (!conversation[2]) return json({ session: sent(found) });
      if (conversation[2].startsWith("/messages")) return json({ messages: [] });
      if (conversation[2] === "/replies/active") return json({ reply: null });
      if (conversation[2] === "/docs") return json({ docs: [] });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
  return asked;
}

/** What the person sees in the needs-you yellow, bigger than a nav item's mark: blocks, strips, an agent's prompt. */
async function yellowShapes(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--needs-you-fill)";
    document.body.append(probe);
    const yellow = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return [...document.querySelectorAll<HTMLElement>("body *")].filter((el) => {
      if (getComputedStyle(el).backgroundColor !== yellow || !el.checkVisibility()) return false;
      const box = el.getBoundingClientRect();
      if (box.width < 32 || box.height < 32) return false;
      // One shape, however many boxes it's made of.
      const parent = el.parentElement;
      return !parent || getComputedStyle(parent).backgroundColor !== yellow;
    }).length;
  });
}

const block = (page: Page) => page.locator('[data-slot="needs-you"]');
const strip = (page: Page) => page.locator('[data-slot="accessory"]');

/** Opens `path` and waits for the shell to know what waits on the person. */
async function open(page: Page, path: string, world: World = make()) {
  const asked = await serve(page, world);
  await page.goto(path);
  await expect(page.locator('[data-slot="app-frame"]')).toBeVisible();
  await expect.poll(() => asked.needsYou).toBeGreaterThan(0);
  return asked;
}

const SCREENS = ["/tasks", `/c/${HERE.id}`, "/docs", "/search", "/settings", "/spend", `/tasks/${QUESTION.id}`, `/tasks/${REVIEW.id}`, `/tasks/${REVIEW.id}/review`];

for (const [size, width, height] of [
  ["phone", 390, 844],
  ["desktop", 1440, 900],
] as const) {
  test.describe(`needs you, ${size}`, () => {
    test.use({ viewport: { width, height } });

    test("with a question and a review waiting, no screen shows two needs-you shapes", async ({ page }) => {
      await open(page, "/tasks");
      for (const path of SCREENS) {
        await page.goto(path);
        await expect(page.locator('[data-slot="app-frame"]')).toBeVisible();
        // Long enough for the first look at what waits, and for a task's own page to draw its block.
        await page.waitForTimeout(800);
        const shapes = await yellowShapes(page);
        expect(shapes, path).toBeLessThanOrEqual(1);
        // Away from a waiting task's own page, the one shape is there: the block on a desktop, the strip on a phone.
        if (["/tasks", "/docs", "/search"].includes(path)) expect(shapes, path).toBe(1);
      }
    });
  });
}

test.describe("needs you on a desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("one block at the top of the content: the task waiting longest, // +1, its time, and Answer, which only opens it", async ({ page }) => {
    await open(page, "/docs");
    await expect(block(page)).toHaveCount(1);
    await expect(block(page)).toContainText("Add axe to the dev dependencies");
    await expect(block(page)).toContainText("// +1");
    await expect(block(page)).toContainText(/Denies in 28:\d\d/);
    // One solid action, no dismiss.
    await expect(block(page).getByRole("button")).toHaveText(["Answer"]);
    await expectNoBlockingViolations(page);
    await block(page).getByRole("button", { name: "Answer" }).click();
    await expect(page).toHaveURL(`/tasks/${QUESTION.id}`);
    // The task's own block is the screen's one needs-you now.
    await expect(block(page)).toHaveCount(0);
  });

  test("a review says how many files and, once read, how many lines", async ({ page }) => {
    await open(page, "/docs", make({ tasks: [REVIEW] }));
    await expect(block(page)).toContainText("006 files changed // +2 −1");
    await expect(block(page)).not.toContainText("+1 //");
    await block(page).getByRole("button", { name: "Review" }).click();
    await expect(page).toHaveURL(`/tasks/${REVIEW.id}`);
  });

  test("on Settings it stands in the page's 720 column, beside the section list, not across the page (Warpcore 8)", async ({ page }) => {
    await open(page, "/settings/appearance");
    await expect(block(page)).toHaveCount(1);
    const box = (await block(page).boundingBox())!;
    const sections = (await page.locator('[data-slot="settings-frame-nav"]').boundingBox())!;
    // Right of the section list, and no wider than the column.
    expect(box.x).toBeGreaterThan(sections.x + sections.width);
    expect(box.width).toBeLessThanOrEqual(720 + 1);
  });

  test("on Docs it keeps to the page's column, even while the empty list fills the page (Warpcore 8)", async ({ page }) => {
    await open(page, "/docs");
    const box = (await block(page).boundingBox())!;
    const head = (await page.getByRole("region", { name: "Docs" }).boundingBox())!;
    // The page's left edge, and the reading column's width (720) at most, never the 1344 across.
    expect(Math.abs(box.x - head.x)).toBeLessThanOrEqual(1);
    expect(box.width).toBeLessThanOrEqual(720 + 1);
  });

  test("in the task's own chat, Answer opens it in the conversation panel", async ({ page }) => {
    await open(page, `/c/${HERE.id}`, make({ tasks: [QUESTION] }));
    await block(page).getByRole("button", { name: "Answer" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${HERE.id}`));
    await expect(block(page)).toHaveCount(0);
  });

  test("offline is the top bar's status: Offline, not a link, and said once", async ({ page, context }) => {
    const world = make();
    await open(page, "/docs", world);
    world.down = true;
    await context.setOffline(true);
    const bar = page.locator('[data-slot="app-frame-top-bar"]');
    await expect(bar.getByText("Offline", { exact: true })).toBeVisible();
    await expect(bar.getByRole("link", { name: /Offline/ })).toHaveCount(0);
    await expect(bar.getByRole("link", { name: /^Spend/ })).toHaveCount(0);
    await expect(page.locator('[data-slot="app-frame-announcer"]')).toHaveText("You're offline. Your draft is kept.");
    world.down = false;
    await context.setOffline(false);
    await expect(bar.getByRole("link", { name: /^Spend/ })).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("the phone's one strip", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("a waiting task takes the strip: yellow, its question and time, // +1, and it can't be put away", async ({ page }) => {
    await open(page, "/docs");
    await expect(strip(page)).toHaveCount(1);
    await expect(strip(page)).toHaveAttribute("data-tone", "needs-you");
    // The time left is the strip's own countdown, after the meta (Unicron 33: it warns at five minutes and at one).
    await expect(strip(page)).toContainText(/Question \/\/ \+1 \/\/ 28:\d\d/);
    await expect(strip(page)).toContainText("Add axe to the dev dependencies");
    await expect(strip(page)).toHaveAttribute("role", "status");
    await expect(strip(page).getByRole("button", { name: /Dismiss|Not now/ })).toHaveCount(0);
    // Its text area and its action both only open the task.
    await strip(page).getByRole("button", { name: "Answer" }).click();
    await expect(page).toHaveURL(`/tasks/${QUESTION.id}`);
  });

  test("near the cap, which can be put away; spend paused, a critical banner with no close; then offline", async ({ page, context }) => {
    const world = make({ tasks: [], spend: { todayUsd: 8.2, capUsd: 10, warning: true, state: "ok", aliases: [] } });
    await open(page, "/docs", world);
    await expect(strip(page)).toContainText("Spend // $8.20 of $10.00");
    await expect(strip(page)).toContainText("Near today's cap");
    await strip(page).getByRole("button", { name: "Dismiss" }).click();
    await expect(strip(page)).toHaveCount(0);

    world.spend = { todayUsd: 10, capUsd: 10, warning: true, state: "paused", aliases: [] };
    await page.reload();
    // A strip is never critical (Unicron 1.1): paid models paused is a critical banner at the top of the section, with no close.
    await expect(strip(page)).toHaveCount(0);
    const paused = page.locator('[data-shell-notices] [data-slot="banner"]');
    await expect(paused).toHaveAttribute("data-tone", "critical");
    await expect(paused).toContainText("Paid models wait until 00:00 UTC.");
    await expect(paused.getByRole("button", { name: /Dismiss|Close/ })).toHaveCount(0);
    await paused.getByRole("button", { name: "Open Spend" }).click();
    await expect(page).toHaveURL("/spend");
    // The Spend page is about it: the banner doesn't repeat it there.
    await expect(page.locator('[data-shell-notices] [data-slot="banner"]')).toHaveCount(0);
    await page.goBack();

    world.down = true;
    await context.setOffline(true);
    await expect(strip(page)).toContainText("Offline");
    await expect(strip(page)).toContainText("Drafts are kept. Messages send when you're back.");
    world.down = false;
    await context.setOffline(false);
  });
});

test.describe("banners", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the Monitor shows on every screen, warning while something is paused, and stays away after Not now", async ({ page }) => {
    await open(page, "/docs", make({ tasks: [], attention: ATTENTION }));
    const banner = page.locator("[data-monitor-banner]");
    await expect(banner).toHaveAttribute("data-tone", "warning");
    await expect(banner).toContainText("001 paused // 001 flagged");
    await page.getByRole("link", { name: /^Tasks/ }).first().click();
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: "Not now" }).click();
    await expect(banner).toHaveCount(0);
    await page.getByRole("link", { name: /^Docs/ }).first().click();
    await expect(page).toHaveURL("/docs");
    await expect(banner).toHaveCount(0);
  });

  test("an expired sign-in is one critical banner on every screen, over the Monitor, and nothing yellow shows", async ({ page }) => {
    const world = make({ attention: ATTENTION });
    await open(page, "/docs", world);
    await expect(block(page)).toHaveCount(1);
    world.signedOut = true;
    // Any request answered 401 once the app is open.
    await page.getByRole("link", { name: /^Tasks/ }).first().click();
    // The shell's banner. (Tasks' own failed list says so too, in its place: lane A makes that its section's banner.)
    const alert = page.locator('[data-slot="banner"][role="alert"]');
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText("Your sign-in has expired.");
    await expect(alert).toContainText("Your draft is saved.");
    await expect(alert.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.locator("[data-monitor-banner]")).toHaveCount(0);
    await expect(block(page)).toHaveCount(0);
    expect(await yellowShapes(page)).toBe(0);
    await page.getByRole("link", { name: /^Docs/ }).first().click();
    await expect(alert).toContainText("Your sign-in has expired.");
  });

  test("a copy too old to read its server says so once, and Not now is kept for that build", async ({ page }) => {
    await page.route("**/build.json", (r) => r.fulfill({ json: { build: "newbuild" }, headers: { "cache-control": "no-cache" } }));
    // An answer this copy can't read: today's spend in a shape it doesn't know.
    await open(page, "/docs", make({ tasks: [], spend: { today: "a lot" } }));
    const banner = page.locator('[data-slot="banner"][data-tone="info"]');
    await expect(banner).toContainText("This copy of Warpcore is out of date.");
    await expect(banner.getByRole("button", { name: "Reload app" })).toBeVisible();
    await banner.getByRole("button", { name: "Not now" }).click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Settings, update ready" })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(banner).toHaveCount(0);
  });
});

test.describe("toasts", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("three at most, bottom left of the content, each naming the thing, with Undo", async ({ page }) => {
    await open(page, `/c/${HERE.id}`, make({ tasks: [] }));
    const list = page.getByRole("navigation", { name: "Chats" });
    for (const title of ["Budget for audits", "Tide tables", "Recipes", "Reading list"]) {
      await list.getByRole("listitem").filter({ hasText: title }).getByRole("button", { name: "Conversation actions" }).click();
      await page.getByRole("menuitem", { name: "Archive", exact: true }).click();
      await expect(list.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
    }
    const shown = page.locator('[data-sonner-toast][data-visible="true"]');
    await expect(shown.first()).toBeVisible();
    expect(await shown.count()).toBeLessThanOrEqual(3);
    await expect(shown.filter({ hasText: "Archived Reading list" })).toBeVisible();
    // No full stop, and the one action.
    for (const text of await shown.locator("[data-title]").allInnerTexts()) expect(text).not.toMatch(/\.$/);
    const box = (await shown.first().boundingBox())!;
    const content = (await page.locator('[data-slot="app-frame-main"]').boundingBox())!;
    expect(box.x).toBeLessThan(content.x + content.width / 2);
    expect(box.y).toBeGreaterThan(content.y + content.height / 2);
  });
});

test.describe("the states that close the whole app", () => {
  for (const [size, width, height] of [
    ["phone", 390, 844],
    ["desktop", 1440, 900],
  ] as const) {
    test.describe(size, () => {
      test.use({ viewport: { width, height } });

      test("signed out and can't reach are the focus frame: the lockup, one primary, no chrome", async ({ page }) => {
        const world = make({ start: "401" });
        await serve(page, world);
        await page.goto("/tasks");
        const signIn = page.getByRole("main", { name: "Sign in" });
        await expect(signIn.getByText("Sign-in // Cloudflare Access")).toBeVisible();
        await expect(signIn.getByText("Sign in to Warpcore.")).toBeVisible();
        await expect(signIn.getByText("Your drafts are kept on this device.")).toBeVisible();
        await expect(signIn.locator('[data-slot="app-lockup"]')).toBeVisible();
        await expect(signIn.getByRole("button")).toHaveText(["Sign in"]);
        await expect(page.locator('[data-slot="app-frame-top-bar"], [data-slot="app-frame-bottom-row"], [data-slot="app-frame-top-row"]')).toHaveCount(0);
        expect((await signIn.locator('[data-slot="app-frame-focus-column"]').boundingBox())!.width).toBeLessThanOrEqual(432);
        await expectNoBlockingViolations(page);

        world.start = "down";
        await page.reload();
        const cantReach = page.getByRole("main", { name: "Can't reach Warpcore" });
        await expect(cantReach.getByText("Connection", { exact: true })).toBeVisible();
        await expect(cantReach.getByText("Can't reach Warpcore.")).toBeVisible();
        await expect(cantReach.getByRole("button")).toHaveText(["Try again"]);
        await expectNoBlockingViolations(page);
      });

      test("the first run asks for a model once, and Not now is kept on the device", async ({ page }) => {
        await serve(page, make({ aliases: [], tasks: [] }));
        await page.goto("/");
        const welcome = page.getByRole("main", { name: "Welcome" });
        await expect(welcome.getByText("Connect a model.")).toBeVisible();
        await expect(welcome.getByRole("button", { name: "Connect" })).toBeVisible();
        await expectNoBlockingViolations(page);
        await welcome.getByRole("button", { name: "Not now" }).click();
        await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
        await page.reload();
        await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
        await expect(page.getByRole("main", { name: "Welcome" })).toHaveCount(0);
      });
    });
  }

  test("Connect goes to the models; someone who can't connect one never sees the step", async ({ page }) => {
    const world = make({ aliases: [], tasks: [] });
    await serve(page, world);
    await page.goto("/");
    await page.getByRole("main", { name: "Welcome" }).getByRole("button", { name: "Connect" }).click();
    await expect(page).toHaveURL("/settings/models");
    await expect(page.getByRole("main", { name: "Welcome" })).toHaveCount(0);

    world.canEdit = false;
    await page.goto("/");
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(page.getByRole("main", { name: "Welcome" })).toHaveCount(0);
  });

  test("while the app loads: the shell, the page head and skeleton rows, never the agents' motion", async ({ page }) => {
    const world = make({ start: "slow" });
    const asked = await serve(page, world);
    await page.goto("/tasks");
    await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
    await expect(page.getByText("Tasks // Loading")).toBeVisible();
    await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(5);
    await expect(page.locator('[data-slot="status-orb"]')).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
    asked.release();
    await expect(page.locator('[data-slot="skeleton"][data-variant="row"]')).toHaveCount(0);
  });
});
