import { expect, type Page } from "@playwright/test";
import { TaskView } from "@warpcore/contracts";
import { composer, conversation, type At, type Scene } from "../support/scene";
import { syncServer } from "../support/sync";
import { DOC } from "../world/docs";
import { CANVAS_LINES } from "./docs";
import { TASK, TASKS_NOT_WAITING } from "../world/tasks";
import { NOW, SESSION, WORLD } from "../world";
import { PAGE_WRITING, PAGE_WRITTEN_SO_FAR, FIVE_CHOICES, NO_MODELS, LONG_CHAT, RUNNING_HERE, UNANSWERED, WRITING, WRITING_ROUTE, WRITTEN_SO_FAR, ASKED_NOW, SESSIONS } from "../world/chat";

/**
 * The list is pinned on a desktop. On a phone it's the pushed `/chats` screen, reached from the Chat sheet's All chats;
 * at medium width the same screen, from the head's Show chats (Warpcore U-06).
 */
async function chatList(page: Page, at: At) {
  if (phoneLike(at)) {
    await chatMenu(page);
    await page.locator("[data-chat-sheet]").getByRole("link", { name: "All chats" }).click();
  } else if (at.narrow) await page.getByRole("button", { name: "Show chats" }).click();
  await expect(page.getByRole("navigation", { name: "Chats" })).toBeVisible();
}

/** A phone is a touch screen: rows swipe, and their overflow button always shows. The harness's phone has a mouse, so say so here. */
async function asTouch(page: Page, at: At) {
  if (!phoneLike(at)) return;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
}

/** A chat's row in the list. */
const chatRow = (page: Page, title: string) => page.getByRole("navigation", { name: "Chats" }).getByRole("listitem").filter({ hasText: title });

/** A row's menu, from its overflow button (on hover with a mouse, always on touch), then one of its actions. */
async function rowAction(page: Page, title: string, action: string) {
  await chatRow(page, title).hover();
  await chatRow(page, title).getByRole("button", { name: "Conversation actions" }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

/** A finger part way across a row to the left, so it rests open on its tiles (Warpcore U-06). */
async function swipeOpen(page: Page, title: string) {
  const box = (await chatRow(page, title).boundingBox())!;
  const y = Math.round(box.y + box.height / 2);
  const from = box.x + box.width - 40;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: Math.round(from), y }] });
  for (let step = 1; step <= 10; step += 1) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: Math.round(from - (box.width * 0.4 * step) / 10), y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** The phone's frame: the chat head is the Chat menu, and the context a sheet from its rows. */
const phoneLike = (at: At) => at.size.name === "phone" || at.size.name === "short";

/** The phone's chat head opens the Chat sheet (Warpcore U-07). */
async function chatMenu(page: Page) {
  await page.getByRole("button", { name: /Chat menu$/ }).click();
  await expect(page.locator("[data-chat-sheet]").getByRole("list", { name: "This chat" })).toBeVisible();
}

/** The context panel's state and tab, as the device keeps them, before the page loads (Warpcore U-09). */
async function keepContext(page: Page, state: "open" | "rail" | "hidden", tab = "tasks", listHidden = false) {
  await page.addInitScript(
    ([s, t, hidden]) => {
      localStorage.setItem("warpcore.context", s as string);
      localStorage.setItem("warpcore.contextTab", t as string);
      if (hidden) localStorage.setItem("warpcore.listCollapsed", "1");
    },
    [state, tab, listHidden] as const,
  );
}

/**
 * Beside the chat on a desktop; at medium width, the side sheet the head's Show context opens; on a phone, the
 * context sheet the Chat sheet's row for that tab opens (chat workspace M2).
 */
async function contextOn(page: Page, at: At, sessionId: string, tab: string, shows: string) {
  await keepContext(page, "open", tab);
  await conversation(page, sessionId);
  if (phoneLike(at)) {
    await chatMenu(page);
    await page.locator(`[data-chat-sheet] [data-row="${tab}"]`).getByRole("button").click();
  } else if (at.narrow) await page.getByRole("button", { name: /^Show context/ }).click();
  const panel = at.narrow ? page.locator("[data-context-sheet]") : page.getByRole("complementary", { name: "Context" });
  await expect(panel.getByText(shows).first()).toBeVisible();
}

