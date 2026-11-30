import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat, doc, id, serve, task, WORLD } from "./support/found";

/**
 * Search: one page for tasks, docs and chats, at `/search?q=&in=`. It took the place of the chat
 * list's search and the Docs search, and their tests moved here (the first five). Against a small
 * stand-in for the API. Runs in CI, never on Windows.
 */
const field = (page: Page) => page.getByRole("searchbox", { name: "Search tasks, docs, chats" });
const search = (page: Page) => page.getByRole("region", { name: "Search", exact: true });
const section = (page: Page, name: string) => search(page).getByRole("region", { name });
const rows = (page: Page, name: string) => section(page, name).getByRole("listitem");
const titles = (page: Page, name: string) => rows(page, name).locator('[data-slot="list-row-main"]').allInnerTexts();
const chip = (page: Page, name: string | RegExp) => page.getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name });
const said = (page: Page) => search(page).getByRole("status");
const sections = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const places = (page: Page) => page.getByRole("navigation", { name: "Places", exact: true });
const OCEAN = WORLD.chats[0]!;

test.use({ viewport: { width: 1440, height: 900 } });

test("finds chats by title and by message text, marks the match, and opens the result", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/search");
  await field(page).fill("rec");
  // A title that holds the words leads, as the Search layer's Best match.
  await expect.poll(() => titles(page, "Best match")).toEqual(["Recipes"]);
  // One search for the word, not one for each letter.
  expect(state.asked.filter((ask) => ask.startsWith("chats"))).toEqual(["chats rec"]);

  await field(page).fill("how tides");
  await expect(section(page, "Chats").locator("mark")).toHaveText(["how", "tides"]);
  await rows(page, "Chats").getByRole("link", { name: "Ocean notes" }).click();
  await expect(page).toHaveURL(`/c/${OCEAN.id}`);
  await expect(page.getByRole("heading", { name: "Ocean notes" })).toBeVisible();

  // Back is the same results.
  await page.goBack();
  await expect(page).toHaveURL("/search?q=how+tides");
  await expect(field(page)).toHaveValue("how tides");
  await expect.poll(() => titles(page, "Chats")).toEqual(["Ocean notes"]);
});

test("says when nothing matches", async ({ page }) => {
  await serve(page);
  await page.goto("/search?q=zzz");
  await expect(search(page).getByText("Nothing matches")).toBeVisible();
  await expect(search(page).getByText("Try fewer or different words.")).toBeVisible();
  await expect(said(page)).toHaveText("No results");
  for (const name of ["All", "Tasks", "Library", "Chats"]) await expect(chip(page, new RegExp(`^${name}`))).toHaveText(name);
  // Nothing to press: the only way on is other words.
  await expect(search(page).getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("doesn't search on punctuation alone", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/search");
  await field(page).fill("???");
  await page.waitForTimeout(500);
  expect(state.asked).toEqual([]);
  await expect(search(page).getByText("Nothing matches")).toHaveCount(0);
  // Nothing asked: only the start's own groups (canvas Search).
  await expect(search(page).getByRole("heading", { level: 2 })).toHaveText([/^Recent$/, /^Do$/]);
});

test("finds docs by their titles and by what's written in them, and marks what matched", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/search?q=tides");
  await expect.poll(() => titles(page, "Canvases")).toEqual(["The plan"]);
  await expect(section(page, "Canvases").locator("mark")).toHaveText("tides");
  await expect(rows(page, "Canvases")).toContainText("Ocean notes · edited");
  await expect.poll(() => titles(page, "Best match")).toEqual(["Tides, a reminder"]);
  expect(state.asked).toEqual(expect.arrayContaining(["docs canvas tides", "docs note tides"]));

  await rows(page, "Canvases").getByRole("link", { name: "The plan" }).click();
  await expect(page).toHaveURL(`/docs/${WORLD.docs[0]!.id}`);
  await page.goBack();
  await expect(field(page)).toHaveValue("tides");
});

test("the Docs chip shows canvases and notes only, and notes are a section of their own", async ({ page }) => {
  await serve(page);
  await page.goto("/search?q=tides");
  await expect(chip(page, /^Library/)).toHaveText(/^Library$/);
  await chip(page, /^Library/).click();
  await expect(page).toHaveURL("/search?q=tides&in=docs");
  await expect(search(page).getByRole("heading", { level: 2 })).toHaveText([/^Canvases$/, /^Notes$/, /^Ask$/]);
  await expect.poll(() => titles(page, "Notes")).toEqual(["Tides, a reminder"]);

  // A note found by what's written in it.
  await field(page).fill("flour");
  await expect.poll(() => titles(page, "Notes")).toEqual(["Shopping"]);
  await expect(section(page, "Notes").locator("mark")).toHaveText("flour");
  await expect(section(page, "Canvases")).toHaveCount(0);
});

test("finds tasks by title and instructions, on this device, and says how many of everything", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/search?q=tides");
  await expect.poll(() => titles(page, "Tasks")).toEqual(["Chart the harbour"]);
  await expect(rows(page, "Tasks")).toContainText("Ocean notes · Coding");
  await expect(search(page).getByRole("heading", { level: 2 })).toHaveText([/^Best match$/, /^Tasks$/, /^Canvases$/, /^Chats$/, /^Ask$/]);
  await expect(chip(page, /^All/)).toHaveText(/^All$/);
  await expect(chip(page, /^Chats/)).toHaveText(/^Chats$/);
  await expect(said(page)).toHaveText("5 results");

  // The list of tasks is read once and searched here: other words ask the server for chats and docs only.
  await field(page).fill("recipes");
  await expect.poll(() => titles(page, "Tasks")).toEqual(["Sort the recipes"]);
  expect(state.asked.filter((ask) => ask === "tasks")).toHaveLength(1);

  await chip(page, /^Tasks/).click();
  await expect(page).toHaveURL("/search?q=recipes&in=tasks");
  await expect(section(page, "Chats")).toHaveCount(0);
  await expect(said(page)).toHaveText("1 result");
  await rows(page, "Tasks").getByRole("link", { name: "Sort the recipes" }).click();
  await expect(page).toHaveURL(`/tasks/${WORLD.tasks[1]!.id}`);
});

