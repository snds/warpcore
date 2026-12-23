import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { pullToRefresh } from "./support/pull";
import { settled } from "./support/axe";
import { syncServer } from "./shots/support/sync";
import { FIRST, ITEMS, MADE, PLAN, REMINDER, SECOND, SESSIONS, changed, discarded, doc, docs, made, message, open, places, rows, section, toChat, toDocs } from "./support/docs-api";

/** Docs: the list, a doc open at its own address, and making one. Runs in CI, never on Windows. */

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("is a section of its own: the one marked in the sidebar, with no conversation list or composer", async ({ page }) => {
    await open(page);
    await expect(rows(page)).toHaveCount(2);
    await expect(section(page, "Library")).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("navigation", { name: "Chats" })).toHaveCount(0);
    await expect(message(page)).toHaveCount(0);
    // A row says its chat and when it was edited. Its kind is the section it's under, with its count.
    await expect(rows(page).first()).toContainText("Where the plan lives · edited");
    await expect(docs(page).getByRole("region", { name: "Canvases" }).getByRole("link", { name: "The plan" })).toBeVisible();
    await expect(docs(page).getByRole("region", { name: "Canvases" }).getByRole("heading")).toHaveText(/^Canvases$/);
    await expect(docs(page).getByRole("region", { name: "Notes" }).getByRole("link", { name: "A reminder" })).toBeVisible();
  });

  test("arriving opens no doc: the reader beside the list says nothing is open until one is picked", async ({ page }) => {
    await open(page);
    await expect(rows(page)).toHaveCount(2);
    await expect(page).toHaveURL(/\/docs$/);
    const reader = page.getByRole("region", { name: "Doc", exact: true });
    await expect(reader).toContainText("Nothing open");
    await expect(reader).toContainText("Pick a doc to see it here.");
    await expect(page.locator(".bn-editor")).toHaveCount(0);
    await expect(docs(page).locator("[data-selected]")).toHaveCount(0);
    // The head carries no count: the list shows them.
    await expect(docs(page)).not.toContainText("Library · 2");
  });

  test("goes there from the sidebar and back, and the address follows", async ({ page }) => {
    await open(page, `/c/${FIRST}`);
    await expect(message(page)).toBeVisible();
    await section(page, "Library").click();
    await expect(page).toHaveURL(/\/docs$/);
    await expect(rows(page)).toHaveCount(2);

    await page.goBack();
    await expect(message(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));

    await section(page, "Library").click();
    await places(page).getByRole("link", { name: "Newest chat" }).click();
    await expect(message(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
  });

  test("comes back to Docs after a reload", async ({ page }) => {
    await open(page);
    await expect(rows(page)).toHaveCount(2);
    await page.reload();
    await expect(rows(page)).toHaveCount(2);
    await expect(page).toHaveURL(/\/docs$/);
  });

  test("the address it used to have, /library, still opens it", async ({ page }) => {
    await open(page, "/library");
    await expect(rows(page)).toHaveCount(2);
    await expect(page).toHaveURL(/\/docs$/);
  });

  test("opens a doc in Docs, at its own address, and Back is the list again", async ({ page }) => {
    await open(page);
    await rows(page).first().getByRole("link", { name: "The plan" }).click();
    await expect(page).toHaveURL(new RegExp(`/docs/${PLAN}$`));
    await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
    // The list stays beside it, with its row picked. Its kind and its chat stand under its name, each changed there.
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first().locator("[data-selected]").or(rows(page).first().and(page.locator("[data-selected]")))).toHaveCount(1);
    const shown = page.getByRole("region", { name: "Doc", exact: true });
    await expect(shown).toContainText(/edited/i);
    await expect(shown.getByRole("button", { name: "Kind: Canvas" })).toBeVisible();
    await expect(shown.getByRole("button", { name: "Chat: Where the plan lives" })).toBeVisible();
    // It stays in Docs: no chat opens, and no panel.
    await expect(section(page, "Library")).toHaveAttribute("aria-current", "page");
    await expect(message(page)).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Conversation panel" })).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/docs$/);
    await expect(rows(page)).toHaveCount(2);

    // Picking another row opens that one in its place.
    await rows(page).last().getByRole("link", { name: "A reminder" }).click();
    await expect(page.getByRole("heading", { name: "A reminder" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "The plan" })).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
  });

  test("a doc's own address opens it, with or without its chat named", async ({ page }) => {
    await open(page, `/docs/${PLAN}?chat=${SECOND}`);
    await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/docs/${PLAN}\\?chat=${SECOND}$`));
    await page.goto(`/docs/${REMINDER}`);
    await expect(page.getByRole("heading", { name: "A reminder" })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/docs/${REMINDER}$`));
    // Its chat is found in the lists Docs reads.
    await expect(page.getByRole("button", { name: "Kind: Note" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Chat: Newest chat" })).toBeVisible();
  });

  test("New doc opens an empty doc at once, and its name, kind and chat are set there", async ({ page }) => {
    await open(page);
    await syncServer(page);
    await page.reload();
    await expect(rows(page)).toHaveCount(2);
    await places(page).getByRole("button", { name: "New doc", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/docs/${MADE}$`));
    expect(made).toEqual([{ chat: null, body: { title: "Untitled canvas", kind: "canvas" } }]);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Ready to type in.
    await expect(page.locator(".bn-editor")).toBeFocused();

    // The kind says what it means; one nobody named takes the new kind's title.
    await page.getByRole("button", { name: "Kind: Canvas" }).click();
    const kinds = page.getByRole("dialog", { name: "Kind" });
    await expect(kinds).toContainText("A model sees it only if you add it to a message.");
    await kinds.getByRole("button", { name: /^Note/ }).click();
    await expect(page.getByRole("button", { name: "Kind: Note" })).toBeVisible();

    // "No chat" first, then every chat; typing narrows them.
    await page.getByRole("button", { name: "Chat: No chat" }).click();
    const picker = page.getByRole("dialog", { name: "Chat" });
    await expect(picker.getByRole("option")).toHaveText([/No chat/, /Newest chat/, /Where the plan lives/]);
    await picker.getByRole("combobox").fill("plan");
    await picker.getByRole("option", { name: /Where the plan lives/ }).click();
    await expect(page.getByRole("button", { name: "Chat: Where the plan lives" })).toBeVisible();

    // The name saves by itself, and Enter moves on to the text.
    const title = page.getByRole("textbox", { name: "Title" });
    await expect(title).toHaveAttribute("placeholder", "Untitled note");
    await title.fill("Things to check");
    await title.press("Enter");
    await expect(page.locator(".bn-editor")).toBeFocused();
    await expect.poll(() => changed).toEqual([{ kind: "note", title: "Untitled note" }, { sessionId: SECOND }, { title: "Things to check" }]);
    await expect(page.getByRole("heading", { name: "Things to check" })).toHaveCount(1);
  });

  test("a new doc left empty isn't kept, and one with words is", async ({ page }) => {
    await open(page);
    await syncServer(page);
    await page.reload();
    const create = places(page).getByRole("button", { name: "New doc", exact: true });
    await create.click();
    await expect(page.locator(".bn-editor")).toBeFocused();
    await section(page, "Library").click();
    await expect.poll(() => discarded).toEqual([MADE]);
    await create.click();
    await expect(page.locator(".bn-editor")).toBeFocused();
    await page.keyboard.type("Milk");
    await section(page, "Library").click();
    await expect(page).toHaveURL(/\/docs$/);
    await page.waitForTimeout(300);
    expect(discarded).toEqual([MADE]);
  });

  test("Rename and Delete are layers from the reader's menu: the list follows, and Delete asks first with focus on Cancel", async ({ page }) => {
    const changes: string[] = [];
    await page.route(/\/api\/docs\/[0-9a-f-]{36}$/, (r) => {
      const method = r.request().method();
      // The reader's one-doc read isn't a change: it goes on to the stand-in's own answer.
      if (method === "GET") return r.fallback();
      changes.push(method);
      if (method === "DELETE") return r.fulfill({ status: 204 });
      const title = (r.request().postDataJSON() as { title: string }).title;
      return r.fulfill({ json: { doc: { ...doc(PLAN, SECOND, title, "canvas") } } });
    });
    await open(page, `/docs/${PLAN}?chat=${SECOND}`);
    await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();

    await page.getByRole("button", { name: "Canvas actions" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const rename = page.getByRole("dialog", { name: "Rename canvas" });
    await expect(rename.getByRole("textbox", { name: "Name" })).toBeFocused();
    await rename.getByRole("textbox", { name: "Name" }).fill("The new plan");
    await rename.getByRole("textbox", { name: "Name" }).press("Enter");
    await expect(rename).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "The new plan" })).toBeVisible();
    expect(changes).toEqual(["PATCH"]);

    await page.getByRole("button", { name: "Canvas actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const asked = page.getByRole("dialog", { name: "Delete this canvas?" });
    await expect(asked).toContainText("The new plan will be gone for good, on every device.");
    await expect(asked.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(asked).toHaveCount(0);
    expect(changes).toEqual(["PATCH"]);
    await page.getByRole("button", { name: "Canvas actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await asked.getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/docs$/);
    expect(changes).toEqual(["PATCH", "DELETE"]);
  });

  test("a delete the server refuses says why in its words, and the question stays", async ({ page }) => {
    await page.route(/\/api\/docs\/[0-9a-f-]{36}$/, (r) => r.fulfill({ status: 409, json: { error: { code: "conflict", message: "A task is writing in this canvas." } } }));
    await open(page, `/docs/${PLAN}?chat=${SECOND}`);
    await page.getByRole("button", { name: "Canvas actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const asked = page.getByRole("dialog", { name: "Delete this canvas?" });
    await asked.getByRole("button", { name: "Delete" }).click();
    await expect(asked).toContainText("A task is writing in this canvas.");
  });

  // The Library (coverage canvas, decision 1): each kind still read on its own, then narrowed here by
  // kind, project and words in the title. Search still finds a doc by what's inside it.
  test("reads each kind on its own, then narrows by kind and by words in the title", async ({ page }) => {
    const asked = await open(page);
    await expect(rows(page)).toHaveCount(2);
    expect(asked).toEqual(expect.arrayContaining(["?kind=canvas", "?kind=note"]));
    expect(asked).not.toContain("");
    await expect(docs(page).getByRole("region", { name: "Canvases" }).getByRole("listitem")).toHaveCount(1);
    await expect(docs(page).getByRole("region", { name: "Notes" }).getByRole("listitem")).toHaveCount(1);
    await docs(page).getByRole("radio", { name: "Notes" }).click();
    await expect(docs(page).getByRole("region", { name: "Canvases" })).toHaveCount(0);
    await expect(rows(page)).toHaveCount(1);
    await docs(page).getByRole("radio", { name: "All" }).click();
    await docs(page).getByRole("searchbox", { name: "Search the Library" }).fill("plan");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("The plan");
    await docs(page).getByRole("searchbox", { name: "Search the Library" }).fill("nothing like it");
    await expect(docs(page)).toContainText("Nothing here matches");
  });

  test("a section at the server's cap says so, and the counts take a plus", async ({ page }) => {
    const many = Array.from({ length: 100 }, (_, n) => ({ ...doc(`aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`, FIRST, `Sketch ${n + 1}`, "canvas"), sessionTitle: "Newest chat", snippet: null }));
    await open(page, "/docs", [...many, ITEMS[1]!]);
    await expect(docs(page).getByRole("region", { name: "Canvases" }).getByRole("heading")).toHaveText(/^Canvases$/);
    // G6: past the newest 100, Load more reads the next lot.
    await expect(docs(page).getByRole("region", { name: "Canvases" }).getByRole("button", { name: "Load more canvases" })).toBeVisible();
    await expect(docs(page).getByRole("region", { name: "Notes" }).getByRole("button", { name: /Load more/ })).toHaveCount(0);
  });

  test("G6: lists the pages chats made, tagged with their chat, opening beside it", async ({ page }) => {
    await open(page);
    // Routes added later are asked first.
    await page.route(/\/api\/pages(\?.*)?$/, (r) =>
      r.fulfill({ json: { items: [{ sessionId: FIRST, sessionTitle: "Newest chat", projectId: null, seq: 4, n: 1, title: "Pricing page", lines: 42, createdAt: "2026-11-12T10:00:00.000Z" }], more: false } }),
    );
    await page.reload();
    const pages = docs(page).getByRole("region", { name: "Pages" });
    await expect(pages.getByRole("listitem")).toHaveCount(1);
    await expect(pages).toContainText("Pricing page");
    await expect(pages).toContainText("Newest chat");
    await expect(pages.getByRole("link")).toHaveAttribute("href", `/c/${FIRST}?beside=page:4.1`);
    await docs(page).getByRole("radio", { name: "Notes" }).click();
    await expect(pages).toHaveCount(0);
    await docs(page).getByRole("radio", { name: "Pages" }).click();
    await expect(docs(page).getByRole("region", { name: "Pages" })).toBeVisible();
    await expect(docs(page).getByRole("region", { name: "Canvases" })).toHaveCount(0);
  });

  test("a list that can't be read says so, and Try again reads it", async ({ page }) => {
    await open(page);
    await expect(rows(page)).toHaveCount(2);
    // Routes added later are asked first.
    let fail = true;
    await page.route(/\/api\/docs(\?.*)?$/, (r) => (fail ? r.fulfill({ status: 500, json: { error: "down" } }) : r.fallback()));
    await page.reload();
    await expect(docs(page)).toContainText("The Library couldn't be loaded");
    fail = false;
    await docs(page).getByRole("button", { name: "Try again" }).click();
    await expect(rows(page)).toHaveCount(2);
  });

  test("explains itself when there's nothing in it yet", async ({ page }) => {
    await open(page, "/docs", []);
    // The page keeps its head (Warpcore 27), and nothing open beside it.
    await expect(docs(page).getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    await expect(page.getByText("Nothing open")).toHaveCount(0);
    await expect(docs(page)).toContainText("No docs yet");
    await expect(docs(page)).toContainText("Canvases are shared with models. Notes are yours.");
    // The one action there is the way to start one.
    await docs(page).getByRole("button", { name: "New doc" }).click();
    await expect(page).toHaveURL(new RegExp(`/docs/${MADE}$`));
  });

  test("something new elsewhere doesn't pull you out of it", async ({ page }) => {
    await open(page);
    await expect(rows(page)).toHaveCount(2);
    await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: [{ ...SESSIONS[0], updatedAt: new Date().toISOString() }, SESSIONS[1]] } }));
    await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await page.waitForTimeout(400);
    await expect(page).toHaveURL(/\/docs$/);
    await expect(rows(page)).toHaveCount(2);
  });
});

for (const [name, width, height] of [
  ["iPhone", 390, 844],
  ["iPhone sideways", 844, 390],
  ["iPad portrait", 820, 1180],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("with no docs yet, offers New doc once, and with some, wherever this size keeps its create button", async ({ page }) => {
      await open(page, "/docs", []);
      await expect(docs(page)).toContainText("Canvases are shared with models. Notes are yours.");
      // The empty list's own action. A phone's heading doesn't repeat it.
      await expect(docs(page).getByRole("button", { name: "New doc" })).toHaveCount(1);
      await page.unroute(/\/api\/docs(\?.*)?$/);
      await page.route(/\/api\/docs(\?.*)?$/, (r) => {
        const kind = new URL(r.request().url()).searchParams.get("kind");
        return r.fulfill({ json: { items: ITEMS.filter((i) => !kind || i.kind === kind) } });
      });
      await page.reload();
      await expect(rows(page)).toHaveCount(2);
      // Exactly one way to start a doc is on screen: the sidebar's button, or a phone's beside the heading.
      await expect(page.getByRole("button", { name: "New doc", exact: true }).filter({ visible: true })).toHaveCount(1);
    });

    test("can be reached, opens a doc as a screen of its own, and can be left", async ({ page }) => {
      await open(page, `/c/${FIRST}`);
      await expect(message(page)).toBeVisible();
      await toDocs(page);
      await expect(rows(page)).toHaveCount(2);
      await expect(section(page, "Library").or(section(page, "Projects"))).toHaveAttribute("aria-current", "page");

      await rows(page).first().getByRole("link", { name: "The plan" }).click();
      await expect(page).toHaveURL(new RegExp(`/docs/${PLAN}$`));
      await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
      // Pushed over the list: the list is put away until Back.
      await expect(rows(page).first()).toBeHidden();
      const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(scrolls).toBe(false);
      // The way back: a phone's Back, or on an iPad the title row's parent, which pops the screen.
      await page.getByRole("button", { name: "Back to Library" }).or(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("button", { name: "Library" })).click();
      await expect(rows(page)).toHaveCount(2);
      await toChat(page);
      await expect(message(page)).toBeVisible();
    });
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("opens a doc for reading, so scrolling never raises the keyboard; Edit makes it editable, and Done reads again", async ({ page }) => {
    await open(page, `/docs/${PLAN}?chat=${SECOND}`);
    await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
    const body = page.locator(".bn-editor");
    await expect(body).toHaveAttribute("contenteditable", "false");
    await page.getByRole("button", { name: "Edit" }).click();
    await expect(body).toHaveAttribute("contenteditable", "true");
    const done = page.getByRole("button", { name: "Done" });
    await expect(done).toBeVisible();
    await done.click();
    await expect(body).toHaveAttribute("contenteditable", "false");
    await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
    // Arrived at from a link, with none of this app's screens behind it: Back is the list, not out of the app.
    await page.getByRole("button", { name: "Back to Library" }).click();
    await expect(page).toHaveURL(/\/docs$/);
    await expect(rows(page)).toHaveCount(2);
  });

  test("a new doc opens ready to type in, not for reading; Done puts its fields away", async ({ page }) => {
    await open(page);
    await syncServer(page);
    await page.reload();
    await expect(rows(page)).toHaveCount(2);
    await page.getByRole("button", { name: "New doc", exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`/docs/${MADE}$`));
    await expect(page.locator(".bn-editor")).toHaveAttribute("contenteditable", "true");
    await expect(page.getByRole("textbox", { name: "Title" })).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("textbox", { name: "Title" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Kind/ })).toHaveCount(0);
  });

  test("a pull reads the list again; the head holds New doc alone", async ({ page }) => {
    const asked = await open(page);
    await expect(rows(page)).toHaveCount(2);
    await expect(docs(page).getByRole("button", { name: "Check again" })).toHaveCount(0);
    const before = asked.length;
    await pullToRefresh(page);
    await expect.poll(() => asked.length).toBeGreaterThanOrEqual(before + 2);
  });
});

// For a person to look at: CI keeps these, as nothing can draw them on Windows.
for (const [name, width, height] of [
  ["laptop", 1440, 900],
  ["phone", 390, 844],
  ["phone-sideways", 844, 390],
] as const) {
  test.describe(`pictures, ${name}`, () => {
    test.use({ viewport: { width, height } });

    test("Docs and a conversation", async ({ page }) => {
      await open(page);
      await expect(rows(page)).toHaveCount(2);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `test-results/shots/docs-${name}.png` });
      await page.goto(`/c/${FIRST}`);
      await expect(message(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `test-results/shots/conversation-${name}.png` });
    });
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const [name, width, height] of [
    ["laptop", 1440, 900],
    ["phone", 390, 844],
  ] as const) {
    test.describe(`axe, ${theme}, ${name}`, () => {
      test.use({ viewport: { width, height } });

      test("finds nothing serious", async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
        await open(page);
        await expect(rows(page)).toHaveCount(2);
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(document.getAnimations().filter((a) => a.timeline instanceof DocumentTimeline).map((a) => a.finished.catch(() => {})));
        });
        await settled(page);
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
      });
    });
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [name, width, height] of [
    ["laptop", 1440, 900],
    ["phone", 390, 844],
  ] as const) {
    test.describe(`a new doc, ${theme}, ${name}`, () => {
      test.use({ viewport: { width, height } });

      test("passes axe, and so do its pickers", async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem("warpcore.theme", t), theme);
        await open(page);
        await syncServer(page);
        await page.reload();
        await expect(rows(page)).toHaveCount(2);
        // The create button: in the sidebar, or a phone's own.
        await page.getByRole("button", { name: "New doc", exact: true }).first().click();
        await expect(page.getByRole("textbox", { name: "Title" })).toBeVisible();
        await expect(page.locator(".bn-editor")).toBeVisible();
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
        await page.screenshot({ path: `test-results/shots/new-doc-${theme}-${name}.png` });

        await page.getByRole("button", { name: /^Kind: / }).click();
        await expect(page.getByRole("dialog", { name: "Kind" })).toBeVisible();
        await check();
        await page.screenshot({ path: `test-results/shots/doc-kind-${theme}-${name}.png` });
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog", { name: "Kind" })).toHaveCount(0);

        await page.getByRole("button", { name: /^Chat: / }).click();
        const picker = page.getByRole("dialog", { name: "Chat" });
        await expect(picker.getByRole("option").first()).toHaveText(/No chat/);
        // On a phone it is a sheet, as wide as the screen.
        if (width < 600) expect((await picker.boundingBox())!.width).toBe(width);
        await check();
        await page.screenshot({ path: `test-results/shots/chat-picker-${theme}-${name}.png` });
      });
    });
  }
}