/** Nothing waits on the person, and a task of the OPAQUE chat runs: the context strip is the phone's one strip (chat workspace M1). */
const QUIET_RUNNING = { tasks: [...WORLD.tasks.filter((t) => t.state !== "needs_you"), RUNNING_HERE] };

/** The OPAQUE chat with a task of its own running, as chat workspace 01 draws it. */
const RUNNING = { tasks: [...WORLD.tasks, RUNNING_HERE] };

/** Nothing waits on the person: the shell's strip stays away, so the screen is the slice's own (U-04 strips are after-merge). */
const QUIET = { tasks: TASKS_NOT_WAITING };

/** The page chat's reply as a card, opened: beside the chat, the whole column at medium width, a pushed screen on a phone (U-10). */
async function openPage(page: Page) {
  await conversation(page, SESSION.page);
  await page.locator('[data-opens="page:2.1"]').getByRole("link").click();
  await expect(page.getByRole("radio", { name: "Page", exact: true })).toBeChecked();
  await expect(page.frameLocator('[data-testid="artifact-frame"]').getByRole("heading", { name: "Login flow" })).toBeVisible({ timeout: 15_000 });
  // The frame's skeleton gives way once the page has said how tall it is.
  await expect(page.getByRole("status", { name: "Loading the page" })).toHaveCount(0);
}

/** The page chat with a second reply being written, its page half there. */
async function pageWriting(page: Page) {
  await page.route(`**/api/sessions/${SESSION.page}/replies/${PAGE_WRITING.id}/events*`, (r) =>
    r.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: `retry: 600000\n\n` + [WRITING_ROUTE, { type: "token", text: PAGE_WRITTEN_SO_FAR }].map((e, n) => `id: ${n + 1}\ndata: ${JSON.stringify(e)}\n\n`).join(""),
    }),
  );
  await conversation(page, SESSION.page);
  await expect(page.locator('[data-opens="page:3.1"]')).toContainText("HTML // writing");
}

