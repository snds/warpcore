import { expect, type Page } from "@playwright/test";
import type { Scene } from "../support/scene";
import { TASK } from "../world";

/**
 * Search: one page for tasks, docs and chats (it took the place of the chat list's search and the Docs
 * search, whose scenes were `conversation-search` and `library-search`). And the two layers the keyboard
 * opens from anywhere, the command menu and the list of keys, which have no phone form.
 */
const field = (page: Page) => page.getByRole("searchbox", { name: "Search tasks, docs, chats" });
const section = (page: Page, name: string) => page.getByRole("region", { name: "Search" }).getByRole("region", { name });

export const scenes: Scene[] = [
  {
    name: "search--results",
    area: "search",
    screen: "results",
    kind: "drawn",
    frames: ["37:1784", "38:3535", "53:7288", "53:7736"],
    sizes: ["desktop", "phone", "medium"],
    draw: async (page) => {
      await page.goto("/search?q=opaque");
      await expect(field(page)).toHaveValue("opaque");
      // The one task is the best match, so it stands first, in its own group.
      await expect(section(page, "Best match").getByRole("listitem")).toHaveCount(1);
      await expect(section(page, "Canvases").getByRole("listitem")).toHaveCount(1);
      await expect(section(page, "Notes").locator("mark").first()).toBeVisible();
      await expect(section(page, "Chats").getByRole("listitem")).toHaveCount(2);
    },
  },
  {
    name: "search--nothing-typed",
    area: "search",
    screen: "nothing-typed",
    kind: "undrawn",
    brief: "U-19",
    frames: ["37:1784", "38:3535"],
    sizes: ["desktop", "phone", "medium"],
    draw: async (page) => {
      await page.goto("/search");
      await expect(field(page)).toBeFocused();
      await expect(page.getByRole("radio", { name: "All" })).toBeChecked();
    },
  },
  {
    name: "search--nothing-found",
    area: "search",
    screen: "nothing-found",
    kind: "undrawn",
    brief: "U-19",
    frames: ["37:1784", "38:3535"],
    sizes: ["desktop", "phone", "medium"],
    draw: async (page) => {
      await page.goto("/search?q=zeppelin");
      await expect(page.getByText("Nothing matches")).toBeVisible();
    },
  },
  {
    // The search of chats fails. Tasks, canvases and notes still show what they found.
    name: "search--section-failed",
    area: "search",
    screen: "section-failed",
    kind: "undrawn",
    brief: "U-19",
    frames: ["37:1784", "38:3535"],
    sizes: ["desktop", "phone", "medium"],
    world: { chatSearchFails: true },
    draw: async (page) => {
      await page.goto("/search?q=opaque");
      await expect(section(page, "Chats").getByRole("button", { name: "Try again" })).toBeVisible();
      // The one task is the best match, so it stands first, in its own group.
      await expect(section(page, "Best match").getByRole("listitem")).toHaveCount(1);
    },
  },
  {
    name: "shell--command-menu",
    area: "shell",
    screen: "command-menu",
    kind: "undrawn",
    brief: "U-27",
    frames: [],
    sizes: ["desktop", "medium"],
    draw: async (page) => {
      await page.goto(`/tasks/${TASK.opaque}`);
      await expect(page.getByRole("region", { name: "Task" }).getByRole("heading").first()).toBeVisible();
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByRole("dialog", { name: "Search" }).getByRole("option", { name: /^Search everything for/ })).toBeAttached();
    },
  },
  {
    name: "shell--keys-list",
    area: "shell",
    screen: "keys-list",
    kind: "undrawn",
    brief: "U-27",
    frames: [],
    sizes: ["desktop", "medium"],
    draw: async (page) => {
      await page.goto(`/tasks/${TASK.opaque}`);
      await expect(page.getByRole("region", { name: "Task" }).getByRole("heading").first()).toBeVisible();
      await page.keyboard.press("?");
      await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" }).getByRole("heading", { name: "Everywhere" })).toBeVisible();
    },
  },
];
