import { Server } from "@hocuspocus/server";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page, type WebSocketRoute } from "@playwright/test";
import { settled } from "./support/axe";
import { WebSocket } from "ws";

/**
 * The real editor against a real Hocuspocus server, on a doc's own address, `/docs/<id>` (old links add `?chat=<chat>`).
 * Access and ownership are the API's, tested in its own suite over real sockets; the rest of the API
 * is stood in for here. What a chat's panel does with a canvas is in conversation-panel.e2e.ts.
 */
const SESSION = "11111111-1111-4111-8111-111111111111";
const DOC = "44444444-4444-4444-8444-444444444444";
const NOW = new Date(0).toISOString();
const session = { id: SESSION, title: "Planning", projectTag: null, partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW };
const doc = { id: DOC, sessionId: SESSION, title: "The plan", createdAt: NOW, updatedAt: NOW };
const NOTE = { ...doc, id: "66666666-6666-4666-8666-666666666666", title: "A reminder", kind: "note" };
type AnyDoc = { id: string; title: string; kind?: string };
const address = (of: { id: string }) => `/docs/${of.id}?chat=${SESSION}`;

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

/** Opens a doc at its own address. `docs` is what its chat holds; the first is the one opened unless `at` says. */
async function open(page: Page, docs: AnyDoc[] = [doc], at: AnyDoc | null = docs[0] ?? null) {
  const state = { docs: [...docs], deleted: [] as string[], renamed: [] as string[] };
  // The sidebar folded to its rail, so at 1440 the reader has the 880 px that puts the comments beside the text.
  // With the full sidebar they dock under it; Phase 4's Docs page decides the room for good.
  await page.addInitScript(() => localStorage.setItem("warpcore.sidebarCollapsed", "1"));
  await page.routeWebSocket("**/api/docs/sync", pipe);
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  // G6: the Library's pages and changes; none here.
  await page.route(/\/api\/pages(\?.*)?$/, (r) => r.fulfill({ json: { items: [], more: false } }));
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => r.fulfill({ json: { tasks: [], available: true } }));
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
  // The two lists Docs reads, a kind each.
  await page.route(/\/api\/docs(\?.*)?$/, (r) => {
    const kind = new URL(r.request().url()).searchParams.get("kind");
    return r.fulfill({ json: { items: state.docs.filter((d) => !kind || (d.kind ?? "canvas") === kind).map((d) => ({ ...doc, ...d, sessionTitle: session.title, snippet: null })) } });
  });
  await page.route(/\/api\/docs\/[0-9a-f-]{36}$/, (r) => {
    if (r.request().method() === "GET") {
      // The one-doc read (Warpcore 13): the Library's row for it, or the server's 404.
      const found = state.docs.find((d) => r.request().url().endsWith(d.id));
      return found ? r.fulfill({ json: { doc: { ...doc, ...found, sessionTitle: session.title, snippet: null } } }) : r.fulfill({ status: 404, json: { error: { code: "not_found", message: "That isn't here any more." } } });
    }
    if (r.request().method() === "DELETE") {
      const id = r.request().url().split("/").at(-1)!;
      state.deleted.push(id);
      state.docs = state.docs.filter((d) => d.id !== id);
      return r.fulfill({ status: 204 });
    }
    const title = (r.request().postDataJSON() as { title: string }).title;
    state.renamed.push(title);
    return r.fulfill({ json: { doc: { ...doc, title } } });
  });
  await page.goto(at ? address(at) : "/docs");
  if (at) await expect(body(page)).toBeVisible();
  return state;
}

const body = (page: Page) => page.locator(".bn-editor");
/** The reader's overflow menu: Rename, Add to message (a note), Open chat, Delete. */
async function pick(page: Page, item: string, kind = "Canvas") {
  await page.getByRole("button", { name: `${kind} actions` }).click();
  await page.getByRole("menuitem", { name: item }).click();
}
const docsTab = (page: Page) => page.getByRole("navigation", { name: "Places", exact: true }).getByRole("link", { name: "Library" });

