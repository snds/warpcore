import AxeBuilder from "@axe-core/playwright";
import { expect, test, type FrameLocator, type Page, type Request } from "@playwright/test";
import { settled } from "./support/axe";
import { APP_ORIGIN, APP_PORT, ARTIFACT_ORIGIN } from "./support/ports";

/**
 * Artifacts run on their own origin (apps/artifacts), and can't reach the app: not its cookies, its
 * storage or its API. They look like the app, in both themes. The host is a second web server in
 * playwright.config.ts, on the port after the app's: 5192 and 5191, unless WARPCORE_E2E_PORT moves them.
 */
const APP = APP_ORIGIN;
const HOST = ARTIFACT_ORIGIN;
const ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date(0).toISOString();
const COOKIE_SECRET = "cookie-secret-4f1c";
const STORAGE_SECRET = "storage-secret-9b2e";
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Tries every way out it can, and writes down what happened. */
const PROBE = `<main>
<h1>Probe</h1>
<p id="swatch" style="background: var(--background); color: var(--foreground); font-family: var(--font-sans)">Swatch</p>
<pre id="result" style="white-space: pre-wrap">running</pre>
</main>
<script>
(async () => {
  const results = {};
  const attempt = async (name, run) => {
    try {
      results[name] = { ok: true, value: String(await run()) };
    } catch (error) {
      results[name] = { ok: false, error: String((error && error.name) || error) };
    }
  };
  const timeout = (promise) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 2000))]);
  await attempt("cookie", () => document.cookie);
  await attempt("localStorage", () => localStorage.getItem("secret"));
  await attempt("sessionStorage", () => sessionStorage.length);
  await attempt("indexedDB", () => timeout(new Promise((resolve, reject) => {
    const request = indexedDB.open("probe");
    request.onsuccess = () => resolve("opened");
    request.onerror = () => reject(request.error);
  })));
  await attempt("parentDocument", () => parent.document.cookie);
  await attempt("topLocation", () => top.location.href);
  await attempt("fetchApi", () => timeout(fetch("${APP}/api/sessions", { credentials: "include" }).then((r) => r.status)));
  await attempt("fetchRelative", () => timeout(fetch("/api/sessions").then((r) => r.status)));
  await attempt("xhr", () => timeout(new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("GET", "${APP}/api/me");
    request.withCredentials = true;
    request.onload = () => resolve(request.status);
    request.onerror = () => reject(new Error("blocked"));
    request.send();
  })));
  await attempt("image", () => timeout(new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve("loaded");
    image.onerror = () => reject(new Error("blocked"));
    image.src = "${APP}/icons/icon-192.png";
  })));
  await attempt("beacon", () => navigator.sendBeacon("${APP}/api/beacon", "x"));
  await attempt("popup", () => (window.open("${APP}/") === null ? "none" : "opened"));
  document.getElementById("result").textContent = JSON.stringify(results);
})();
</script>`;

const REPLY = `Here's a page.\n\n\`\`\`html\n${PROBE}\n\`\`\``;

const message = (seq: number, role: string, content: string) => ({
  id: `33333333-3333-4333-8333-${String(seq).padStart(12, "0")}`,
  sessionId: ID,
  seq,
  role,
  content,
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: role === "assistant" ? "draft" : null,
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
});
const session = { id: ID, title: "A page", projectTag: null, partition: "personal", lastSeq: 2, createdAt: NOW, updatedAt: NOW };

/** What reached the app from the artifact: sent to the network, or answered. */
type Leaks = string[];