test("an archived chat is found too, and says it's archived; a chat's row keeps its menu", async ({ page }) => {
  await serve(page);
  await page.goto("/search?q=tide&in=chats");
  await expect.poll(() => titles(page, "Chats")).toEqual(["Ocean notes", "Tides, last year"]);
  await expect(rows(page, "Chats").nth(1)).toContainText("· archived");
  await expect(rows(page, "Chats").nth(0)).not.toContainText("archived");

  await rows(page, "Chats").nth(0).hover();
  await rows(page, "Chats").nth(0).getByRole("button", { name: /^Conversation actions/ }).click();
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("Tide notes");
  await dialog.getByRole("button", { name: "Save" }).click();
  // The results are asked for again, so the row has its new name.
  await expect.poll(() => titles(page, "Chats")).toEqual(["Tide notes", "Tides, last year"]);

  // Archive happens at once, and can be undone from its toast (Warpcore U-04).
  await rows(page, "Chats").nth(0).hover();
  await rows(page, "Chats").nth(0).getByRole("button", { name: /^Conversation actions/ }).click();
  await page.getByRole("menuitem", { name: "Archive", exact: true }).click();
  await expect(rows(page, "Chats").nth(0)).toContainText("· archived");
  await page.locator("[data-sonner-toast]").filter({ hasText: "Archived Tide notes" }).getByRole("button", { name: "Undo" }).click();
  await expect(rows(page, "Chats").nth(0)).not.toContainText("archived");
});

test("one failed search leaves the other sections, and can be tried again", async ({ page }) => {
  const state = await serve(page);
  state.failing.add("chats");
  await page.goto("/search?q=tides");
  await expect(section(page, "Chats").getByRole("alert")).toContainText("Chats couldn't be searched.");
  await expect.poll(() => titles(page, "Tasks")).toEqual(["Chart the harbour"]);
  await expect.poll(() => titles(page, "Canvases")).toEqual(["The plan"]);
  await expect.poll(() => titles(page, "Best match")).toEqual(["Tides, a reminder"]);
  // What isn't known isn't counted, and isn't called nothing.
  await expect(chip(page, /^Tasks/)).toHaveText(/^Tasks$/);
  await expect(chip(page, /^Chats/)).toHaveText("Chats");
  await expect(chip(page, /^All/)).toHaveText("All");
  await expect(search(page).getByText("Nothing matches")).toHaveCount(0);

  state.failing.delete("chats");
  await section(page, "Chats").getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => titles(page, "Chats")).toEqual(["Ocean notes", "Tides, last year"]);
  await expect(chip(page, /^All/)).toHaveText(/^All$/);

  // A failed read of the tasks is asked for again by Try again, too.
  state.failing.add("tasks");
  await page.reload();
  await expect(section(page, "Tasks").getByRole("alert")).toContainText("Tasks couldn't be searched.");
  await expect.poll(() => titles(page, "Chats")).toEqual(["Ocean notes", "Tides, last year"]);
  state.failing.delete("tasks");
  await section(page, "Tasks").getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => titles(page, "Tasks")).toEqual(["Chart the harbour"]);
});

