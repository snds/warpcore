import { Server } from "@hocuspocus/server";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page, type WebSocketRoute } from "@playwright/test";
import { WebSocket } from "ws";

/**
 * The real editor against a real Hocuspocus server. Access and ownership are the API's, tested in its
 * own suite over real sockets; the rest of the API is stood in for here.
 */
const SESSION = "11111111-1111-4111-8111-111111111111";
const DOC = "44444444-4444-4444-8444-444444444444";
const NOW = new Date(0).toISOString();
const session = { id: SESSION, title: "Planning", projectTag: null, partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW };
const doc = { id: DOC, sessionId: SESSION, title: "The plan", createdAt: NOW, updatedAt: NOW };

let server: Server;

test.beforeAll(async () => {
  server = new Server({ port: 0, quiet: true, debounce: 10, maxDebounce: 50 });
  await server.listen();
});

test.afterAll(async () => {
  await server.destroy();
});

/** Hands the browser's sync connection on to the test's server. */
function pipe(route: WebSocketRoute) {
  const upstream = new WebSocket(server.webSocketURL);
  const waiting: (string | Buffer)[] = [];
  upstream.on("open", () => {
    for (const message of waiting.splice(0)) upstream.send(message);
  });
  upstream.on("message", (data: Buffer) => route.send(data));
  upstream.on("close", () => void route.close().catch(() => {}));
  upstream.on("error", () => {});
  route.onMessage((message) => {
    if (upstream.readyState === WebSocket.OPEN) upstream.send(message);
    else waiting.push(message);
  });
  route.onClose(() => upstream.close());
}

async function open(page: Page, docs: object[] = [doc]) {
  const state = { docs: [...docs], deleted: [] as string[], renamed: [] as string[] };
  await page.addInitScript(() => localStorage.setItem("warpcore.panelOpen", "1"));
  await page.routeWebSocket("**/api/docs/sync", pipe);
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: [session] } }));
  await page.route(`**/api/sessions/${SESSION}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${SESSION}/messages*`, (r) => r.fulfill({ json: { messages: [] } }));
  await page.route(`**/api/sessions/${SESSION}/replies/active`, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(`**/api/sessions/${SESSION}/docs`, (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: { docs: state.docs } });
    const asked = r.request().postDataJSON() as { title: string; kind: string };
    const created = { ...doc, id: "55555555-5555-4555-8555-555555555555", title: asked.title, kind: asked.kind };
    state.docs.push(created);
    return r.fulfill({ status: 201, json: { doc: created } });
  });
  await page.route(/\/api\/docs\/[0-9a-f-]{36}$/, (r) => {
    if (r.request().method() === "DELETE") {
      const id = r.request().url().split("/").at(-1)!;
      state.deleted.push(id);
      state.docs = state.docs.filter((d) => (d as { id: string }).id !== id);
      return r.fulfill({ status: 204 });
    }
    const title = (r.request().postDataJSON() as { title: string }).title;
    state.renamed.push(title);
    return r.fulfill({ json: { doc: { ...doc, title } } });
  });
  await page.goto(`/c/${SESSION}`);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  return state;
}

const panel = (page: Page) => page.getByRole("complementary", { name: "Conversation panel" });
const canvases = (page: Page) => page.getByRole("region", { name: "Canvases" });
const body = (page: Page) => page.locator(".bn-editor");
const openPlan = async (page: Page) => {
  await canvases(page).getByRole("button", { name: /The plan/ }).click();
  await expect(body(page)).toBeVisible();
};

test.use({ viewport: { width: 1440, height: 900 } });

test("two devices editing one canvas see each other's words, and neither loses any", async ({ browser }) => {
  const contexts: BrowserContext[] = [await browser.newContext({ viewport: { width: 1440, height: 900 } }), await browser.newContext({ viewport: { width: 1440, height: 900 } })];
  const [laptop, phone] = await Promise.all(contexts.map((c) => c.newPage()));
  await open(laptop!);
  await open(phone!);
  await openPlan(laptop!);
  await openPlan(phone!);

  await body(laptop!).click();
  await laptop!.keyboard.type("Written on the laptop");
  await expect(body(phone!)).toContainText("Written on the laptop");

  await body(phone!).click();
  await phone!.keyboard.press("Control+End");
  await phone!.keyboard.press("Enter");
  await phone!.keyboard.type("Then on the phone");
  await expect(body(laptop!)).toContainText("Then on the phone");
  await expect(body(phone!)).toContainText("Written on the laptop");
  await Promise.all(contexts.map((c) => c.close()));
});