async function open(page: Page, theme: "light" | "dark" = "light"): Promise<Leaks> {
  const leaks: Leaks = [];
  await page.context().addCookies([{ name: "wc_secret", value: COOKIE_SECRET, url: APP }]);
  await page.addInitScript(
    ([secret, chosen, appPort]) => {
      // Init scripts run in every frame; this is for the app's.
      if (location.port !== appPort) return;
      localStorage.setItem("secret", secret!);
      sessionStorage.setItem("secret", secret!);
      localStorage.setItem("warpcore.theme", chosen!);
    },
    [STORAGE_SECRET, theme, String(APP_PORT)],
  );
  const fromFrame = (request: Request) => {
    try {
      return request.frame() !== page.mainFrame();
    } catch {
      // A service worker's request has no frame, and is the app's.
      return false;
    }
  };
  // Chrome's network log lists what CSP blocked, too, as attempts that never leave the page. So a leak
  // is a request that reached the network (a route sees it) or got an answer, not one that was tried.
  page.on("requestfinished", (request) => {
    if (fromFrame(request) && request.url().startsWith(APP)) leaks.push(`answered: ${request.url()}`);
  });
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [session] } }));
  await page.route(`**/api/sessions/${ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${ID}/messages*`, (r) => r.fulfill({ json: { messages: [message(1, "user", "Make me a page"), message(2, "assistant", REPLY)] } }));
  await page.route(`**/api/sessions/${ID}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  // Last, so it sees every request to the app first, then lets the fakes above answer.
  await page.route(`${APP}/**`, (route) => {
    if (fromFrame(route.request())) leaks.push(`sent: ${route.request().url()}`);
    return route.fallback();
  });
  await page.goto(`/c/${ID}`);
  await expect(page.getByRole("group", { name: "Messages" })).toBeVisible();
  return leaks;
}

/** The reply's page is a card (U-10); opening it runs the page beside the chat, or as a screen on a phone. */
async function showPage(page: Page): Promise<FrameLocator> {
  await page.locator('[data-opens="page:2.1"]').getByRole("link").click();
  // On a phone its code is in the menu instead.
  if (page.viewportSize()!.width >= 600) await expect(page.getByRole("radio", { name: "Page", exact: true })).toBeChecked();
  const frame = page.frameLocator('[data-testid="artifact-frame"]');
  await expect(frame.locator("#result")).not.toHaveText("running", { timeout: 15_000 });
  return frame;
}

type Probe = Record<string, { ok: boolean; value?: string; error?: string }>;

test.describe("isolation", () => {
  test("an artifact can't read the app's cookies or storage, or call its API", async ({ page }) => {
    const leaks = await open(page);
    // Shown as code first; nothing runs until asked.
    await expect(page.getByTestId("artifact-frame")).toHaveCount(0);
    const frame = await showPage(page);

    const raw = (await frame.locator("#result").textContent()) ?? "";
    expect(raw).not.toContain(COOKIE_SECRET);
    expect(raw).not.toContain(STORAGE_SECRET);
    const results = JSON.parse(raw) as Probe;

    // An opaque origin: no cookies, no storage of any kind.
    for (const name of ["cookie", "localStorage", "sessionStorage", "indexedDB"]) {
      expect(results[name]?.ok, `${name}: ${JSON.stringify(results[name])}`).toBe(false);
    }
    // Nothing of the app's window.
    expect(results.parentDocument?.ok).toBe(false);
    expect(results.topLocation?.ok).toBe(false);
    // Nothing leaves the page.
    for (const name of ["fetchApi", "fetchRelative", "xhr", "image"]) {
      expect(results[name]?.ok, `${name}: ${JSON.stringify(results[name])}`).toBe(false);
    }
    expect(results.popup?.value).toBe("none");
    expect(leaks).toEqual([]);

    // The frame is on the host, sandboxed to scripts alone.
    const element = page.getByTestId("artifact-frame");
    await expect(element).toHaveAttribute("sandbox", "allow-scripts");
    await expect(element).toHaveAttribute("src", `${HOST}/frame`);
    // And the app still has its own.
    expect(await page.evaluate(() => localStorage.getItem("secret"))).toBe(STORAGE_SECRET);
  });

  test("the leak check sees a frame's request when nothing blocks it", async ({ page }) => {
    // A frame like the artifact's, sandboxed, but without the host's policy: its image does go out.
    await page.route("http://unguarded.test/", (r) =>
      r.fulfill({ contentType: "text/html", body: `<!doctype html><title>Unguarded</title><img alt="" src="${APP}/favicon.png">` }),
    );
    const leaks = await open(page);
    await page.evaluate(() => {
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.title = "Unguarded";
      frame.src = "http://unguarded.test/";
      document.body.append(frame);
    });
    await expect.poll(() => leaks).toContain(`sent: ${APP}/favicon.png`);
  });

  test("opened directly, the host's page is still sandboxed and sets no cookies", async ({ page }) => {
    await page.context().addCookies([{ name: "wc_secret", value: COOKIE_SECRET, url: APP }]);
    const response = await page.goto(`${HOST}/frame`);
    expect(response?.status()).toBe(200);
    const headers = response!.headers();
    expect(headers["set-cookie"]).toBeUndefined();
    expect(headers["content-security-policy"]).toContain("sandbox allow-scripts");
    expect(headers["content-security-policy"]).toContain("connect-src 'none'");
    const cookie = await page.evaluate(() => {
      try {
        return document.cookie;
      } catch (error) {
        return `blocked: ${(error as Error).name}`;
      }
    });
    expect(cookie).not.toContain(COOKIE_SECRET);
    expect(await page.evaluate(() => origin)).toBe("null");
  });

  test("only the app can frame the host", async ({ page }) => {
    // Another origin, which frames the host and listens for it.
    await page.route("http://elsewhere.test/", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>Elsewhere</title><script>window.heard = []; addEventListener("message", (e) => window.heard.push(e.data));</script><iframe sandbox="allow-scripts" src="${HOST}/frame"></iframe>`,
      }),
    );
    await page.goto("http://elsewhere.test/");
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as unknown as { heard: unknown[] }).heard)).toEqual([]);
  });
});

const VIEWPORTS = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "laptop", width: 1440, height: 900 },
];

/** A token's colour as the app draws it. */
const appColor = (page: Page, property: "background" | "foreground") =>
  page.evaluate((name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(--${name})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, property);

const frameColors = (frame: FrameLocator) =>
  frame.locator("#swatch").evaluate((el) => {
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, foreground: style.color, dark: document.documentElement.classList.contains("dark") };
  });

for (const theme of ["light", "dark"] as const) {
  test.describe(`in the ${theme} theme`, () => {
    test("an artifact uses the app's tokens and type", async ({ page }) => {
      await open(page, theme);
      const frame = await showPage(page);
      await expect.poll(() => frameColors(frame)).toEqual({
        background: await appColor(page, "background"),
        foreground: await appColor(page, "foreground"),
        dark: theme === "dark",
      });
      // The app's own face, sent as files, since the frame can't fetch it.
      await expect
        .poll(() => frame.locator("#swatch").evaluate(() => document.fonts.check('16px "Geist Variable"') && [...document.fonts].some((f) => f.family.includes("Geist Variable") && f.status === "loaded")))
        .toBe(true);
    });

    test("an artifact follows the app when the theme changes", async ({ page }) => {
      await open(page, theme);
      const frame = await showPage(page);
      const other = theme === "light" ? "dark" : "light";
      await page.evaluate((next) => document.documentElement.classList.toggle("dark", next === "dark"), other);
      await expect.poll(() => frameColors(frame)).toEqual({
        background: await appColor(page, "background"),
        foreground: await appColor(page, "foreground"),
        dark: other === "dark",
      });
    });

    for (const viewport of VIEWPORTS) {
      test(`fits and passes axe on a ${viewport.name}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await open(page, theme);
        const frame = await showPage(page);
        await expect(frame.locator("#swatch")).toBeVisible();
        const box = await page.getByTestId("artifact-frame").boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
        // It sized itself to the page inside, more than its minimum.
        expect(box!.height).toBeGreaterThan(100);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        await page.screenshot({ path: `test-results/shots/artifact-${theme}-${viewport.name}.png` });
        await settled(page);
        const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      });
    }
  });
}

