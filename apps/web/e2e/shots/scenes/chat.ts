import { expect, type Page } from "@playwright/test";
import { TaskView } from "@warpcore/contracts";
import { composer, conversation, type At, type Scene } from "../support/scene";
import { NOW, SESSION, WORLD } from "../world";
import { FIVE_CHOICES, NO_MODELS, LONG_CHAT, RUNNING_HERE, UNANSWERED, WRITING, WRITING_ROUTE, WRITTEN_SO_FAR, ASKED_NOW, SESSIONS } from "../world/chat";

/** The list is pinned on a desktop. On a phone it's a sheet, and at medium width a screen of its own. */
async function chatList(page: Page, narrow: boolean) {
  if (narrow) await page.getByRole("button", { name: "Show chats" }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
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

/** Beside the chat on a desktop; narrower, the sheet the head's Show context opens. */
async function contextOn(page: Page, at: At, sessionId: string, tab: string, shows: string) {
  await keepContext(page, "open", tab);
  await conversation(page, sessionId);
  if (at.narrow) await page.getByRole("button", { name: /^Show context/ }).click();
  const panel = at.narrow ? page.getByRole("dialog", { name: "Context" }) : page.getByRole("complementary", { name: "Context" });
  await expect(panel.getByText(shows).first()).toBeVisible();
}

/** The OPAQUE chat with a task of its own running, as chat workspace 01 draws it. */
const RUNNING = { tasks: [...WORLD.tasks, RUNNING_HERE] };

/** Chat: a new chat, the model picker, a conversation, the chats list, the chat workspace, and a page in a reply. */
export const scenes: Scene[] = [
  {
    name: "new-conversation",
    area: "chat",
    screen: "new",
    kind: "drawn",
    frames: ["37:110", "38:3108"],
    sizes: ["phone", "desktop", "medium", "short"],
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
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      await page.locator("[data-model-picker]").click();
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
    world: { aliases: FIVE_CHOICES },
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
    world: { aliases: FIVE_CHOICES },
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
    world: { aliases: NO_MODELS },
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
    world: { aliases: NO_MODELS, providers: { ...WORLD.providers, canEdit: false } },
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
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      await expect(page.getByText("They keep the old record")).toBeVisible();
    },
  },
  {
    name: "conversation-list",
    area: "chat",
    screen: "chats-list",
    kind: "undrawn",
    brief: "U-06",
    // Nearest: the list column of Desktop 07 and Chat workspace 01. No phone frame shows the list.
    frames: ["38:2857", "45:2087"],
    // At medium width the list is a screen of its own, `/chats`.
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      await conversation(page, SESSION.opaque);
      await chatList(page, at.narrow);
      await expect(page.getByRole("navigation", { name: "Conversations" }).getByText("How do tides work?")).toBeVisible();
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
    world: RUNNING,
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
    world: RUNNING,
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
    draw: (page, at) => contextOn(page, at, SESSION.tides, "files", "No files yet."),
  },
  {
    name: "artifact",
    area: "chat",
    screen: "artifact",
    kind: "drawn",
    frames: ["45:4070", "47:3541"],
    draw: async (page) => {
      await conversation(page, SESSION.page);
      await page.getByRole("button", { name: "Page", exact: true }).click();
      await expect(page.frameLocator('[data-testid="artifact-frame"]').getByRole("heading", { name: "Login flow" })).toBeVisible({ timeout: 15_000 });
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
    world: { messages: { ...WORLD.messages, ...UNANSWERED }, activeReplies: { [SESSION.opaque]: WRITING } },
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
    world: { messages: { ...WORLD.messages, ...UNANSWERED } },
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
    world: { messages: { ...WORLD.messages, [SESSION.tides]: LONG_CHAT } },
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
];