test.use({ viewport: { width: 1440, height: 900 } });

test("two devices editing one canvas see each other's words, and neither loses any", async ({ browser }) => {
  const contexts: BrowserContext[] = [await browser.newContext({ viewport: { width: 1440, height: 900 } }), await browser.newContext({ viewport: { width: 1440, height: 900 } })];
  const [laptop, phone] = await Promise.all(contexts.map((c) => c.newPage()));
  await open(laptop!);
  await open(phone!);

  await body(laptop!).click();
  await laptop!.keyboard.type("Written on the laptop");
  await expect(body(phone!)).toContainText("Written on the laptop");

  await body(phone!).click();
  await phone!.keyboard.press("Control+End");
  await phone!.keyboard.press("Enter");
  await phone!.keyboard.type("Then on the phone");
  await expect(body(laptop!)).toContainText("Then on the phone");
  await expect(body(phone!)).toContainText("Written on the laptop");

  // The other device's cursor is in the body ink with its name in an outlined label, never the identity colour.
  const caret = laptop!.locator(".bn-collaboration-cursor__caret").first();
  await expect(caret).toBeAttached();
  const [ink, primary, drawn, label] = await caret.evaluate((el) => {
    const probe = (role: string) => {
      const p = document.createElement("i");
      p.style.color = `var(${role})`;
      document.body.append(p);
      const color = getComputedStyle(p).color;
      p.remove();
      return color;
    };
    const name = el.parentElement!.querySelector(".bn-collaboration-cursor__label")!;
    return [probe("--text-body"), probe("--primary-fill"), getComputedStyle(el).backgroundColor, getComputedStyle(name).boxShadow];
  });
  expect(drawn).toBe(ink);
  expect(drawn).not.toBe(primary);
  expect(label).toContain("inset");
  await Promise.all(contexts.map((c) => c.close()));
});

