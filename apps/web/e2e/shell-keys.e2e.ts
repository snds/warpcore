import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { serve, WORLD } from "./support/found";
import { makesDocs } from "./support/makes-docs";

/**
 * The keys that work from anywhere, and the two layers they open: `/` and Cmd or Ctrl + K open the
 * Search layer (decision 10), and `?` opens the list of keys. Runs in CI, never on Windows.
 */
const field = (page: Page) => page.getByRole("searchbox", { name: "Search tasks, docs, chats" });
const menu = (page: Page) => page.getByRole("dialog", { name: "Search" });
const typing = (page: Page) => menu(page).getByRole("combobox");
const options = (page: Page) => menu(page).getByRole("option").allInnerTexts();
const option = (page: Page, name: string | RegExp) => menu(page).getByRole("option", { name, exact: true });
const keys = (page: Page) => page.getByRole("dialog", { name: "Keyboard shortcuts" });
const message = (page: Page) => page.getByRole("textbox", { name: "Message" });
const [OCEAN, RECIPES] = WORLD.chats;

async function open(page: Page, path = "/tasks") {
  const state = await serve(page);
  await page.goto(path);
  if (path === "/tasks") await expect(page.getByRole("heading", { name: "Board", exact: true })).toBeVisible();
  return state;
}

test.use({ viewport: { width: 1440, height: 900 } });

test("/ opens the Search layer from anywhere outside a field, in the place it was pressed", async ({ page }) => {
  await open(page);
  await page.keyboard.press("/");
  await expect(typing(page)).toBeFocused();
  // The key went to the app, not into the field, and the page stays where it was.
  await expect(typing(page)).toHaveValue("");
  await expect(page).toHaveURL("/tasks");
  await expect(menu(page).getByRole("group", { name: "Searching in" })).toHaveText("In Tasks");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);

  // On the Search page, with focus somewhere else: back to its field.
  await page.goto("/search?q=tides");
  await page.getByRole("radio", { name: /^Chats/ }).focus();
  await page.keyboard.press("/");
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("tides");
});

test("/ and ? are letters in a field, and Cmd or Ctrl + K still opens the menu from one", async ({ page }) => {
  await open(page, `/c/${OCEAN!.id}`);
  await message(page).click();
  await page.keyboard.type("what? 1/2");
  await expect(message(page)).toHaveValue("what? 1/2");
  await expect(page).toHaveURL(`/c/${OCEAN!.id}`);
  await expect(keys(page)).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+k");
  await expect(typing(page)).toBeFocused();
  // The same keys close it, and what was typed is still in the message.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(menu(page)).toHaveCount(0);
  await expect(message(page)).toHaveValue("what? 1/2");
});

test("Cmd or Ctrl + K opens the Search layer, and its last row opens the Search page", async ({ page }) => {
  await open(page);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(typing(page)).toBeFocused();
  // Every group, in order (the canvas's layer: Recent, then Do, then the places), and the last row is always the search.
  await expect(menu(page).locator("[cmdk-group-heading]")).toHaveText(["Recent", "Do", "Go to", "Theme", "Help", "Search"]);
  expect((await options(page)).map((text) => text.split("\n")[0])).toEqual([
    // Pinned first, then the newest.
    "Recipes",
    "Ocean notes",
    "New chat",
    "New doc",
    "New task",
    "Search page",
    "Home",
    "Chats",
    "Automations",
    "Library",
    "Spend",
    "Your notes",
    "Settings",
    "Profile",
    "Providers",
    "Tasks settings",
    "General",
    "Past work",
    "About",
    "System",
    "Light",
    "Dark",
    "Help",
    "Keyboard shortcuts",
    "Search everything for …",
  ]);

  await page.keyboard.type("tides at night");
  await expect(option(page, /^Search everything for/)).toHaveAttribute("aria-selected", "true");
  // Nothing is named that, so the search is the one row left, and Enter takes it.
  expect(await options(page)).toEqual(['Search everything for "tides at night"', expect.stringMatching(/^Ask about this in a new chat/)]);
  await page.keyboard.press("Enter");
  await expect(menu(page)).toHaveCount(0);
  await expect(page).toHaveURL("/search?q=tides+at+night");
  await expect(field(page)).toHaveValue("tides at night");
  // The menu was a layer, so Back is where it was opened.
  await page.goBack();
  await expect(page).toHaveURL("/tasks");
});

