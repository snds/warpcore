import { expect } from "@playwright/test";
import { composer, conversation, conversationList, openPanel, type Scene } from "../support/scene";
import { SESSION } from "../world";

/** Chat: a new chat, the model picker, a conversation, the chats list, the context panel, and a page in a reply. */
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
      await conversationList(page, at.narrow);
      await expect(page.getByRole("navigation", { name: "Conversations" }).getByText("How do tides work?")).toBeVisible();
    },
  },
  {
    name: "conversation-panel",
    area: "chat",
    screen: "context-panel",
    kind: "drawn",
    frames: ["45:2087", "45:2630", "45:3003", "47:3311"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      await openPanel(page);
      await expect(page.getByRole("region", { name: "Tasks" }).getByRole("button", { name: "Review diff", exact: true })).toBeVisible();
      await expect(page.getByRole("region", { name: "Canvases" }).getByText("OPAQUE login migration")).toBeVisible();
      await expect(page.getByRole("region", { name: "Notes" }).getByText("Rollback steps")).toBeVisible();
    },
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