test("a section at its limit says so, and the tasks say how far back they go", async ({ page }) => {
  const of = chat(1, "Harbour");
  const many = {
    chats: Array.from({ length: 30 }, (_, n) => chat(n + 1, `Harbour log ${n + 1}`)),
    docs: Array.from({ length: 31 }, (_, n) => doc(n + 1, of, `Harbour sketch ${n + 1}`, "canvas")),
    tasks: Array.from({ length: 200 }, (_, n) => task(n + 1, of, n < 3 ? `Dredge the harbour ${n + 1}` : `Other work ${n + 1}`)),
  };
  await serve(page, many);
  await page.goto("/search?q=harbour");
  // The server sends 30 chats at most, so a full section may have more. 31 canvases is one more than fits.
  await expect(search(page).getByRole("heading", { level: 2 })).toHaveText([/^Best match$/, /^Tasks$/, /^Canvases$/, /^Chats$/, /^Ask$/]);
  await expect(rows(page, "Canvases")).toHaveCount(30);
  await expect(section(page, "Canvases")).toContainText("Showing the first 30. Add words to narrow it.");
  await expect(section(page, "Chats")).toContainText("Showing the first 30. Add words to narrow it.");
  await expect(section(page, "Tasks")).not.toContainText("Showing the first 30.");
  await expect(section(page, "Tasks")).toContainText("Searches the newest 200 tasks.");
  await expect(chip(page, /^All/)).toHaveText(/^All$/);
  await expect(chip(page, /^Library/)).toHaveText(/^Library$/);
  await expect(said(page)).toHaveText("63+ results");
});

test("starts with the field, the chips and nothing else; the words and the chip live in the address", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/search");
  await expect(field(page)).toBeFocused();
  await expect(chip(page, "All")).toBeChecked();
  for (const name of ["All", "Tasks", "Library", "Chats"]) await expect(chip(page, name)).toHaveText(name);
  // Before any words: Recent chats and Do, as the canvas draws it, and nothing asked of the server.
  await expect(search(page).getByRole("heading", { level: 2 })).toHaveText([/^Recent$/, /^Do$/]);
  expect(state.asked).toEqual([]);

  await page.keyboard.type("tides");
  await expect(page).toHaveURL("/search?q=tides");
  await chip(page, /^Chats/).click();
  await expect(page).toHaveURL("/search?q=tides&in=chats");
  await page.reload();
  await expect(field(page)).toHaveValue("tides");
  await expect(chip(page, /^Chats/)).toBeChecked();
  await expect.poll(() => titles(page, "Chats")).toEqual(["Ocean notes", "Tides, last year"]);
  await expect(section(page, "Tasks")).toHaveCount(0);
});

