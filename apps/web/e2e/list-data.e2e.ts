import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { pullToRefresh } from "./support/pull";
import { settled } from "./support/axe";
import { act, groupLabels, hoursAgo, id, list, make, now, open, row, showChatsOnPhone, titles, toList, viewMenu } from "./support/chats-api";

/** The chats list (Warpcore U-06) against a small stand-in for the API that remembers what's changed. */

test.use({ viewport: { width: 1440, height: 900 } });

test("groups by date to begin with, and sorts by name when asked", async ({ page }) => {
  await open(page, [make(1, "Zebra"), make(2, "Apple"), make(60, "Ancient")]);
  await expect.poll(() => groupLabels(page)).toEqual(["Today", "This week"]);
  expect(await titles(page)).toEqual(["Zebra", "Apple", "Ancient"]);

  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "Name" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => titles(page)).toEqual(["Apple", "Zebra", "Ancient"]);
});

test("keeps a long title to one line, clear of the row's actions", async ({ page }) => {
  await open(page, [make(1, "A long conversation title that certainly won't fit on one row of this list")]);
  const long = row(page, /A long conversation/);
  await long.hover();
  const title = (await long.locator('[data-slot="list-row-main"] span').last().boundingBox())!;
  const actions = (await long.getByRole("button", { name: "Conversation actions" }).boundingBox())!;
  expect(title.x + title.width).toBeLessThanOrEqual(actions.x);
  expect(title.height).toBeLessThan(30);
});

test("remembers how it's arranged", async ({ page }) => {
  await open(page, [make(1, "Zebra"), make(2, "Apple")]);
  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "None" }).click();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(row(page, "Zebra")).toBeVisible();
  expect(await groupLabels(page)).toEqual(["Chats"]);
});

test("renames, in the list and in the header", async ({ page }) => {
  await open(page, [make(1, "Old name")], `/c/${id(1)}`);
  await toList(page);
  await act(page, "Old name", "Rename");
  const name = page.getByRole("textbox", { name: "Name" });
  await expect(name).toHaveValue("Old name");
  await name.fill("  New name  ");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "New name")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "New name" })).toBeVisible();
});

test("won't save an empty name, and keeps the dialog when a save fails", async ({ page }) => {
  const state = await open(page, [make(1, "Old name")]);
  await act(page, "Old name", "Rename");
  await page.getByRole("textbox", { name: "Name" }).fill("   ");
  // Save says so on the field, and the cursor goes there.
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveAccessibleDescription("Enter a name.");
  await expect(page.getByRole("textbox", { name: "Name" })).toBeFocused();

  state.failNext = true;
  await page.getByRole("textbox", { name: "Name" }).fill("New");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("The server couldn't do that.");
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("New");
});

test("sets a project, offers it for the next one, groups and filters by it", async ({ page }) => {
  await open(page, [make(1, "First"), make(2, "Second")]);
  await act(page, "First", "Project");
  await page.getByRole("textbox", { name: "Project" }).fill("warpcore");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "First")).toContainText("warpcore");

  await act(page, "Second", "Project");
  // The recent projects, as single-choice chips: picking one fills the field.
  await page.getByRole("radio", { name: "warpcore" }).click();
  await expect(page.getByRole("textbox", { name: "Project" })).toHaveValue("warpcore");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "Second")).toContainText("warpcore");

  await act(page, "Second", "Project");
  await page.getByRole("textbox", { name: "Project" }).fill("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(row(page, "Second")).not.toContainText("warpcore");

  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "Project", exact: true }).click();
  await expect.poll(() => groupLabels(page)).toEqual(["warpcore", "No project"]);
  // Picking one closes the menu.
  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "warpcore" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => titles(page)).toEqual(["First"]);

  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect.poll(() => titles(page)).toEqual(["First", "Second"]);
});

