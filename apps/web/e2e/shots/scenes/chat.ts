import { expect, type Page } from "@playwright/test";
import { composer, conversation, type At, type Scene } from "../support/scene";
import { SESSION, WORLD } from "../world";
import { RUNNING_HERE } from "../world/chat";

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
    draw: async (page) => {
      await page.goto("/new");
      await expect(composer(page)).toBeVisible();
      await expect(page.getByRole("button", { name: /^Alias: / })).toBeVisible();
    },
  },
  {
    name: "alias-picker",
    area: "chat",
    screen: "model-picker",
    kind: "drawn",
    frames: ["37:178"],
    draw: async (page) => {
      await page.goto("/new");
      await page.getByRole("button", { name: /^Alias: / }).click();
      await expect(page.getByRole("combobox", { name: "Find an alias" })).toBeVisible();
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
];
