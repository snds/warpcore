import { expect, test, type Page } from "@playwright/test";
import { make, open, row } from "./support/chats-api";
import { serve as serveFound, WORLD } from "./support/found";
import { walk } from "./support/walk";

/**
 * The top tasks of Chats, New chat and Search (design/screens/SCR-chats, SCR-new and SCR-search),
 * each done from a fresh screen on realistic data and counted against its brief's step target.
 * Chats on a phone, where it is a screen of its own; the others on a laptop. Runs in CI, never on
 * Windows. SCR-new's third task, attaching a file, has no walkthrough: the box has no way to attach.
 */

/* ── Chats, /chats ── */

test.describe("Chats, on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("TASK-SCR-chats.1: find a chat and open it", async ({ page }) => {
    await open(page, [make(1, "Harbour plans"), make(2, "Tide tables"), make(30, "Seed order")]);
    const w = walk("SCR-chats", "TASK-SCR-chats.1");
    await w.click(row(page, "Tide tables").getByRole("link", { name: /Tide tables/ }));
    await expect(page.getByRole("heading", { name: "Tide tables" })).toBeVisible();
    w.done();
  });

  test("TASK-SCR-chats.2: show only unread", async ({ page }) => {
    const state = await open(page, [make(1, "Quiet"), make(2, "Talkative")]);
    // Something new arrives in one chat, as it would while the list is open.
    state.rows.find((s) => s.title === "Talkative")!.lastSeq = 5;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(row(page, "Talkative")).toContainText("Unread");
    const w = walk("SCR-chats", "TASK-SCR-chats.2");
    await w.click(page.getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name: /^Unread/ }));
    await expect(row(page, "Talkative")).toBeVisible();
    await expect(row(page, "Quiet")).toHaveCount(0);
    w.done();
  });

  test("TASK-SCR-chats.3: archive chats I'm done with", async ({ page }) => {
    await open(page, [make(1, "Keep"), make(2, "Tuck away")]);
    const w = walk("SCR-chats", "TASK-SCR-chats.3");
    await w.click(row(page, "Tuck away").getByRole("button", { name: "Conversation actions" }));
    await w.click(page.getByRole("menuitem", { name: "Archive", exact: true }).or(page.getByRole("button", { name: "Archive", exact: true })));
    await expect(row(page, "Tuck away")).toHaveCount(0);
    await expect(row(page, "Keep")).toBeVisible();
    w.done();
  });
});

/* ── New chat, /new ── */

const box = (page: Page) => page.getByRole("textbox", { name: "Message" });

test.describe("New chat, on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("TASK-SCR-new.1: ask a question in one step", async ({ page }) => {
    const state = await open(page, [make(1, "Harbour plans")], "/new");
    const w = walk("SCR-new", "TASK-SCR-new.1");
    await w.submit(box(page), "How do tides work?", page.getByRole("button", { name: "Send" }));
    await expect.poll(() => state.created.length).toBe(1);
    w.done();
  });

  test("TASK-SCR-new.2: pick a model before sending", async ({ page }) => {
    await open(page, [make(1, "Harbour plans")], "/new");
    // The pick is the task; sending is TASK-SCR-new.1.
    const w = walk("SCR-new", "TASK-SCR-new.2");
    await w.click(page.locator("[data-model-picker]"));
    await w.click(page.getByRole("list", { name: "Model" }).getByRole("button", { name: "Strongest", exact: true }));
    await expect(page.locator("[data-model-picker]")).toHaveText("Strongest");
    w.done();
  });
});

/* ── Search, /search ── */

const search = (page: Page) => page.getByRole("region", { name: "Search", exact: true });
const field = (page: Page) => page.getByRole("searchbox", { name: "Search tasks, docs, chats" });
const OCEAN = WORLD.chats[0]!;

test.describe("Search, on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("TASK-SCR-search.1: find a chat, doc or task by words", async ({ page }) => {
    await serveFound(page);
    await page.goto("/search");
    const w = walk("SCR-search", "TASK-SCR-search.1");
    // The words are typed (not a step); the results come as they are typed.
    await field(page).fill("how tides");
    await w.click(search(page).getByRole("region", { name: "Chats" }).getByRole("link", { name: "Ocean notes" }));
    await expect(page).toHaveURL(`/c/${OCEAN.id}`);
    w.done();
  });

  test("TASK-SCR-search.2: ask about it in a new chat", async ({ page }) => {
    await serveFound(page);
    await page.goto("/search?q=tides");
    const w = walk("SCR-search", "TASK-SCR-search.2");
    await w.click(search(page).getByRole("list", { name: "Ask" }).getByRole("button", { name: /Ask about this in a new chat/ }));
    await expect(page).toHaveURL("/new");
    // The new chat's box holds the question with the results, ready for Send.
    await expect(box(page)).toHaveValue(/tides/);
    await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
    w.done();
  });

  test("TASK-SCR-search.3: narrow to one kind", async ({ page }) => {
    await serveFound(page);
    await page.goto("/search?q=tides");
    const w = walk("SCR-search", "TASK-SCR-search.3");
    await w.click(page.getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name: /^Chats/ }));
    await expect(page).toHaveURL("/search?q=tides&in=chats");
    await expect(search(page).getByRole("region", { name: "Tasks" })).toHaveCount(0);
    w.done();
  });
});