test("Arrow Down moves from the field into the results, and Enter opens one", async ({ page }) => {
  await serve(page);
  await page.goto("/search?q=tides");
  await expect.poll(() => titles(page, "Chats")).toHaveLength(2);
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  // Best match first, then each section in order.
  await expect(rows(page, "Best match").getByRole("link", { name: /Tides, a reminder/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(rows(page, "Tasks").getByRole("link", { name: "Chart the harbour" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(rows(page, "Canvases").getByRole("link", { name: "The plan" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`/docs/${WORLD.docs[0]!.id}`);
});

test("Escape clears, then leaves", async ({ page }) => {
  await serve(page);
  await page.goto("/tasks");
  await expect(page.getByRole("heading", { name: "Board", exact: true })).toBeVisible();
  // The sidebar's Search is the layer; its Search page row is the way to the page.
  await places(page).getByRole("link", { name: "Search", exact: true }).click();
  await page.getByRole("dialog", { name: "Search" }).getByRole("option", { name: "Search page", exact: true }).click();
  await expect(page).toHaveURL("/search");
  await field(page).fill("tides");
  await expect.poll(() => titles(page, "Chats")).toHaveLength(2);

  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveValue("");
  await expect(field(page)).toBeFocused();
  await expect(page).toHaveURL("/search");
  await expect(section(page, "Chats")).toHaveCount(0);
  await expect(search(page).getByRole("heading", { level: 2 })).toHaveText([/^Recent$/, /^Do$/]);

  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/tasks");

  // From a result, too: the first press empties the field and goes back to it.
  await page.goto("/search?q=tides");
  await expect.poll(() => titles(page, "Chats")).toHaveLength(2);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveValue("");
  await expect(field(page)).toBeFocused();
  // Arrived at from a link, there is nothing of this app behind it: leaving goes Home, not out of the app.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/");
  await expect(page.locator('[data-slot="home"]')).toBeVisible();
});

test("the sidebar's Search opens the Search layer over the page, in its place (decision 10)", async ({ page }) => {
  await serve(page);
  await page.goto("/docs");
  const button = places(page).getByRole("link", { name: "Search", exact: true });
  await expect(button).not.toHaveAttribute("aria-current", "page");
  await button.click();
  const layer = page.getByRole("dialog", { name: "Search" });
  await expect(layer.getByRole("combobox")).toBeFocused();
  await expect(layer.getByRole("group", { name: "Searching in" })).toHaveText("In Library");
  await expect(page).toHaveURL("/docs");
  // Found in the Library first; removing the chip looks everywhere.
  await page.keyboard.type("tides");
  await expect(layer.getByRole("group", { name: "Best match" })).toBeVisible();
  await layer.getByRole("button", { name: "Search everywhere" }).click();
  await expect(layer.getByRole("button", { name: "Search in Library again" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(layer).toHaveCount(0);
  // First of the places, under the create button (which, in the Library, makes a doc).
  const order = await places(page).locator("a[href], button").evaluateAll((all) => all.filter((b) => (b as HTMLElement).offsetParent !== null).map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim()));
  expect(order.slice(0, 2)).toEqual(["New doc", "Search"]);
});

test("the chat list has no search field of its own; the Library has one, for titles", async ({ page }) => {
  await serve(page);
  await page.goto("/chats");
  await expect(page.getByRole("navigation", { name: "Chats" })).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await page.goto("/docs");
  await expect(page.getByRole("region", { name: "Library" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("searchbox", { name: "Search the Library" })).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("Search opens from the bottom row, with the field pinned above the tab bar and the chips in one scrolling line over it", async ({ page }) => {
    await serve(page);
    await page.goto("/tasks");
    const button = page.getByRole("button", { name: "Search", exact: true });
    await button.click();
    await expect(page).toHaveURL("/search");
    await expect(button).toHaveAttribute("aria-current", "page");
    await expect(sections(page).locator('[aria-current="page"]')).toHaveCount(0);
    await field(page).fill("tides");
    await expect.poll(() => titles(page, "Chats")).toHaveLength(2);
    // One line of chips, just over the field; the field sits low, near the tab bar (page review, Search on a phone).
    const tops = await page.getByRole("radiogroup", { name: "Show" }).getByRole("radio").evaluateAll((chips) => chips.map((c) => Math.round(c.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    const box = (await field(page).boundingBox())!;
    expect(tops[0]!).toBeLessThan(box.y);
    expect(box.y).toBeGreaterThan(844 / 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await rows(page, "Tasks").getByRole("link", { name: "Chart the harbour" }).click();
    await expect(page).toHaveURL(`/tasks/${id(2, 1)}`);
  });
});

test.describe("accessibility", () => {
  for (const ground of ["light", "dark"] as const) {
    for (const [name, width, height] of [
      ["a laptop", 1440, 900],
      ["a phone", 390, 844],
    ] as const) {
      test(`the results, a failed section, nothing found and nothing typed, on ${name}, ${ground}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: ground });
        const state = await serve(page);
        await page.goto("/search");
        await expect(field(page)).toBeFocused();
        await expectNoBlockingViolations(page);

        await field(page).fill("tides");
        await expect.poll(() => titles(page, "Chats")).toHaveLength(2);
        await expect(search(page).locator("mark").first()).toBeVisible();
        await expectNoBlockingViolations(page);

        state.failing.add("chats");
        await field(page).fill("tide");
        await expect(section(page, "Chats").getByRole("alert")).toBeVisible();
        await expectNoBlockingViolations(page);

        await field(page).fill("zzz");
        await expect(search(page).getByText("Nothing matches")).toHaveCount(0);
        state.failing.delete("chats");
        await field(page).fill("zzzz");
        await expect(search(page).getByText("Nothing matches")).toBeVisible();
        await expectNoBlockingViolations(page);
      });
    }
  }
});