test("the command menu goes to a place, starts something, opens a chat and changes the theme", async ({ page }) => {
  await open(page);
  await makesDocs(page);
  const run = async (words: string, row: string | RegExp) => {
    await page.keyboard.press("ControlOrMeta+k");
    await typing(page).fill(words);
    await option(page, row).click();
    await expect(menu(page)).toHaveCount(0);
  };

  await run("spend", "Spend");
  await expect(page).toHaveURL("/spend");
  await run("gen", "General");
  await expect(page).toHaveURL("/settings/general");
  await run("mod", "Providers");
  await expect(page).toHaveURL("/settings/models");

  await run("new ta", "New task");
  await expect(page.getByRole("dialog", { name: "New task" })).toBeVisible();
  await page.keyboard.press("Escape");
  await run("doc", "New doc");
  await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);

  await run("rec", "Recipes");
  await expect(page).toHaveURL(`/c/${RECIPES!.id}`);
  await expect(page.getByRole("heading", { name: "Recipes" })).toBeVisible();

  // The theme rows write the stored choice: light, dark or system.
  await run("dark", /^Dark/);
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(await page.evaluate(() => localStorage.getItem("warpcore.theme"))).toBe("dark");
  await run("light", /^Light/);
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  expect(await page.evaluate(() => localStorage.getItem("warpcore.theme"))).toBe("light");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(option(page, /^Light/)).toContainText("Current");
  await option(page, /^System/).click();
  expect(await page.evaluate(() => localStorage.getItem("warpcore.theme"))).toBe("system");

  await run("new chat", "New chat");
  await expect(page).toHaveURL("/new");
});

test("? opens the keys list, and so does the command menu", async ({ page }) => {
  await open(page);
  await page.keyboard.press("?");
  await expect(keys(page)).toBeVisible();
  await expect(keys(page)).toContainText("Keys");
  await expect(keys(page).getByRole("heading", { level: 3 })).toHaveText(["Everywhere", "Chat", "Tasks", "Library"]);
  // A key in its cap, and what it does, as one named row.
  const row = keys(page).getByRole("group", { name: /K$/ });
  await expect(row.locator("kbd[data-slot=kbd]")).toHaveText(["Ctrl", "K"]);
  await expect(row).toContainText("Commands and search");
  // Two columns: Chat stands beside Everywhere, not under it.
  const everywhere = (await keys(page).getByRole("region", { name: "Everywhere" }).boundingBox())!;
  const chat = (await keys(page).getByRole("region", { name: "Chat" }).boundingBox())!;
  expect(chat.x).toBeGreaterThan(everywhere.x + everywhere.width - 1);
  expect(Math.abs(chat.y - everywhere.y)).toBeLessThan(2);
  // It has no keys of its own to answer: ? again does nothing, and Escape closes it.
  await page.keyboard.press("Escape");
  await expect(keys(page)).toHaveCount(0);
  await expect(page).toHaveURL("/tasks");

  await page.keyboard.press("ControlOrMeta+k");
  await expect(typing(page)).toBeFocused();
  await page.keyboard.type("keyb");
  await expect(option(page, /^Keyboard shortcuts/)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(menu(page)).toHaveCount(0);
  await expect(keys(page)).toBeVisible();
});

test("a phone has neither layer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.press("?");
  await page.waitForTimeout(300);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Search still has its key.
  await page.keyboard.press("/");
  await expect(page).toHaveURL("/search");
});

test.describe("accessibility", () => {
  for (const ground of ["light", "dark"] as const) {
    for (const [name, width, height] of [
      ["a laptop", 1440, 900],
      ["an iPad in portrait", 820, 1180],
    ] as const) {
      test(`the command menu and the keys list, on ${name}, ${ground}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: ground });
        await open(page);
        await page.keyboard.press("ControlOrMeta+k");
        await expect(typing(page)).toBeFocused();
        await expectNoBlockingViolations(page);
        await page.keyboard.type("tides");
        await expect(option(page, /^Search everything for/)).toBeVisible();
        await expectNoBlockingViolations(page);
        await page.keyboard.press("Escape");
        await expect(menu(page)).toHaveCount(0);

        await page.keyboard.press("?");
        await expect(keys(page)).toBeVisible();
        await expectNoBlockingViolations(page);
      });
    }
  }
});