/** Chat: a new chat, the model picker, a conversation, the chats list, the chat workspace, and a page in a reply. */
export const scenes: Scene[] = [
  {
    name: "new-conversation",
    area: "chat",
    screen: "new",
    kind: "drawn",
    frames: ["37:110", "38:3108"],
    sizes: ["phone", "desktop", "medium", "short"],
    world: QUIET,
    draw: async (page) => {
      await page.goto("/new");
      await expect(composer(page)).toBeVisible();
      await expect(page.getByRole("radiogroup", { name: "Who answers" })).toBeVisible();
    },
  },
  {
    name: "alias-picker",
    area: "chat",
    screen: "model-picker",
    kind: "drawn",
    // Mobile 03's sheet, and chat workspace 07's popover above the chip, built as the model picker.
    frames: ["37:178", "45:4250"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page, at) => {
      await conversation(page, SESSION.opaque);
      // A phone's chat has no chips row: Who answers is the head's Chat sheet's first row (U-07).
      if (phoneLike(at)) {
        await chatMenu(page);
        await page.locator('[data-chat-sheet] [data-row="who-answers"]').getByRole("button").click();
      } else await page.locator("[data-model-picker]").click();
      // It opens on the chosen row.
      await expect(page.getByRole("list", { name: "Who answers" }).getByRole("button", { name: "Auto" })).toBeFocused();
    },
  },
  {
    name: "chat--new-typing",
    area: "chat",
    screen: "new-typing",
    kind: "drawn",
    frames: ["37:110", "38:3108"],
    sizes: ["phone", "desktop", "medium", "short"],
    world: QUIET,
    draw: async (page) => {
      await page.goto("/new");
      await composer(page).fill("Why does vault/login.ts still send a password hash?");
      await expect(page.getByRole("radio", { name: "Auto // Coding" })).toBeChecked();
    },
  },
  {
    name: "chat--new-work",
    area: "chat",
    screen: "new-work",
    kind: "undrawn",
    brief: "U-08",
    frames: ["37:110", "38:3108"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page) => {
      await page.goto("/new");
      await page.getByRole("button", { name: "Work", exact: true }).click();
      await expect(page.getByRole("button", { name: "Work", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("radio", { name: "Strongest" })).toHaveCount(0);
    },
  },
  {
    name: "chat--new-trigger",
    area: "chat",
    screen: "new-trigger",
    kind: "undrawn",
    brief: "U-08",
    frames: ["37:110", "38:3108"],
    sizes: ["phone", "desktop", "medium"],
    world: { ...QUIET, aliases: FIVE_CHOICES },
    draw: async (page) => {
      await page.goto("/new");
      await expect(page.locator("[data-model-picker]")).toHaveText("Auto // General");
    },
  },
  {
    name: "chat--model-picker-new",
    area: "chat",
    screen: "model-picker-new",
    kind: "undrawn",
    brief: "U-08",
    frames: ["37:178", "45:4250"],
    sizes: ["phone", "desktop", "medium"],
    world: { ...QUIET, aliases: FIVE_CHOICES },
    draw: async (page) => {
      await page.goto("/new");
      await page.locator("[data-model-picker]").click();
      await expect(page.getByRole("list", { name: "Who answers" }).getByRole("button", { name: "Vision" })).toBeVisible();
    },
  },
  {
    name: "chat--composer-waiting",
    area: "chat",
    screen: "composer-waiting",
    kind: "undrawn",
    brief: "U-08",
    frames: ["37:45", "45:2087"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page) => {
      await conversation(page, SESSION.drift);
      // The stand-in answers through `page.route` even offline, and any answer tells the app it's back: so nothing does.
      await page.route("**/api/**", (r) => r.abort("internetdisconnected"));
      await page.context().setOffline(true);
      // The app has seen it: Send now waits rather than trying.
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      await composer(page).fill("Rerun the drift check on the new baseline when you can.");
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByRole("button", { name: "Waiting to send. Cancel" })).toBeVisible();
      await expect(page.getByText("Sends when you're back online.")).toBeVisible();
    },
  },
  {
    name: "chat--no-model",
    area: "chat",
    screen: "no-model",
    kind: "undrawn",
    brief: "U-26",
    frames: ["37:110", "38:3108"],
    sizes: ["phone", "desktop", "medium"],
    world: { ...QUIET, aliases: NO_MODELS },
    draw: async (page) => {
      // Not now was chosen on the first run's step, on this device.
      await page.addInitScript(() => localStorage.setItem("warpcore.firstRun", "not-now"));
      await page.goto("/new");
      await expect(page.getByText("Connect a model.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Connect" }).first()).toBeVisible();
    },
  },
  {
    name: "chat--no-model-viewer",
    area: "chat",
    screen: "no-model-viewer",
    kind: "undrawn",
    brief: "U-26",
    frames: ["37:110", "38:3108"],
    sizes: ["phone", "desktop", "medium"],
    world: { ...QUIET, aliases: NO_MODELS, providers: { ...WORLD.providers, canEdit: false } },
    draw: async (page) => {
      await page.goto("/new");
      await expect(page.getByText("Ask an owner to connect one.")).toBeVisible();
    },
  },
  {
    name: "conversation",
    area: "chat",
    screen: "conversation",
    kind: "drawn",
    frames: ["37:45", "38:2857", "45:2087", "45:3928"],
    sizes: ["phone", "desktop", "medium", "short"],
    world: QUIET,
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      await expect(page.getByText("They keep the old record")).toBeVisible();
    },
  },
  {
    name: "conversation-list",
    area: "chat",
    screen: "chats-column",
    kind: "undrawn",
    brief: "U-06",
    // The list column of Desktop 07 and Chat workspace 01 (B1 owns the frames, B6 builds the column).
    frames: ["38:2857", "45:2087"],
    sizes: ["desktop"],
    world: QUIET,
    draw: async (page, at) => {
      await conversation(page, SESSION.opaque);
      await chatList(page, at);
      await expect(page.getByRole("navigation", { name: "Chats" }).getByText("How do tides work?")).toBeVisible();
    },
  },
  {
    name: "chat--chats-phone",
    area: "chat",
    screen: "chats-phone",
    kind: "undrawn",
    brief: "U-06",
    frames: [],
    // The pushed `/chats` screen: a phone, and medium width (builders only).
    sizes: ["phone", "medium"],
    world: QUIET,
    draw: async (page, at) => {
      await asTouch(page, at);
      await conversation(page, SESSION.opaque);
      await chatList(page, at);
      await expect(page).toHaveURL(/\/chats$/);
      await expect(page.getByRole("navigation", { name: "Chats" }).getByText("How do tides work?")).toBeVisible();
    },
  },
  {
    name: "chat--chats-view-options",
    area: "chat",
    screen: "chats-view-options",
    kind: "undrawn",
    brief: "U-06",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page, at) => {
      await asTouch(page, at);
      await conversation(page, SESSION.opaque);
      await chatList(page, at);
      await page.getByRole("button", { name: /^View options/ }).click();
      await expect(page.getByText("Archived only")).toBeVisible();
    },
  },
  {
    name: "chat--chats-rename",
    area: "chat",
    screen: "chats-rename",
    kind: "undrawn",
    brief: "U-06",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page, at) => {
      await asTouch(page, at);
      await conversation(page, SESSION.opaque);
      await chatList(page, at);
      await rowAction(page, "Baseline drift check", "Rename");
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Baseline drift check");
    },
  },
  {
    name: "chat--chats-project",
    area: "chat",
    screen: "chats-project",
    kind: "undrawn",
    brief: "U-06",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page, at) => {
      await asTouch(page, at);
      await conversation(page, SESSION.opaque);
      await chatList(page, at);
      await rowAction(page, "Baseline drift check", "Project");
      await expect(page.getByRole("radiogroup", { name: "Your projects" })).toBeVisible();
    },
  },
  {
    name: "chat--chats-delete",
    area: "chat",
    screen: "chats-delete",
    kind: "undrawn",
    brief: "U-06",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page, at) => {
      await asTouch(page, at);
      await conversation(page, SESSION.opaque);
      await chatList(page, at);
      await rowAction(page, "OPAQUE login", "Delete");
      // The docs it made are counted from its own list before the question settles.
      await expect(page.getByRole("dialog", { name: "Delete this chat?" })).toContainText(/its \d+ canvas/);
      await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
    },
  },
  {
    name: "chat--chats-empty",
    area: "chat",
    screen: "chats-empty",
    kind: "undrawn",
    brief: "U-06",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    world: { sessions: [], messages: {}, ...QUIET },
    draw: async (page, at) => {
      await asTouch(page, at);
      if (phoneLike(at) || at.narrow) await page.goto("/chats");
      else await page.goto("/new");
      await expect(page.getByRole("navigation", { name: "Chats" })).toContainText("No chats yet.");
    },
  },
  {
    name: "chat--chats-swipe",
    area: "chat",
    screen: "chats-swipe",
    kind: "undrawn",
    brief: "U-06",
    frames: [],
    // A touch screen's gesture.
    sizes: ["phone"],
    world: QUIET,
    draw: async (page, at) => {
      await asTouch(page, at);
      await conversation(page, SESSION.opaque);
      await chatList(page, at);
      await swipeOpen(page, "Baseline drift check");
      await expect(chatRow(page, "Baseline drift check").locator('[data-slot="swipe-row"]')).toHaveAttribute("data-open", "trailing");
    },
  },
  {
    name: "conversation-panel",
    area: "chat",
    screen: "panel-tasks",
    kind: "drawn",
    frames: ["45:2087", "47:3311"],
    sizes: ["phone", "desktop", "medium"],
    // It mounts lane A's TaskNeedsYouBlock, which lane A rebuilds.
    sean: "after-merge",
    world: RUNNING,
    draw: (page, at) => contextOn(page, at, SESSION.opaque, "tasks", "Run the full test suite"),
  },
  {
    name: "chat--workspace",
    area: "chat",
    screen: "workspace",
    kind: "drawn",
    // Desktop 07, built as the chat workspace: the list, the chat, and its panel open on Tasks.
    frames: ["38:2857", "45:2087"],
    sizes: ["phone", "desktop", "medium"],
    sean: "after-merge",
    draw: (page, at) => contextOn(page, at, SESSION.opaque, "tasks", "Write the rollback steps"),
  },
  {
    name: "chat--rail",
    area: "chat",
    screen: "rail",
    kind: "drawn",
    frames: ["45:3584"],
    // The rail is the expanded width's; narrower, the panel is a sheet.
    sizes: ["desktop"],
    world: QUIET_RUNNING,
    draw: async (page) => {
      await keepContext(page, "rail");
      await conversation(page, SESSION.opaque);
      await expect(page.locator('[data-slot="context-panel"][data-state="rail"]')).toBeVisible();
      await expect(page.getByRole("button", { name: "Hide context" })).toBeVisible();
    },
  },
  {
    name: "chat--focus",
    area: "chat",
    screen: "focus",
    kind: "drawn",
    frames: ["45:3928"],
    sizes: ["desktop", "medium"],
    world: QUIET_RUNNING,
    draw: async (page) => {
      await keepContext(page, "hidden", "tasks", true);
      await conversation(page, SESSION.opaque);
      await expect(page.getByRole("button", { name: /^Show context/ })).toBeVisible();
      await expect(page.getByRole("button", { name: "Show chats" })).toBeVisible();
    },
  },
  {
    name: "chat--panel-tasks-empty",
    area: "chat",
    screen: "panel-tasks-empty",
    kind: "undrawn",
    brief: "U-09",
    frames: ["45:2087"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: (page, at) => contextOn(page, at, SESSION.tides, "tasks", "No tasks in this chat."),
  },
  {
    name: "chat--panel-files",
    area: "chat",
    screen: "panel-files",
    kind: "undrawn",
    brief: "U-09",
    frames: ["45:2087"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page, at) => {
      await contextOn(page, at, SESSION.opaque, "files", "Read by tasks");
      await expect(page.getByText("docs/rollback.md").first()).toBeVisible();
    },
  },
  {
    name: "chat--panel-files-empty",
    area: "chat",
    screen: "panel-files-empty",
    kind: "undrawn",
    brief: "U-09",
    frames: ["45:2087"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: (page, at) => contextOn(page, at, SESSION.tides, "files", "No files yet."),
  },
  {
    // Today's scene name, kept so before and after pair up: the page a reply made, now opened from its card (U-10).
    name: "artifact",
    area: "chat",
    screen: "artifact",
    kind: "drawn",
    frames: ["45:4070", "47:3541"],
    draw: (page) => openPage(page),
  },
  {
    name: "chat--artifact-full-screen",
    area: "chat",
    screen: "artifact-full-screen",
    kind: "drawn",
    // Chat workspace M3, for an HTML page: the diagram-as-steps view has no data.
    frames: ["47:3541"],
    sizes: ["phone"],
    world: QUIET,
    draw: (page) => openPage(page),
  },
  {
    name: "chat--beside-page",
    area: "chat",
    screen: "beside-page",
    kind: "drawn",
    // Chat workspace 06, with a page where it draws a diagram. Sent by B6, with the list column final.
    frames: ["45:4070"],
    sizes: ["desktop", "medium"],
    world: QUIET,
    draw: (page) => openPage(page),
  },
  {
    name: "chat--beside-maximized",
    area: "chat",
    screen: "beside-maximized",
    kind: "undrawn",
    brief: "U-10",
    frames: ["45:4070"],
    sizes: ["desktop"],
    world: QUIET,
    draw: async (page) => {
      await openPage(page);
      await page.getByRole("button", { name: "Maximize" }).click();
      await expect(page.getByRole("button", { name: "Minimize" })).toBeVisible();
    },
  },
  {
    name: "chat--beside-gone",
    area: "chat",
    screen: "beside-gone",
    kind: "undrawn",
    brief: "U-10",
    frames: ["45:4070"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page) => {
      await page.goto(`/c/${SESSION.page}?beside=page:9.1`);
      await expect(page.getByRole("complementary", { name: "Artifact" })).toContainText("This isn't here any more.");
    },
  },
  {
    name: "chat--beside-page-writing",
    area: "chat",
    screen: "beside-page-writing",
    kind: "undrawn",
    brief: "U-10",
    frames: ["45:4070", "47:3541"],
    sizes: ["phone", "desktop", "medium"],
    world: { ...QUIET, activeReplies: { [SESSION.page]: PAGE_WRITING } },
    draw: async (page) => {
      await pageWriting(page);
      await page.locator('[data-opens="page:3.1"]').getByRole("link").click();
      await expect(page.getByRole("radio", { name: "Code" })).toBeChecked();
      await expect(page.getByText("The page runs once the reply is written.")).toBeVisible();
    },
  },
  {
    name: "chat--html-card",
    area: "chat",
    screen: "html-card",
    kind: "undrawn",
    brief: "U-10",
    frames: ["45:4070", "47:3223"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page) => {
      await conversation(page, SESSION.page);
      await expect(page.locator('[data-opens="page:2.1"]')).toContainText("HTML // 012 lines");
    },
  },
  {
    name: "chat--html-card-writing",
    area: "chat",
    screen: "html-card-writing",
    kind: "undrawn",
    brief: "U-10",
    frames: ["45:4070", "47:3223"],
    sizes: ["phone", "desktop", "medium"],
    world: { ...QUIET, activeReplies: { [SESSION.page]: PAGE_WRITING } },
    draw: (page) => pageWriting(page),
  },
  {
    name: "chat--beside-task",
    area: "chat",
    screen: "beside-task",
    kind: "undrawn",
    brief: "U-10",
    frames: ["45:4070"],
    sizes: ["desktop", "medium"],
    // Mounts lane A's TaskDetail.
    sean: "after-merge",
    draw: async (page) => {
      await page.goto(`/c/${SESSION.opaque}?beside=task:${TASK.rollback}`);
      await expect(page.getByRole("complementary", { name: "Write the rollback steps" })).toContainText("Task //");
    },
  },
  {
    name: "chat--beside-diff",
    area: "chat",
    screen: "beside-diff",
    kind: "undrawn",
    brief: "U-10",
    frames: ["45:4070", "38:1252"],
    sizes: ["desktop", "medium"],
    // Mounts lane A's TaskReview.
    sean: "after-merge",
    draw: async (page) => {
      await page.goto(`/c/${SESSION.opaque}?beside=diff:${TASK.opaque}`);
      const pane = page.getByRole("complementary", { name: "Migrate vault login to OPAQUE" });
      await expect(pane).toContainText(/Diff \/\/ \d+ files/);
      // The files have arrived, not only the pane's head (under load the picture showed an empty box).
      await expect(pane.getByRole("region", { name: "Changes" }).locator("[data-file]").first()).toBeVisible();
      // The diff beside is this task's own block: no top block for the same task (U-04).
      await expect(page.locator(`[data-slot="needs-you"][data-task="${TASK.opaque}"]`)).toHaveCount(0);
    },
  },
  {
    name: "chat--beside-canvas",
    area: "chat",
    screen: "beside-canvas",
    kind: "undrawn",
    brief: "U-10",
    frames: ["45:4070", "38:3257"],
    sizes: ["desktop", "medium"],
    // Mounts lane C's DocReader.
    sean: "after-merge",
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await page.goto(`/c/${SESSION.opaque}?beside=canvas:${DOC.migration}`);
      await expect(page.getByRole("complementary", { name: "OPAQUE login migration" })).toContainText("Canvas // edited");
      await expect(page.locator(".bn-editor")).toBeVisible();
      // A canvas's words live on the sync server: typed in, as the Docs scenes do.
      await page.locator(".bn-editor").click();
      await page.keyboard.type(CANVAS_LINES.join("\n"));
      await expect(page.locator(".bn-editor")).toContainText(CANVAS_LINES.at(-1)!);
      await page.locator(".bn-editor").blur();
    },
  },
  {
    name: "chat--reply",
    area: "chat",
    screen: "reply-writing",
    kind: "undrawn",
    brief: "U-07",
    frames: ["37:45", "45:2087"],
    sizes: ["phone", "desktop", "medium"],
    world: { ...QUIET, messages: { ...WORLD.messages, ...UNANSWERED }, activeReplies: { [SESSION.opaque]: WRITING } },
    draw: async (page) => {
      // The reply as its stream has it so far; `retry` keeps the browser from asking again while the picture is taken.
      await page.route(`**/api/sessions/${SESSION.opaque}/replies/${WRITING.id}/events*`, (r) =>
        r.fulfill({
          headers: { "content-type": "text/event-stream" },
          body: `retry: 600000\n\n` + [WRITING_ROUTE, { type: "token", text: WRITTEN_SO_FAR }].map((e, n) => `id: ${n + 1}\ndata: ${JSON.stringify(e)}\n\n`).join(""),
        }),
      );
      await conversation(page, SESSION.opaque);
      await expect(page.getByText("writing", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    },
  },
  {
    name: "chat--reply-failed",
    area: "chat",
    screen: "reply-failed",
    kind: "undrawn",
    brief: "U-07",
    frames: ["37:45"],
    sizes: ["phone", "desktop", "medium"],
    world: { ...QUIET, messages: { ...WORLD.messages, ...UNANSWERED } },
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      await expect(page.getByText(ASKED_NOW.content)).toBeVisible();
      await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    },
  },
  {
    name: "chat--not-found",
    area: "chat",
    screen: "not-found",
    kind: "undrawn",
    brief: "U-07",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page) => {
      await page.goto(`/c/${SESSION.gone}`);
      await expect(page.getByText("This chat isn't here.")).toBeVisible();
    },
  },
  {
    name: "chat--earlier",
    area: "chat",
    screen: "earlier",
    kind: "undrawn",
    brief: "U-07",
    frames: ["37:45"],
    sizes: ["phone", "desktop", "medium"],
    world: { ...QUIET, messages: { ...WORLD.messages, [SESSION.tides]: LONG_CHAT } },
    draw: async (page) => {
      // What came before is on its way, and stays on its way while the picture is taken.
      await page.route(`**/api/sessions/${SESSION.tides}/messages?before=*`, () => new Promise<void>(() => {}));
      await conversation(page, SESSION.tides);
      const list = page.getByRole("group", { name: "Messages" });
      await expect(list.getByText("Answer 50.", { exact: false })).toBeVisible();
      await list.evaluate((el) => el.scrollTo({ top: 0 }));
      await expect(page.getByRole("status").filter({ has: page.getByLabel("Loading earlier messages") })).toBeVisible();
    },
  },
  {
    name: "chat--markdown",
    area: "chat",
    screen: "markdown",
    kind: "undrawn",
    brief: "U-07",
    frames: ["37:45", "45:2087"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      // The code block and the table under it.
      const table = page.getByRole("group", { name: "Messages" }).getByRole("table");
      await table.scrollIntoViewIfNeeded();
      await expect(page.getByRole("group", { name: "ts" })).toBeVisible();
    },
  },
  {
    name: "chat--strip",
    area: "chat",
    screen: "strip-finished",
    kind: "undrawn",
    brief: "U-04",
    frames: ["45:3584"],
    sizes: ["desktop", "medium"],
    // The shell\'s strip above the composer (U-04): after-merge.
    sean: "after-merge",
    draw: async (page) => {
      // The chat's task runs, then has finished at the next look (chat workspace 04).
      let looks = 0;
      const others = WORLD.tasks.filter((t) => t.sessionId === SESSION.opaque);
      const finished = TaskView.parse({ ...RUNNING_HERE, state: "done", stepsDone: 3, spentUsd: 0.61, updatedAt: new Date(NOW).toISOString() });
      await page.route((url) => url.pathname === "/api/tasks" && url.searchParams.get("sessionId") === SESSION.opaque, (r) => r.fulfill({ json: { tasks: [...others, looks++ < 1 ? RUNNING_HERE : finished], available: true } }));
      await conversation(page, SESSION.opaque);
      await expect(page.locator('[data-slot="accessory"]').filter({ hasText: RUNNING_HERE.title })).toBeVisible({ timeout: 10_000 });
    },
  },
  {
    name: "chat--strip-activity",
    area: "chat",
    screen: "strip-activity",
    kind: "undrawn",
    brief: "U-04",
    frames: ["45:3584"],
    sizes: ["desktop", "medium"],
    // The shell\'s strip above the composer (U-04): after-merge.
    sean: "after-merge",
    draw: async (page) => {
      await conversation(page, SESSION.drift);
      await composer(page).fill("Half a thought");
      // Another device moved the OPAQUE chat on: the list's newest is newer than when this one opened.
      const moved = SESSIONS.map((s) => (s.id === SESSION.opaque ? { ...s, updatedAt: new Date(Date.parse(s.updatedAt) + 60 * 60_000).toISOString(), lastSeq: s.lastSeq + 2 } : s));
      await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: moved } }));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(page.locator('[data-slot="accessory"]').filter({ hasText: "New activity" })).toBeVisible();
    },
  },
  {
    name: "chat--context-strip",
    area: "chat",
    screen: "context-strip",
    kind: "drawn",
    frames: ["47:3223"],
    // The strip is the phone's (U-04).
    sizes: ["phone"],
    world: QUIET_RUNNING,
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      await expect(page.locator("[data-context-strip]")).toContainText("Context // 001 running");
    },
  },
  {
    name: "chat--context-sheet",
    area: "chat",
    screen: "context-sheet",
    kind: "drawn",
    frames: ["47:3311"],
    sizes: ["phone"],
    // Its Tasks tab mounts lane A's TaskNeedsYouBlock and rows, which lane A rebuilds.
    sean: "after-merge",
    world: RUNNING,
    draw: (page, at) => contextOn(page, at, SESSION.opaque, "tasks", "Run the full test suite"),
  },
  {
    name: "chat--context-artifacts",
    area: "chat",
    screen: "context-artifacts",
    kind: "drawn",
    frames: ["47:3311", "45:2630"],
    sizes: ["phone"],
    // Its Diffs section is a task waiting on a review, so the shell's needs-you block or strip shows (U-04): after-merge.
    sean: "after-merge",
    draw: async (page, at) => {
      await contextOn(page, at, SESSION.opaque, "artifacts", "OPAQUE login migration");
      await expect(page.locator("[data-context-sheet]").getByText("Diff // 006 files")).toBeVisible();
    },
  },
  {
    name: "chat--context-files",
    area: "chat",
    screen: "context-files",
    kind: "drawn",
    frames: ["47:3311"],
    sizes: ["phone"],
    world: QUIET,
    draw: (page, at) => contextOn(page, at, SESSION.opaque, "files", "Read by tasks"),
  },
  {
    name: "chat--envs-sheet",
    area: "chat",
    screen: "envs-sheet",
    kind: "drawn",
    // Chat workspace M4, built as the Envs tab of the context sheet.
    frames: ["47:3773"],
    sizes: ["phone"],
    world: QUIET,
    draw: async (page, at) => {
      await contextOn(page, at, SESSION.opaque, "envs", "Route");
      await expect(page.locator("[data-context-sheet]").getByText("npm registry")).toBeVisible();
    },
  },
  {
    name: "chat--chat-sheet",
    area: "chat",
    screen: "chat-sheet",
    kind: "undrawn",
    brief: "U-07",
    frames: ["47:3223"],
    sizes: ["phone"],
    world: QUIET,
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      await chatMenu(page);
      await expect(page.locator("[data-chat-sheet]").getByRole("link", { name: "All chats" })).toBeVisible();
    },
  },
  {
    name: "chat--panel-artifacts",
    area: "chat",
    screen: "panel-artifacts",
    kind: "drawn",
    frames: ["45:2630"],
    sizes: ["desktop", "medium"],
    // Its Diffs section is a task waiting on a review, so the shell's needs-you block or strip shows (U-04): after-merge.
    sean: "after-merge",
    draw: async (page, at) => {
      await contextOn(page, at, SESSION.opaque, "artifacts", "OPAQUE login migration");
      await expect(page.getByText("Diff // 006 files").first()).toBeVisible();
    },
  },
  {
    name: "chat--panel-artifacts-pages",
    area: "chat",
    screen: "panel-artifacts-pages",
    kind: "undrawn",
    brief: "U-09",
    frames: ["45:2630"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: (page, at) => contextOn(page, at, SESSION.page, "artifacts", "Pages in view"),
  },
  {
    name: "chat--panel-artifacts-empty",
    area: "chat",
    screen: "panel-artifacts-empty",
    kind: "undrawn",
    brief: "U-09",
    frames: ["45:2630"],
    sizes: ["phone", "desktop", "medium"],
    world: QUIET,
    draw: (page, at) => contextOn(page, at, SESSION.vale, "artifacts", "Nothing made yet."),
  },
  {
    name: "chat--panel-envs",
    area: "chat",
    screen: "panel-envs",
    kind: "drawn",
    frames: ["45:3003"],
    sizes: ["desktop", "medium"],
    world: QUIET,
    draw: async (page, at) => {
      await contextOn(page, at, SESSION.opaque, "envs", "Route");
      await expect(page.getByText("From this chat's latest task.")).toBeVisible();
    },
  },
];