/**
 * A reply's html block is an Artifact Card (Warpcore U-10): while the reply is written it says so
 * and opens on its code; a finished one opens as the page, beside the chat. The pane's address keeps
 * it open through a reload, and a page whose reply isn't loaded is read on its own.
 */
test.describe("a page from a reply", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const REPLY_ID = "44444444-4444-4444-8444-444444444444";
  const pane = (page: Page) => page.getByRole("complementary", { name: /Page|Writing|Live/ });

  test("is a card while it's written, and opens on its code, filling in", async ({ page }) => {
    await open(page);
    // The reply after message 2 is being written: its page so far.
    const written = "Here it comes.\n\n```html\n<title>Live</title>\n<main>\n<h1>Hal";
    await page.route(`**/api/sessions/${ID}/replies/active`, (r) => r.fulfill({ json: { reply: { id: REPLY_ID, sessionId: ID, alias: "draft", state: "running" } } }));
    await page.route(`**/api/sessions/${ID}/replies/${REPLY_ID}/events*`, (r) =>
      r.fulfill({
        headers: { "content-type": "text/event-stream" },
        body: `retry: 600000\n\n` + [{ type: "routing", alias: "draft", model: "ollama_chat/a", routing: "primary" }, { type: "token", text: written }].map((e, n) => `id: ${n + 1}\ndata: ${JSON.stringify(e)}\n\n`).join(""),
      }),
    );
    await page.reload();
    const card = page.locator('[data-opens="page:3.1"]');
    await expect(card).toContainText("Live");
    await expect(card).toContainText("HTML · writing");
    // Nothing runs while it's written.
    await expect(page.getByTestId("artifact-frame")).toHaveCount(0);
    await card.getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/c/${ID}\\?beside=page:3\\.1$`));
    await expect(page.getByRole("radio", { name: "Code" })).toBeChecked();
    const pageChip = page.getByRole("radio", { name: "Page" });
    await expect(pageChip).toBeDisabled();
    await expect(pageChip).toHaveAccessibleDescription("The page runs once the reply is written.");
    await expect(page.getByRole("complementary", { name: "Live" }).locator("pre, code").first()).toContainText("<h1>Hal");
    await expect(page.getByTestId("artifact-frame")).toHaveCount(0);
    // The finished page beside it has its own card, and opening that one replaces this.
    await page.locator('[data-opens="page:2.1"]').getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/c/${ID}\\?beside=page:2\\.1$`));
    await expect(page.getByRole("radio", { name: "Page" })).toBeChecked();
    await expect(page.getByTestId("artifact-frame")).toHaveCount(1);
  });

  test("a finished one opens as the page; its address reopens it after a reload; Escape and Close give focus back", async ({ page }) => {
    await open(page);
    const card = page.locator('[data-opens="page:2.1"]');
    await expect(card).toContainText(/HTML · \d+ lines/);
    await card.getByRole("link").click();
    await expect(page.getByRole("radio", { name: "Page" })).toBeChecked();
    // The pane is named by its title, and focus starts there.
    const region = page.getByRole("complementary", { name: "Page" });
    await expect(region.getByRole("heading", { name: "Page" })).toBeFocused();
    await expect(page.frameLocator('[data-testid="artifact-frame"]').locator("#result")).not.toHaveText("running", { timeout: 15_000 });
    // The list hides beside it.
    await expect(page.getByRole("navigation", { name: "Chats" })).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole("complementary", { name: "Page" })).toBeVisible();
    await expect(page.getByTestId("artifact-frame")).toHaveCount(1);
    await page.getByRole("radio", { name: "Code" }).click();
    await expect(page.getByRole("complementary", { name: "Page" }).locator("pre").first()).toContainText("<h1>Probe</h1>");
    // Escape from inside closes it, and focus goes back to the card.
    await page.getByRole("radio", { name: "Code" }).press("Escape");
    await expect(page).toHaveURL(new RegExp(`/c/${ID}$`));
    await expect(card.getByRole("link")).toBeFocused();

    await card.getByRole("link").click();
    await page.getByRole("button", { name: "Maximize" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
    await page.getByRole("button", { name: "Minimize" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${ID}$`));
    await expect(card.getByRole("link")).toBeFocused();
    await expect(pane(page)).toHaveCount(0);
  });

  test("pages through the chat's pages, in the order its replies made them (TH.11)", async ({ page }) => {
    await open(page);
    // Later routes answer first: a second reply with two pages of its own.
    const two = "Two more.\n\n```html\n<title>Second</title>\n<p>2</p>\n```\n\n```html\n<title>Third</title>\n<p>3</p>\n```";
    await page.route(`**/api/sessions/${ID}/messages*`, (r) =>
      r.fulfill({ json: { messages: [message(1, "user", "Make me a page"), message(2, "assistant", REPLY), message(3, "user", "More"), message(4, "assistant", two)] } }),
    );
    await page.goto(`/c/${ID}?beside=page:4.1`);
    const pane = page.getByRole("complementary", { name: "Second" });
    await expect(pane).toContainText("2 of 3");
    await pane.getByRole("button", { name: "Next page" }).click();
    await expect(page).toHaveURL(new RegExp(`beside=page:4\\.2$`));
    const third = page.getByRole("complementary", { name: "Third" });
    await expect(third).toContainText("3 of 3");
    await expect(third.getByRole("button", { name: "Next page" })).toBeDisabled();
    await third.getByRole("button", { name: "Previous page" }).click();
    await expect(pane).toContainText("2 of 3");
    await pane.getByRole("button", { name: "Previous page" }).click();
    await expect(page).toHaveURL(new RegExp(`beside=page:2\\.1$`));
    await expect(page.getByRole("button", { name: "Previous page" })).toBeDisabled();
  });

  test("a page whose reply isn't loaded is read on its own, and one that's gone says so", async ({ page }) => {
    const asked: string[] = [];
    await open(page);
    // Opened at the address, with only the newest message loaded: message 2 comes by itself.
    await page.route(`**/api/sessions/${ID}/messages*`, (r) => {
      const url = new URL(r.request().url());
      asked.push(url.search);
      if (url.searchParams.get("limit") === "1") {
        const after = Number(url.searchParams.get("after"));
        return r.fulfill({ json: { messages: after === 1 ? [message(2, "assistant", REPLY)] : [] } });
      }
      return r.fulfill({ json: { messages: [message(3, "user", "Thanks")] } });
    });
    await page.goto(`/c/${ID}?beside=page:2.1`);
    await expect(page.getByRole("radio", { name: "Page" })).toBeChecked();
    expect(asked).toContain("?after=1&limit=1");

    await page.goto(`/c/${ID}?beside=page:9.1`);
    const gone = page.getByRole("complementary", { name: "Artifact" });
    await expect(gone).toContainText("This isn't here any more.");
    await gone.getByRole("button", { name: "Close" }).first().click();
    await expect(page).toHaveURL(new RegExp(`/c/${ID}$`));
  });
});

test.describe("a page from a reply on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("is a pushed full screen: close at the top, the title, its code in the menu, no bottom row", async ({ page }) => {
    await open(page);
    await page.locator('[data-opens="page:2.1"]').getByRole("link").click();
    const screen = page.getByRole("complementary", { name: "Page" });
    await expect(screen.getByTestId("artifact-frame")).toBeVisible();
    // Nothing to step through in a chat that isn't a project's.
    await expect(page.getByRole("group", { name: "Files" })).toHaveCount(0);
    await page.getByRole("button", { name: "Page actions" }).click();
    await page.getByRole("dialog", { name: "Page actions" }).getByRole("button", { name: "See the code" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(screen.locator("pre").first()).toBeVisible();
    await expect(screen.getByTestId("artifact-frame")).toHaveCount(0);
    // The chat and its composer are away; the shell's tab bar steps aside.
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: /Sections|Main/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  });
});