test("comes back to what was written after a reload", async ({ page }) => {
  await open(page);
  await body(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Still here later");
  await expect(body(page)).toContainText("Still here later");
  await page.waitForTimeout(200);
  // The doc has its own address, so a reload comes back to it, in Docs.
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/docs/${DOC}\\?chat=${SESSION}$`));
  await expect(docsTab(page)).toHaveAttribute("aria-current", "page");
  await expect(body(page)).toContainText("Still here later");
});

test("the slash menu lists the block kinds and Diagram, on Unicron's command list", async ({ page }) => {
  await open(page);
  await body(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  const menu = page.locator('[data-slot="command"]');
  await expect(menu.getByRole("option", { name: /^Heading 1/ })).toBeVisible();
  // BlockNote drives it from the text's keys: the first kind is picked, and the arrows move the pick.
  await expect(menu.getByRole("option", { selected: true })).toContainText("Heading 1");
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("option", { selected: true })).toContainText("Heading 2");
  await expect(body(page)).toBeFocused();
  await page.keyboard.type("diag");
  await expect(menu.getByRole("option")).toHaveCount(1);
  await expect(menu.getByRole("option", { name: /Diagram/ })).toContainText("A flowchart or sequence, written as text");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

test("[[ offers the notes of the doc's project and writes the link as text", async ({ page }) => {
  await open(page);
  let asked = "";
  await page.route("**/api/brain/suggest?*", (r) => {
    asked = new URL(r.request().url()).search;
    return r.fulfill({ json: { suggestions: [{ itemId: "n1", projectId: null, path: "notes/deploy.md", name: "deploy", alias: "Shipping", link: "deploy|Shipping" }] } });
  });
  await body(page).click();
  await page.keyboard.type("See [[sh");
  await expect(page.getByText("Shipping", { exact: true })).toBeVisible();
  await expect.poll(() => asked).toBe("?project=me&prefix=sh");
  await page.keyboard.press("Enter");
  await page.keyboard.type("first");
  await expect(body(page)).toContainText("See [[deploy|Shipping]] first");
});

test("the formatting toolbar shows on a selection, on Unicron's Toolbar, and formats", async ({ page }) => {
  await open(page);
  await body(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Select me");
  await expect(page.getByRole("toolbar", { name: "Formatting" })).toHaveCount(0);
  await page.keyboard.press("Shift+Home");
  const bar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute("data-slot", "toolbar");
  // The block kind is still Unicron's select.
  await expect(page.locator('.bn-formatting-toolbar [data-slot="select-trigger"]')).toBeVisible();
  const bold = bar.getByRole("button", { name: "Bold" });
  await expect(bold).toHaveAttribute("aria-pressed", "false");
  await bold.click();
  await expect(body(page).locator("strong")).toHaveText("Select me");
  await expect(bold).toHaveAttribute("aria-pressed", "true");
  // What has no glyph in Unicron's set sits in a menu, and still works.
  await bar.getByRole("button", { name: "More formatting" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Underline" }).click();
  await expect(body(page).locator("u")).toHaveText("Select me");
  await expect(bar.getByRole("button", { name: "Add comment" })).toBeVisible();
});

test("Rename is a layer: the name filled in and selected, Save off with its reason while empty, and a changed name asked about on Escape", async ({ page }) => {
  const state = await open(page);
  await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
  await pick(page, "Rename");
  const layer = page.getByRole("dialog", { name: "Rename canvas" });
  const name = layer.getByRole("textbox", { name: "Name" });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("The plan");
  expect(await name.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 8]);
  await expect(name).toHaveAttribute("maxlength", "200");
  // Empty: Save says so on the field, and the cursor goes there.
  await name.fill("");
  const save = layer.getByRole("button", { name: "Save" });
  await save.click();
  await expect(name).toHaveAccessibleDescription("Enter a name.");
  await expect(name).toBeFocused();
  await name.fill("A better plan");
  await save.click();
  await expect.poll(() => state.renamed).toEqual(["A better plan"]);
  await expect(layer).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "A better plan" })).toBeVisible();

  // Escape with a changed name asks first; Keep editing goes back to it, Discard drops it.
  await pick(page, "Rename");
  await layer.getByRole("textbox", { name: "Name" }).fill("Not this");
  await page.keyboard.press("Escape");
  const discard = page.getByRole("dialog", { name: "Discard changes?" });
  await expect(discard.getByRole("button", { name: "Keep editing" })).toBeFocused();
  await discard.getByRole("button", { name: "Keep editing" }).click();
  await expect(layer.getByRole("textbox", { name: "Name" })).toHaveValue("Not this");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Discard changes?" }).getByRole("button", { name: "Discard" }).click();
  await expect(layer).toHaveCount(0);
  // Cancel drops it without asking.
  await pick(page, "Rename");
  await expect(layer.getByRole("textbox", { name: "Name" })).toHaveValue("A better plan");
  await layer.getByRole("textbox", { name: "Name" }).fill("Nor this");
  await layer.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "A better plan" })).toBeVisible();
  expect(state.renamed).toEqual(["A better plan"]);
});

test("a note's Rename layer is Rename note", async ({ page }) => {
  await open(page, [NOTE]);
  await pick(page, "Rename", "Note");
  await expect(page.getByRole("dialog", { name: "Rename note" })).toBeVisible();
});

test("asks before deleting, then goes back to the list", async ({ page }) => {
  const state = await open(page);
  await pick(page, "Delete");
  await expect(page.getByRole("dialog")).toContainText("Delete this canvas?");
  await expect(page.getByRole("dialog")).toContainText("The plan will be gone for good, on every device.");
  // Focus starts on Cancel.
  await expect(page.getByRole("dialog").getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(state.deleted).toEqual([]);
  await pick(page, "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => state.deleted).toEqual([DOC]);
  // Back in Docs, at the list, without it.
  await expect(page).toHaveURL(/\/docs$/);
  const list = page.getByRole("region", { name: "Library" });
  await expect(list).toBeVisible();
  await expect(list.getByRole("link", { name: "The plan" })).toHaveCount(0);
});

test("draws a diagram from text, says when it can't, and syncs it", async ({ browser }) => {
  const contexts = [await browser.newContext({ viewport: { width: 1440, height: 900 } }), await browser.newContext({ viewport: { width: 1440, height: 900 } })];
  const [one, two] = await Promise.all(contexts.map((c) => c.newPage()));
  const fresh = { ...doc, id: "77777777-7777-4777-8777-777777777777", title: "Diagrams" };
  await open(one!, [fresh]);
  await open(two!, [fresh]);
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
  // The drawing is one image, named, for a screen reader.
  await expect(block.getByRole("img", { name: "Diagram" })).toContainText("Changed here");

  // Escape leaves the field, back to the button that opened it, and the text stays.
  await text.press("Escape");
  await expect(text).toHaveCount(0);
  await expect(block.getByRole("button", { name: "Edit diagram" })).toBeFocused();
  await block.getByRole("button", { name: "Edit diagram" }).click();
  await expect(text).toHaveValue(/not valid/);
  await block.getByRole("button", { name: "Done" }).click();
  await expect(text).toHaveCount(0);
  await Promise.all(contexts.map((c) => c.close()));
});

test("a note adds its text to the message box, unsent: its chat opens with the text there, and a toast says so", async ({ page }) => {
  await open(page, [NOTE]);
  await expect(page.getByRole("heading", { name: "A reminder" })).toBeVisible();
  // A note has no comments button; a canvas does.
  await expect(page.getByRole("button", { name: /^Comments/ })).toHaveCount(0);
  await pick(page, "Add to message", "Note");
  await expect(page.getByRole("alert")).toHaveText("This note is empty.");
  await expect(page).toHaveURL(/\/docs\//);

  await body(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Remember the fold");
  await pick(page, "Add to message", "Note");
  await expect(page).toHaveURL(new RegExp(`/c/${SESSION}$`));
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue(/Remember the fold/);
  await expect(page.getByText("Added to your message, not sent")).toBeVisible();
  // This page is the newest build, so nothing should offer another. Preload links once made it think otherwise.
  await expect(page.getByText("A new version")).toHaveCount(0);
});

/** The doc reads a page makes while it opens: the one-doc read, a chat's docs, the two lists. */
function docReads(page: Page) {
  const asked: string[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (r.method() === "GET" && /\/api\/(sessions\/[0-9a-f-]{36}\/docs|docs(\/[0-9a-f-]{36})?)$/.test(url.pathname)) asked.push(`${url.pathname.replace(/^\/api/, "")}${url.search}`);
  });
  return asked;
}

test("a doc that's gone says so from its one read, without looking through the lists (Warpcore 13)", async ({ page }) => {
  await open(page, [doc], null);
  const asked = docReads(page);
  await page.goto(`/docs/dddddddd-dddd-4ddd-8ddd-dddddddddddd?chat=${SESSION}`);
  await expect(page.getByText("This doc isn't here any more")).toBeVisible();
  // The Docs list beside it reads its own lists; the reader never goes looking through them, nor through the chat's.
  expect(asked.filter((path) => !path.startsWith("/docs?"))).toEqual(["/docs/dddddddd-dddd-4ddd-8ddd-dddddddddddd"]);
  await page.getByRole("button", { name: "All docs" }).click();
  await expect(page).toHaveURL(/\/docs$/);
});

test("a doc's address is /docs/<id>: it opens with one read, and an old link's ?chat= still works (Warpcore 13)", async ({ page }) => {
  await open(page, [doc], null);
  const asked = docReads(page);
  await page.goto(`/docs/${DOC}`);
  await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
  await expect(body(page)).toBeVisible();
  expect(asked.filter((path) => !path.startsWith("/docs?"))).toEqual([`/docs/${DOC}`]);
  await page.goto(`/docs/${DOC}?chat=${SESSION}`);
  await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
  await expect(body(page)).toBeVisible();
});

test("with no one-doc read (an older server), a bare link still finds the doc in the lists Docs reads", async ({ page }) => {
  await open(page, [doc], null);
  await page.route(/\/api\/docs\/[0-9a-f-]{36}$/, (r) => (r.request().method() === "GET" ? r.fulfill({ status: 502, body: "" }) : r.fallback()));
  await page.goto(`/docs/${DOC}`);
  await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
  await expect(body(page)).toBeVisible();
});

test("in a doc, Cmd or Ctrl + K opens the command menu, and makes a link only of selected text (Warpcore 5)", async ({ page }) => {
  await open(page);
  await body(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Link me");
  // Nothing selected: the command menu, as everywhere.
  await page.keyboard.press("ControlOrMeta+k");
  const menu = page.getByRole("dialog", { name: "Search" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  // Words selected: the editor's link, and no menu.
  await body(page).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("ControlOrMeta+k");
  await page.waitForTimeout(300);
  await expect(menu).toHaveCount(0);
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

const openFresh = (page: Page, fresh: { id: string; title: string }) => open(page, [fresh]);

/** The comments region, beside the text or docked under it. */
const commentsOf = (page: Page) => page.getByRole("region", { name: "Comments" });

test("a comment sits beside the text at 1440 × 900, reaches the other device, takes replies, and can be resolved, reopened and deleted", async ({ browser }) => {
  const contexts = [await browser.newContext({ viewport: { width: 1440, height: 900 } }), await browser.newContext({ viewport: { width: 1440, height: 900 } })];
  const [one, two] = await Promise.all(contexts.map((c) => c.newPage()));
  const fresh = { ...doc, id: "88888888-8888-4888-8888-888888888888", title: "Commented" };
  await openFresh(one!, fresh);
  await openFresh(two!, fresh);

  // The column: beside the text, headed Comments, saying how to start before there are any.
  const column = two!.getByRole("region", { name: "Comments" });
  await expect(column).toHaveAttribute("data-part", "comments-column");
  await expect(column.getByRole("heading", { name: /^Comments/ })).toBeVisible();
  await expect(column).toContainText("Select some text, then Add comment.");
  const text = (await body(two!).boundingBox())!;
  const side = (await column.boundingBox())!;
  expect(side.x).toBeGreaterThanOrEqual(text.x + text.width);
  expect(Math.round(side.width)).toBe(272);

  await commentOn(one!, "Words to discuss", "Is this right?");
  await expect(one!.locator(".bn-thread-mark")).toHaveText("Words to discuss");

  // On the other device, it's on the text and in the list, with its quote.
  await expect(two!.locator(".bn-thread-mark")).toHaveText("Words to discuss");
  const row = column.getByRole("button", { name: /Is this right\?/ });
  await expect(column.getByRole("listitem").filter({ hasText: "Is this right?" })).toContainText("Words to discuss");
  await row.click();
  await expect(column.locator("blockquote")).toHaveText("Words to discuss");
  // Each comment as its author ("You" for the reader), day and clock.
  await expect(column.getByText(/^You · .+ · \d{1,2}:\d\d(\s[AP]M)?$/)).toHaveCount(1);

  // A reply, sent with Ctrl+Enter.
  await column.getByRole("textbox", { name: "Reply" }).fill("It is");
  await column.getByRole("textbox", { name: "Reply" }).press("Control+Enter");
  await expect(column).toContainText("It is");
  await expect(column.getByText(/^You · /)).toHaveCount(2);

  // All comments goes back to the list.
  await column.getByRole("button", { name: "All comments" }).click();
  await expect(column.getByRole("button", { name: /Is this right\?/ })).toBeVisible();

  // Tapping the commented text brings up its thread, with the reply in it.
  const oneColumn = commentsOf(one!);
  await one!.locator(".bn-thread-mark").click();
  await expect(oneColumn).toContainText("It is");
  await oneColumn.getByRole("button", { name: "Resolve" }).click();
  await expect(two!.locator('.bn-thread-mark[data-orphan="false"]')).toHaveCount(0);

  // BlockNote lets go of a resolved thread, on both devices. The list has it under Resolved, with the way back.
  await expect(oneColumn.getByRole("heading", { name: /^Resolved/ })).toBeVisible();
  await column.getByRole("button", { name: /Is this right\?/ }).click();
  await expect(column.getByRole("textbox", { name: "Reply" })).toHaveCount(0);
  await column.getByRole("button", { name: "Reopen" }).click();
  await expect(two!.getByRole("button", { name: "Comments, 1 open" })).toBeVisible();

  // Deleting asks, with focus on Cancel, and says what goes; the last comment takes its thread.
  await column.getByRole("button", { name: /^Delete comment/ }).first().click();
  const asked = two!.getByRole("dialog", { name: "Delete this comment?" });
  await expect(asked).toContainText("It will be gone for good, on every device.");
  await expect(asked.getByRole("button", { name: "Cancel" })).toBeFocused();
  await asked.getByRole("button", { name: "Delete" }).click();
  await expect(column).not.toContainText("Is this right?");
  await expect(column).toContainText("It is");
  await column.getByRole("button", { name: /^Delete comment/ }).click();
  await expect(two!.getByRole("dialog")).toContainText("the thread goes too");
  await two!.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(oneColumn).toContainText("Select some text, then Add comment.");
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
  await expect(body(page)).toContainText("Remember this");
  await expect(page.locator(".bn-thread-mark")).toHaveText("Remember this");
  await expect(commentsOf(page)).toContainText("Still here");
});

test("the head's comments button carries the open count, and shows or hides the column, as this device remembers", async ({ page }) => {
  const fresh = { ...doc, id: "abababab-abab-4bab-8bab-abababababab", title: "Head button" };
  await openFresh(page, fresh);
  const button = page.getByRole("button", { name: /^Comments/ }).first();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await commentOn(page, "Point at this", "A question");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Comments, 1 open" })).toBeVisible();
  await page.getByRole("button", { name: "Comments, 1 open" }).click();
  await expect(commentsOf(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Comments, 1 open" })).toHaveAttribute("aria-expanded", "false");
  // Hidden stays hidden on this device, and comes back on a press. (This test's server keeps a document only while someone has it open.)
  const keeper = await page.context().newPage();
  await openFresh(keeper, fresh);
  await expect(body(keeper)).toContainText("Point at this");
  await page.reload();
  await expect(body(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Comments, 1 open" })).toHaveAttribute("aria-expanded", "false");
  await expect(commentsOf(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Comments, 1 open" }).click();
  await expect(commentsOf(page)).toContainText("A question");
  // Add comment brings a hidden column out to write in.
  await page.getByRole("button", { name: "Comments, 1 open" }).click();
  await body(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("More words");
  await page.keyboard.press("Shift+Home");
  await page.locator(".bn-formatting-toolbar").getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByRole("textbox", { name: "Write a comment" })).toBeFocused();
});

test.describe("at medium width", () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test("comments dock under the text, behind a bar that opens and closes them", async ({ page }) => {
    const fresh = { ...doc, id: "dededede-dede-4ede-8ede-dededededede", title: "Medium" };
    await openFresh(page, fresh);
    const dock = commentsOf(page);
    await expect(dock).toHaveAttribute("data-part", "comments-dock");
    const bar = dock.getByRole("button", { name: /^Comments/ });
    await expect(bar).toHaveAttribute("aria-expanded", "false");
    expect(Math.round((await bar.boundingBox())!.height)).toBe(44);
    await commentOn(page, "Narrower words", "Docked here");
    await page.keyboard.press("Escape");
    await expect(dock.getByRole("button", { name: /^Comments\s*1 open$/ })).toBeVisible();
    await dock.getByRole("button", { name: /^Comments\s*1 open$/ }).click();
    await expect(dock.getByRole("button", { name: /Docked here/ })).toBeVisible();
    const text = (await body(page).boundingBox())!;
    expect((await dock.boundingBox())!.y).toBeGreaterThanOrEqual(text.y + text.height - 1);
    await dock.getByRole("button", { name: /Docked here/ }).click();
    await dock.getByRole("textbox", { name: "Reply" }).fill("And a reply");
    await dock.getByRole("button", { name: "Reply" }).click();
    await expect(dock).toContainText("And a reply");
    await dock.getByRole("button", { name: "Resolve" }).click();
    await expect(dock.getByRole("heading", { name: /^Resolved/ })).toBeVisible();
    await dock.getByRole("button", { name: /^Comments/ }).click();
    await expect(dock.getByRole("button", { name: /^Comments/ })).toHaveAttribute("aria-expanded", "false");
  });
});

test("a note has no comments", async ({ page }) => {
  await open(page, [NOTE]);
  await body(page).click();
  await page.keyboard.type("Just for me");
  await page.keyboard.press("Shift+Home");
  await expect(page.locator(".bn-formatting-toolbar")).toBeVisible();
  await expect(page.locator(".bn-formatting-toolbar").getByRole("button", { name: "Add comment" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Comments" })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("opens as a screen of its own, for reading, and can be typed in after Edit", async ({ page }) => {
    await open(page);
    await expect(body(page)).toHaveAttribute("contenteditable", "false");
    await page.getByRole("button", { name: "Edit" }).click();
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

  test("comments dock under the canvas, fit, and a grabber drags them shut", async ({ page }) => {
    const fresh = { ...doc, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", title: "On a phone" };
    await open(page, [fresh]);
    await page.getByRole("button", { name: "Edit" }).click();
    await commentOn(page, "Small screen words", "Fits here");
    await page.locator(".bn-thread-mark").click();
    const dock = commentsOf(page);
    await expect(dock).toHaveAttribute("data-part", "comments-dock");
    await expect(dock.getByRole("textbox", { name: "Reply" })).toBeVisible();
    const box = (await dock.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.height).toBeLessThanOrEqual(844 / 2 + 1);
    await page.screenshot({ path: "test-results/shots/comments-phone.png" });

    // Dragged down by its grabber, it shuts.
    const bar = dock.getByRole("button", { name: /^Comments/ });
    await expect(bar).toHaveAttribute("aria-expanded", "true");
    const grip = (await dock.locator('[data-part="comments-bar"]').boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 4);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 80, { steps: 6 });
    await page.mouse.up();
    await expect(bar).toHaveAttribute("aria-expanded", "false");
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
      await Promise.all(document.getAnimations().filter((a) => a.timeline instanceof DocumentTimeline).map((a) => a.finished.catch(() => {})));
    });
    await settled(page);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  });
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`a phone's reader, ${theme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test("passes axe, reading and editing, and with its menu open", async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
      await open(page);
      const check = async () => {
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(document.getAnimations().filter((a) => a.timeline instanceof DocumentTimeline).map((a) => a.finished.catch(() => {})));
        });
        await settled(page);
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
      };
      await check();
      await page.getByRole("button", { name: "Edit" }).click();
      await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
      await check();
      await page.getByRole("button", { name: "Canvas actions" }).click();
      await expect(page.getByRole("menuitem", { name: "Open chat" }).or(page.getByRole("button", { name: "Open chat" }))).toBeVisible();
      await check();
    });
  });
}