test("pins to the top, and unpins", async ({ page }) => {
  await open(page, [make(1, "Newer"), make(50, "Older")]);
  await act(page, "Older", "Pin");
  await expect.poll(() => groupLabels(page)).toEqual(["Pinned", "Today"]);
  expect(await titles(page)).toEqual(["Older", "Newer"]);
  await act(page, "Older", "Unpin");
  await expect.poll(() => titles(page)).toEqual(["Newer", "Older"]);
});

test("archives out of the list, shows archived ones when asked, and brings them back", async ({ page }) => {
  await open(page, [make(1, "Keep"), make(2, "Tuck away")]);
  await act(page, "Tuck away", "Archive");
  await expect(row(page, "Tuck away")).toHaveCount(0);

  await viewMenu(page).click();
  await page.getByRole("menuitemcheckbox", { name: "Archived only" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => titles(page)).toEqual(["Tuck away"]);

  await act(page, "Tuck away", "Unarchive");
  await expect(list(page)).toContainText("Nothing here with these options");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect.poll(() => titles(page)).toEqual(["Keep", "Tuck away"]);
});

for (const [size, width, height] of [
  ["laptop", 1440, 900],
  ["iPad portrait", 820, 1180],
] as const)
test.describe(`the chat list as its own screen, ${size}`, () => {
  test.use({ viewport: { width, height } });

  test("archiving the open chat from /chats stays on the list (Warpcore 17)", async ({ page }) => {
    await open(page, [make(1, "Open"), make(2, "Other")], `/c/${id(1)}`);
    await expect(page.getByText("What's next?")).toHaveCount(0);
    // To the list, inside the app, with the chat still open behind it.
    await page.evaluate(() => {
      window.history.pushState({ pushed: 1 }, "", "/chats");
      window.dispatchEvent(new Event("warpcore:route"));
    });
    await expect(page).toHaveURL(/\/chats$/);
    await act(page, "Open", "Archive");
    await expect(row(page, "Open")).toHaveCount(0);
    // The person is working in the list: it stays, and the chat behind it is a new one.
    await expect(page).toHaveURL(/\/chats$/);
    await expect(row(page, "Other")).toBeVisible();
    // Back doesn't reopen the archived chat as if it were live: a new chat takes its place.
    await page.goBack();
    await expect(page).toHaveURL(/\/new$/);
    await expect(page.getByRole("heading", { name: "What's next?" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Open" })).toHaveCount(0);
  });
});

test("Undo pins again what was unpinned", async ({ page }) => {
  await open(page, [make(1, "Newer"), make(50, "Older")]);
  await act(page, "Older", "Pin");
  await expect.poll(() => groupLabels(page)).toEqual(["Pinned", "Today"]);
  await act(page, "Older", "Unpin");
  await expect.poll(() => titles(page)).toEqual(["Newer", "Older"]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => groupLabels(page)).toEqual(["Pinned", "Today"]);
});

test("asks before deleting, then it's gone", async ({ page }) => {
  await open(page, [make(1, "Doomed")], `/c/${id(1)}`);
  await toList(page);
  await act(page, "Doomed", "Delete");
  await expect(page.getByRole("dialog", { name: "Delete this chat?" })).toContainText("Doomed and all its messages will be gone for good.");
  // Focus starts on Cancel, so Enter never deletes by accident.
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, "Doomed")).toBeVisible();

  await act(page, "Doomed", "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(row(page, "Doomed")).toHaveCount(0);
  // The open chat is gone, so a new one takes its place.
  await expect(page).toHaveURL(/\/new$/);
});

test("says when deleting a chat takes canvases and notes with it", async ({ page }) => {
  const state = await open(page, [make(1, "With a canvas")]);
  state.canvases = [
    { id: id(80), sessionId: id(1), kind: "canvas", title: "Plan", createdAt: hoursAgo(1), updatedAt: hoursAgo(1) },
    { id: id(81), sessionId: id(1), kind: "note", title: "One", createdAt: hoursAgo(1), updatedAt: hoursAgo(1) },
    { id: id(82), sessionId: id(1), kind: "note", title: "Two", createdAt: hoursAgo(1), updatedAt: hoursAgo(1) },
  ];
  await act(page, "With a canvas", "Delete");
  await expect(page.getByRole("dialog")).toContainText("With a canvas, all its messages, and its 1 canvas and 2 notes will be gone for good.");
});

test("says when a conversation it has open was deleted elsewhere", async ({ page }) => {
  const state = await open(page, [make(1, "Here")], `/c/${id(1)}`);
  state.rows = [];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page).toHaveURL(/\/new$/);
  await expect(page.getByText("That conversation isn't here any more.")).toBeVisible();
});

test("doesn't treat an older conversation coming to the top as news", async ({ page }) => {
  const state = await open(page, [make(1, "Newest"), make(2, "Older"), make(3, "Reading")], `/c/${id(3)}`);
  state.rows = state.rows.slice(1);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(row(page, "Newest")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/c/${id(3)}$`));
  await expect(page.getByText(/New activity/)).toHaveCount(0);
});

test("shows what's running and what failed", async ({ page }) => {
  await open(page, [make(1, "Busy", { replyState: "running" }), make(2, "Broken", { replyState: "failed" }), make(3, "Fine")]);
  await expect(row(page, "Busy")).toContainText("Running");
  await expect(row(page, "Broken")).toContainText("Failed");
  await expect(row(page, "Fine")).not.toContainText(/Running|Failed/);
});

test("starts with everything read, then marks what's new until it's opened", async ({ page }) => {
  const state = await open(page, [make(1, "Quiet"), make(2, "Talkative")]);
  await expect(row(page, "Talkative")).toBeVisible();
  await expect(row(page, "Talkative")).not.toContainText("Unread");

  state.rows.find((s) => s.title === "Talkative")!.lastSeq = 5;
  // The filter's refresh is what's being tested, so `updatedAt` stays put and nothing navigates.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(row(page, "Talkative")).toContainText("Unread");
  await expect(row(page, "Quiet")).not.toContainText("Unread");

  await row(page, "Talkative").getByRole("link", { name: /Talkative/ }).click();
  await expect(page.getByRole("heading", { name: "Talkative" })).toBeVisible();
  await toList(page);
  await expect(row(page, "Talkative")).not.toContainText("Unread");

  await page.reload();
  await expect(row(page, "Talkative")).toBeVisible();
  await expect(row(page, "Talkative")).not.toContainText("Unread");
});

// Finding a chat by its words is Search's job now: those tests are in search.e2e.ts.

test("a new work chat is created as work, with cloud aliases off the choices", async ({ page }) => {
  const state = await open(page, [make(1, "Earlier")], "/new");
  const menu = page.locator("[data-model-picker]");
  const rows = page.getByRole("list", { name: "Model" });
  await menu.click();
  await rows.getByRole("button", { name: "Strongest", exact: true }).click();
  await expect(menu).toHaveText("Strongest");

  const work = page.getByRole("button", { name: "Work", exact: true });
  await work.click();
  await expect(work).toHaveAttribute("aria-pressed", "true");
  // Strongest is a cloud model: it leaves the choices, and Auto takes its place.
  await expect(menu).toHaveText("Auto · General");
  await menu.click();
  await expect(rows.getByRole("button", { name: "Strongest", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("textbox", { name: "Message" }).fill("Something for the office");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => state.created).toEqual([{ title: "Something for the office", partition: "work" }]);
  // Set once, when it starts: the chat's head says Work from then on.
  await expect(page.getByRole("button", { name: "Work", exact: true })).toHaveCount(0);
});

test("offers the work filter only once there's a work chat", async ({ page }) => {
  await open(page, [make(1, "Mine")]);
  await viewMenu(page).click();
  await expect(page.getByRole("menuitemradio", { name: "Work" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await open(page, [make(1, "Mine"), make(2, "Job", { partition: "work" })]);
  await expect(row(page, "Job")).toContainText("Work");
  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "Work" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => titles(page)).toEqual(["Job"]);
});

test("the head carries no count; at the server's cap a foot line says so", async ({ page }) => {
  await open(page, [make(1, "One"), make(2, "Two")]);
  const column = page.getByRole("region", { name: "Chats" });
  await expect(column.getByRole("heading", { name: "Chats" })).toBeVisible();
  await expect(column.locator('[data-slot="page-head-count"]')).toHaveCount(0);
  await expect(column).not.toContainText("Showing the newest");

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await open(page, Array.from({ length: 100 }, (_, n) => make(n + 1, `Chat ${n + 1}`)));
  await expect(column.getByText("Showing the newest 100. Search finds older ones.")).toBeAttached();
});

test("says what a filter narrows to, marks View options, and Clear takes it off", async ({ page }) => {
  await open(page, [make(1, "Mine"), make(2, "Job", { partition: "work", projectTag: "Lockdown" })]);
  await expect(viewMenu(page)).toHaveAccessibleName("View options");
  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "Work" }).click();
  await viewMenu(page).click();
  await page.getByRole("menuitemradio", { name: "Lockdown" }).click();
  await page.keyboard.press("Escape");
  await expect(viewMenu(page)).toHaveAccessibleName("View options, filtered");
  await expect(page.getByText("Work · Lockdown", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(viewMenu(page)).toHaveAccessibleName("View options");
  await expect.poll(() => titles(page)).toEqual(["Mine", "Job"]);
});

test("with no chats, says so, and offers New chat", async ({ page }) => {
  await open(page, []);
  await expect(list(page)).toContainText("No chats yet");
  // Every empty state leads on with one action (visual QA, 2026-11-29).
  await expect(list(page).getByRole("button")).toHaveText(["New chat"]);
});

test("a failed archive says why under the head, in the server's words", async ({ page }) => {
  const state = await open(page, [make(1, "Stays")]);
  state.failNext = true;
  await act(page, "Stays", "Archive");
  await expect(page.getByRole("region", { name: "Chats" }).getByRole("alert")).toHaveText("The server couldn't do that.");
  await expect(row(page, "Stays")).toBeVisible();
});

test("closing Rename with a changed name asks first; Cancel just closes", async ({ page }) => {
  await open(page, [make(1, "Kept")]);
  await act(page, "Kept", "Rename");
  await page.getByRole("textbox", { name: "Name" }).fill("Half typed");
  await page.keyboard.press("Escape");
  const ask = page.getByRole("dialog", { name: "Discard changes?" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Half typed");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveCount(0);
  await expect(row(page, "Kept")).toBeVisible();
});

test("a failed delete keeps the question open and says why", async ({ page }) => {
  const state = await open(page, [make(1, "Sticky")]);
  await act(page, "Sticky", "Delete");
  state.failNext = true;
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog", { name: "Delete this chat?" }).getByRole("alert")).toHaveText("The server couldn't do that.");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, "Sticky")).toBeVisible();
});

/** On a phone the list is the pushed `/chats` screen, reached from the chat head's Chat sheet: All chats (Warpcore U-06, U-07). */

/**
 * A finger dragged across a row: `to` is how far, as a share of the row's width (negative is to the left).
 * Real touch events, so the browser makes touch pointers of them, as a phone does (a mouse would drag the link).
 */
async function swipe(page: Page, name: string, to: number) {
  const box = (await row(page, name).boundingBox())!;
  const y = Math.round(box.y + box.height / 2);
  // Clear of the screen's left edge (the system's back gesture), and kept on screen.
  const from = to < 0 ? box.x + box.width - 40 : box.x + 40;
  const cdp = await page.context().newCDPSession(page);
  const at = (x: number) => [{ x: Math.round(x), y }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
  for (let step = 1; step <= 12; step += 1) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + (to * box.width * step) / 12) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the list is a tab: the tab bar stays, with Search and New chat in its head, and a pull checks again", async ({ page }) => {
    const state = await open(page, [make(1, "On the go")], `/c/${id(1)}`);
    await showChatsOnPhone(page);
    await expect(page.getByRole("heading", { name: /^Chats/ })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Chats" })).toBeVisible();
    // Search and New (page review, Chats on a phone): the view menu stays on wider screens.
    await expect(page.getByRole("button", { name: "Search chats" })).toBeVisible();
    await expect(viewMenu(page)).toHaveCount(0);
    // At most two icons in a phone head (page review, 2026-11-28): pulling the list asks for it again.
    await expect(page.getByRole("button", { name: "Check again" })).toHaveCount(0);
    state.rows.push(make(3, "Arrived"));
    await pullToRefresh(page);
    await expect(row(page, "Arrived")).toBeVisible();
    await page.getByRole("button", { name: "New chat" }).click();
    await expect(page).toHaveURL("/new");
  });

  test("the chips show all, unread or archived chats (coverage canvas, Chats list)", async ({ page }) => {
    await open(page, [make(1, "Kept"), { ...make(2, "Put away"), archivedAt: new Date(now()).toISOString() }]);
    await showChatsOnPhone(page);
    const chips = page.getByRole("radiogroup", { name: "Show" });
    await expect(chips.getByRole("radio", { name: /^All/ })).toBeChecked();
    await expect(row(page, "Kept")).toBeVisible();
    await chips.getByRole("radio", { name: /^Archived/ }).click();
    await expect(row(page, "Put away")).toBeVisible();
    await expect(row(page, "Kept")).toHaveCount(0);
    await chips.getByRole("radio", { name: /^Unread/ }).click();
    await expect(page.getByText("Nothing unread")).toBeVisible();
    await chips.getByRole("radio", { name: /^All/ }).click();
    await expect(row(page, "Kept")).toBeVisible();
  });

  test("Search in the head opens Search on its Chats chip", async ({ page }) => {
    await open(page, [make(1, "Mine")]);
    await showChatsOnPhone(page);
    await page.getByRole("button", { name: "Search chats" }).click();
    await expect(page).toHaveURL("/search?in=chats");
    await expect(page.getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name: /^Chats/ })).toBeChecked();
  });

  test("the actions work from the screen", async ({ page }) => {
    await open(page, [make(1, "On the go")]);
    await showChatsOnPhone(page);
    const actions = row(page, "On the go").getByRole("button", { name: "Conversation actions" });
    await expect(actions).toHaveCSS("opacity", "1");
    await actions.click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("Renamed on the go");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(row(page, "Renamed on the go")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveCount(0);
  });

  test("a full swipe to the left archives, and Undo brings it back", async ({ page }) => {
    await open(page, [make(1, "Keep"), make(2, "Tuck away")]);
    await showChatsOnPhone(page);
    await swipe(page, "Tuck away", -0.9);
    await expect(row(page, "Tuck away")).toHaveCount(0);
    const undo = page.locator("[data-sonner-toast]").filter({ hasText: "Archived Tuck away" }).getByRole("button", { name: "Undo" });
    await expect(undo).toBeVisible();
    // A click: a tap sent after the swipe's synthetic touches doesn't reach the toast in this browser (see the B6 hand-off).
    await undo.click();
    await expect(row(page, "Tuck away")).toBeVisible();
  });

  test("Delete is never on a swipe: the left side holds More and Archive, and a full swipe deletes nothing", async ({ page }) => {
    const state = await open(page, [make(1, "Precious")]);
    let deletes = 0;
    page.on("request", (r) => {
      if (r.method() === "DELETE") deletes += 1;
    });
    await showChatsOnPhone(page);
    // Half way: the row stays open on its tiles.
    await swipe(page, "Precious", -0.35);
    await expect(row(page, "Precious").locator('[data-slot="swipe-row-trailing"]')).toHaveText(/More.*Archive/);
    await expect(row(page, "Precious").locator('[data-slot="swipe-row-trailing"]')).not.toContainText("Delete");
    await page.keyboard.press("Escape");
    // All the way: it archives, which Undo can take back.
    await swipe(page, "Precious", -0.9);
    await expect.poll(() => state.rows.find((r) => r.title === "Precious")?.archivedAt).toBeTruthy();
    expect(deletes).toBe(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("More, from a swipe, opens the row's menu as a sheet", async ({ page }) => {
    await open(page, [make(1, "Busy one")]);
    await showChatsOnPhone(page);
    await swipe(page, "Busy one", -0.35);
    await row(page, "Busy one").locator('[data-slot="swipe-row-trailing"]').getByText("More").click();
    const sheet = page.getByRole("dialog", { name: "Busy one" });
    await expect(sheet.getByRole("button")).toContainText(["Rename", "Project", "Pin", "Archive", "Delete"]);
    await sheet.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("dialog", { name: "Delete this chat?" })).toBeVisible();
  });

  test("a swipe to the right pins, and again unpins", async ({ page }) => {
    await open(page, [make(1, "Newer"), make(50, "Older")]);
    await showChatsOnPhone(page);
    await swipe(page, "Older", 0.8);
    await expect.poll(() => groupLabels(page)).toEqual(["Pinned", "Today"]);
    expect(await titles(page)).toEqual(["Older", "Newer"]);
    await swipe(page, "Older", 0.8);
    await expect.poll(() => titles(page)).toEqual(["Newer", "Older"]);
  });
});

test.describe("accessibility", () => {
  // The same bar as a11y.e2e.ts, with what only appears once the list has data in it.
  const check = async (page: Page) => {
    await page.evaluate(() => document.fonts.ready);
    await settled(page);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.failureSummary}`).join(", ")}`)).toEqual([]);
  };

  test("the list, with status and groups", async ({ page }) => {
    await open(page, [make(1, "Busy", { replyState: "running", pinnedAt: hoursAgo(1) }), make(2, "Broken", { replyState: "failed" }), make(3, "Plain", { projectTag: "warpcore", partition: "work" })]);
    await check(page);
  });

  test("the phone's Chats screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, [make(1, "Busy", { replyState: "running", pinnedAt: hoursAgo(1) }), make(2, "Plain", { projectTag: "warpcore", partition: "work" })]);
    await showChatsOnPhone(page);
    await check(page);
  });

  test("the empty list, and a filter that matches nothing", async ({ page }) => {
    await open(page, []);
    await check(page);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await open(page, [make(1, "Plain")]);
    await viewMenu(page).click();
    await page.getByRole("menuitemcheckbox", { name: "Archived only" }).click();
    await page.keyboard.press("Escape");
    await expect(list(page)).toContainText("Nothing here with these options");
    await check(page);
  });

  test("a row's menu, the view menu and each dialog", async ({ page }) => {
    await open(page, [make(1, "Plain", { projectTag: "warpcore" }), make(2, "Other", { projectTag: "legion" })]);
    await row(page, "Plain").hover();
    await row(page, "Plain").getByRole("button", { name: "Conversation actions" }).click();
    // Open first: a check that starts before the menu does reads it half faded in.
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
    await check(page);
    await page.keyboard.press("Escape");

    await viewMenu(page).click();
    await expect(page.getByRole("menuitemcheckbox", { name: "Archived only" })).toBeVisible();
    await check(page);
    await page.keyboard.press("Escape");

    for (const action of ["Rename", "Project", "Delete"]) {
      await act(page, "Plain", action);
      await expect(page.getByRole("dialog")).toBeVisible();
      await check(page);
      await page.getByRole("button", { name: "Cancel" }).click();
    }
  });
});

/**
 * A conversation whose task waits on the person, marked in the list. From e2e/tasks.e2e.ts, with the stand-in it ran
 * against: in this describe, open() is that file's, whose task the test moves along by hand.
 */
test.describe("a task that needs you", () => {
  const SESSION = "11111111-1111-4111-8111-111111111111";
  const OTHER = "33333333-3333-4333-8333-333333333333";
  const TASK = "22222222-2222-4222-8222-222222222222";
  const EPOCH = new Date(0).toISOString();

  type Fake = { task: Record<string, unknown> | null; trace: { seq: number; at: string; event: Record<string, unknown> }[] };

  const baseTask = (over: Record<string, unknown> = {}) => ({
    id: TASK,
    sessionId: SESSION,
    sessionTitle: "Repo work",
    title: "Say hello",
    instructions: "Say hello\n- add hello.txt\n- tidy the README",
    plan: ["add hello.txt", "tidy the README"],
    state: "planned",
    stopping: false,
    progress: null,
    stepsDone: 0,
    alias: "coding",
    projectId: "33333333-3333-4333-8333-333333333333",
    engine: "claude-code",
    spendCapUsd: 2,
    spentUsd: null,
    repo: { remote: "https://github.com/snds/hello.git", baseRef: "main" },
    projectTag: "warpcore",
    waiting: null,
    outcome: null,
    resolution: null,
    resultUrl: null,
    context: { state: "attached", skills: ["readme", "voice"], files: [{ path: "03-skills/readme/SKILL.md", tokens: 840 }, { path: "02-shared-references/voice-and-tone.md", tokens: 2400 }], tokens: 3240, left: [] },
    elapsedMs: null,
    createdAt: EPOCH,
    updatedAt: EPOCH,
    ...over,
  });

  const session = (id: string, title: string, needsYou: boolean) => ({ id, title, projectTag: "warpcore", partition: "personal", lastSeq: 0, createdAt: EPOCH, updatedAt: EPOCH, needsYou });

  async function open(page: Page, path: string, fake: Fake) {
    const view = () => (fake.task ? [fake.task] : []);
    await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
    await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
    await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
    await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
    await page.route(/\/api\/sessions(\?.*)?$/, (r) =>
      r.fulfill({ json: { sessions: [session(SESSION, "Repo work", fake.task?.state === "needs_you"), session(OTHER, "Something else", false)] } }),
    );
    await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => {
      const id = r.request().url().split("/sessions/")[1]!.slice(0, 36);
      return r.fulfill({ json: { session: session(id, id === SESSION ? "Repo work" : "Something else", false) } });
    });
    await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: [] } }));
    await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
    await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => r.fulfill({ json: { docs: [] } }));
    await page.route(/\/api\/tasks(\?.*)?$/, (r) => {
      const url = new URL(r.request().url());
      const state = url.searchParams.get("state");
      const sessionId = url.searchParams.get("sessionId");
      return r.fulfill({ json: { tasks: view().filter((t) => (!state || t.state === state) && (!sessionId || t.sessionId === sessionId)), available: true } });
    });
    await page.route(/\/api\/tasks\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { task: fake.task, trace: fake.trace } }));
    await page.goto(path);
  }

  /** What the run would do next, as the server would report it on the next look. */
  function askQuestion(fake: Fake) {
    fake.trace.push({ seq: fake.trace.length + 1, at: EPOCH, event: { type: "needs_input", step: 0, question: "Can I install vitest?" } });
    fake.task = { ...fake.task!, state: "needs_you", progress: null, waiting: { kind: "question", question: "Can I install vitest?", permission: true, expiresInMs: 29 * 60_000 }, updatedAt: new Date().toISOString() };
  }

  const newFake = (task: Record<string, unknown> | null = null): Fake => ({ task, trace: [] });

  test("the conversation row says it needs you", async ({ page }) => {
    const fake = newFake();
    await open(page, "/chats", fake);
    fake.task = baseTask();
    askQuestion(fake);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const row = list(page).getByRole("listitem").filter({ hasText: "Repo work" });
    // On the list's own screen there's room for the status in words (Warpcore 18).
    await expect(row).toContainText("Needs you", { timeout: 20_000 });
    await expect(row.locator("[data-slot=list-row-status]")).toHaveCount(1);
  });
});