test("comes back to what was written after a reload", async ({ page }) => {
  await open(page);
  await openPlan(page);
  await body(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Still here later");
  await expect(body(page)).toContainText("Still here later");
  await page.waitForTimeout(200);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await openPlan(page);
  await expect(body(page)).toContainText("Still here later");
});

test("the slash menu and the formatting toolbar work", async ({ page }) => {
  await open(page);
  await openPlan(page);
  await body(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(page.getByText("Heading 1").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("Select me");
  await page.keyboard.press("Shift+Home");
  await expect(page.locator(".bn-formatting-toolbar")).toBeVisible();
  // Unicron's own, recognisable by the slot it marks its parts with.
  await expect(page.locator('.bn-formatting-toolbar [data-slot="select-trigger"]')).toBeVisible();
});

test("starts empty, makes a canvas, and opens it", async ({ page }) => {
  await open(page, []);
  await expect(canvases(page)).toContainText("Shared work");
  await canvases(page).getByRole("button", { name: "New canvas" }).click();
  await expect(body(page)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Title of this canvas" })).toHaveValue("Untitled canvas");
  await page.getByRole("button", { name: /^Back/ }).click();
  await expect(canvases(page).getByRole("button", { name: /Untitled canvas/ })).toBeVisible();
});

test("renames when you leave the field, and keeps the old name if it's left empty", async ({ page }) => {
  const state = await open(page);
  await openPlan(page);
  const title = page.getByRole("textbox", { name: "Title of this canvas" });
  await title.fill("A better plan");
  await title.blur();
  await expect.poll(() => state.renamed).toEqual(["A better plan"]);
  await title.fill("   ");
  await title.blur();
  await expect(title).toHaveValue("A better plan");
  expect(state.renamed).toEqual(["A better plan"]);
});

test("asks before deleting, then goes back to the list", async ({ page }) => {
  const state = await open(page);
  await openPlan(page);
  await page.getByRole("button", { name: "Delete canvas" }).click();
  await expect(page.getByRole("dialog")).toContainText("gone for good");
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(state.deleted).toEqual([]);
  await page.getByRole("button", { name: "Delete canvas" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => state.deleted).toEqual([DOC]);
  await expect(canvases(page)).toBeVisible();
  await expect(canvases(page).getByRole("button", { name: /The plan/ })).toHaveCount(0);
});

test("closes when the conversation changes, because it belongs to the old one", async ({ page }) => {
  await open(page);
  await openPlan(page);
  await page.getByRole("button", { name: "New conversation" }).first().click();
  await expect(body(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});

test("draws a diagram from text, says when it can't, and syncs it", async ({ browser }) => {
  const contexts = [await browser.newContext({ viewport: { width: 1440, height: 900 } }), await browser.newContext({ viewport: { width: 1440, height: 900 } })];
  const [one, two] = await Promise.all(contexts.map((c) => c.newPage()));
  const fresh = { ...doc, id: "77777777-7777-4777-8777-777777777777", title: "Diagrams" };
  await open(one!, [fresh]);
  await open(two!, [fresh]);
  for (const page of [one!, two!]) {
    await canvases(page).getByRole("button", { name: /Diagrams/ }).click();
    await expect(body(page)).toBeVisible();
  }
  await body(one!).click();
  await one!.keyboard.type("/diagram");
  await one!.getByText("A flowchart or sequence").click();
  const block = one!.getByTestId("mermaid-block");
  await expect(block.locator("svg.flowchart")).toContainText("Start");
  await expect(two!.getByTestId("mermaid-block").locator("svg.flowchart")).toContainText("Start");

  await block.getByRole("button", { name: "Edit diagram" }).click();
  const text = block.getByRole("textbox", { name: "Diagram text" });
  await text.fill("flowchart TD\n  A[Changed here] --> B[End]");
  await expect(text).toBeFocused();
  await expect(block.locator("svg.flowchart")).toContainText("Changed here");
  await expect(two!.getByTestId("mermaid-block").locator("svg.flowchart")).toContainText("Changed here");

  await text.fill("flowchart TD\n  this is -> not valid [[[");
  await expect(block.getByRole("status")).toContainText("can't be drawn");
  await expect(block.locator("svg.flowchart")).toContainText("Changed here");
  await Promise.all(contexts.map((c) => c.close()));
});

test("a note adds its text to the message box, unsent", async ({ page }) => {
  await open(page, []);
  const notes = page.getByRole("region", { name: "Notes" });
  await expect(notes).toContainText("only if you add it to a message");
  await notes.getByRole("button", { name: "New note" }).click();
  await expect(body(page)).toBeVisible();
  await page.getByRole("button", { name: "Add to message" }).click();
  await expect(page.getByRole("alert")).toHaveText("This note is empty.");

  await body(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Remember the fold");
  await page.getByRole("button", { name: "Add to message" }).click();
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue(/Remember the fold/);
  await expect(page.getByText("It isn't sent yet")).toBeVisible();
  // This page is the newest build, so nothing should offer another. Preload links once made it think otherwise.
  await expect(page.getByText("A new version")).toHaveCount(0);
});

/** Types some words into an empty canvas, selects them and writes a comment on them. */
async function commentOn(page: Page, words: string, comment: string) {
  await body(page).click();
  await page.keyboard.type(words);
  await page.keyboard.press("Shift+Home");
  await page.locator(".bn-formatting-toolbar").getByRole("button", { name: "Add comment" }).click();
  const box = page.getByRole("textbox", { name: "Write a comment" });
  await expect(box).toBeFocused();
  await box.fill(comment);
  await page.getByRole("region", { name: "Comments" }).getByRole("button", { name: "Comment", exact: true }).click();
  await expect(box).toHaveCount(0);
}

const openFresh = async (page: Page, fresh: { id: string; title: string }) => {
  await open(page, [fresh]);
  await canvases(page).getByRole("button", { name: fresh.title }).click();
  await expect(body(page)).toBeVisible();
};

test("a comment reaches the other device, takes replies, and can be resolved, reopened and deleted", async ({ browser }) => {
  const contexts = [await browser.newContext({ viewport: { width: 1440, height: 900 } }), await browser.newContext({ viewport: { width: 1440, height: 900 } })];
  const [one, two] = await Promise.all(contexts.map((c) => c.newPage()));
  const fresh = { ...doc, id: "88888888-8888-4888-8888-888888888888", title: "Commented" };
  await openFresh(one!, fresh);
  await openFresh(two!, fresh);
  await commentOn(one!, "Words to discuss", "Is this right?");
  await expect(one!.locator(".bn-thread-mark")).toHaveText("Words to discuss");

  // On the other device, it's on the text and in the list.
  const dock = two!.getByRole("region", { name: "Comments" });
  await expect(two!.locator(".bn-thread-mark")).toHaveText("Words to discuss");
  await dock.getByRole("button", { name: /^Comments\s*1 open$/ }).click();
  await dock.getByRole("button", { name: /Is this right\?/ }).click();
  await expect(dock.locator("blockquote")).toHaveText("Words to discuss");

  await dock.getByRole("textbox", { name: "Reply" }).fill("It is");
  await dock.getByRole("button", { name: "Reply" }).click();
  await expect(dock).toContainText("It is");

  // Tapping the commented text brings up its thread, with the reply in it.
  const oneDock = one!.getByRole("region", { name: "Comments" });
  await one!.locator(".bn-thread-mark").click();
  await expect(oneDock).toContainText("It is");
  await oneDock.getByRole("button", { name: "Resolve" }).click();
  await expect(two!.locator('.bn-thread-mark[data-orphan="false"]')).toHaveCount(0);
  await expect(dock.getByRole("button", { name: "Comments", exact: true })).toBeVisible();

  // BlockNote lets go of a resolved thread, on both devices. The list has it, with the way back.
  await expect(oneDock.getByRole("heading", { name: "Resolved" })).toBeVisible();
  await dock.getByRole("button", { name: /Is this right\?/ }).click();
  await expect(dock.getByRole("textbox", { name: "Reply" })).toHaveCount(0);
  await dock.getByRole("button", { name: "Reopen" }).click();
  await expect(dock.getByRole("button", { name: /^Comments\s*1 open$/ })).toBeVisible();

  // Deleting says what goes, and the last comment takes its thread.
  await dock.getByRole("button", { name: /^Delete comment/ }).first().click();
  await two!.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(dock).not.toContainText("Is this right?");
  await expect(dock).toContainText("It is");
  await dock.getByRole("button", { name: /^Delete comment/ }).click();
  await expect(two!.getByRole("dialog")).toContainText("the thread goes too");
  await two!.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(oneDock.getByRole("button", { name: "Comments", exact: true })).toBeVisible();
  await Promise.all(contexts.map((c) => c.close()));
});

test("comments stay with the canvas after a reload", async ({ page }) => {
  const fresh = { ...doc, id: "99999999-9999-4999-8999-999999999999", title: "Kept" };
  await openFresh(page, fresh);
  await commentOn(page, "Remember this", "Still here");
  // This test's server keeps a document only while someone has it open. The API's own suite covers saving.
  const keeper = await page.context().newPage();
  await openFresh(keeper, fresh);
  await expect(body(keeper)).toContainText("Remember this");
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await canvases(page).getByRole("button", { name: "Kept" }).click();
  await expect(body(page)).toContainText("Remember this");
  await expect(page.locator(".bn-thread-mark")).toHaveText("Remember this");
  await page.getByRole("button", { name: /^Comments\s*1 open$/ }).click();
  await expect(page.getByRole("region", { name: "Comments" })).toContainText("Still here");
});

test("a note has no comments", async ({ page }) => {
  await open(page, []);
  await page.getByRole("region", { name: "Notes" }).getByRole("button", { name: "New note" }).click();
  await expect(body(page)).toBeVisible();
  await body(page).click();
  await page.keyboard.type("Just for me");
  await page.keyboard.press("Shift+Home");
  await expect(page.locator(".bn-formatting-toolbar")).toBeVisible();
  await expect(page.locator(".bn-formatting-toolbar").getByRole("button", { name: "Add comment" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Comments" })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("opens in the full-screen panel, and can be typed in", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Show conversation panel" }).click();
    await openPlan(page);
    await body(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Typed on a phone");
    await expect(body(page)).toContainText("Typed on a phone");
    const box = (await body(page).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);

    // The toolbar scrolls rather than crushing its controls.
    await page.keyboard.press("Shift+Home");
    const type = page.locator('.bn-formatting-toolbar [data-slot="select-trigger"]');
    await expect(type).toBeVisible();
    expect((await type.boundingBox())!.width).toBeGreaterThan(60);
  });

  test("comments fit under the canvas", async ({ page }) => {
    const fresh = { ...doc, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", title: "On a phone" };
    await open(page, [fresh]);
    await page.getByRole("button", { name: "Show conversation panel" }).click();
    await canvases(page).getByRole("button", { name: fresh.title }).click();
    await expect(body(page)).toBeVisible();
    await commentOn(page, "Small screen words", "Fits here");
    await page.locator(".bn-thread-mark").click();
    const dock = page.getByRole("region", { name: "Comments" });
    await expect(dock.getByRole("textbox", { name: "Reply" })).toBeVisible();
    const box = (await dock.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(box.height).toBeLessThanOrEqual(844 / 2 + 1);
    await page.screenshot({ path: "test-results/shots/comments-phone.png" });
  });
});

for (const theme of ["light", "dark"] as const) {
  test(`axe finds nothing serious in a canvas, ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
    const fresh = { ...doc, id: theme === "light" ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Checked" };
    await openFresh(page, fresh);
    await commentOn(page, "Commented words", "A comment to check");
    await page.locator(".bn-thread-mark").click();
    await expect(page.getByRole("region", { name: "Comments" }).getByRole("textbox", { name: "Reply" })).toBeVisible();
    await page.screenshot({ path: `test-results/shots/comments-${theme}.png` });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    });
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  });
}
