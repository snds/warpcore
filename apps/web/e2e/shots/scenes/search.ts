import { expect } from "@playwright/test";
import { conversation, conversationList, type Scene } from "../support/scene";
import { SESSION } from "../world";

/** Search: today, two searches, one in the chats list and one in Docs. Both become the Search page. */
export const scenes: Scene[] = [
  {
    name: "conversation-search",
    area: "search",
    screen: "chats",
    kind: "drawn",
    frames: ["37:1784", "38:3535"],
    draw: async (page, at) => {
      await conversation(page, SESSION.opaque);
      await conversationList(page, at.narrow);
      await page.getByRole("searchbox", { name: "Search conversations" }).fill("opaque");
      await expect(page.getByRole("navigation", { name: "Conversations" }).locator("mark").first()).toBeVisible();
    },
  },
  {
    name: "library-search",
    area: "search",
    screen: "docs",
    kind: "drawn",
    frames: ["37:1784", "38:3535"],
    draw: async (page) => {
      const docs = page.getByRole("region", { name: "Docs" });
      await page.goto("/docs");
      await page.getByRole("searchbox", { name: "Search docs" }).fill("opaque");
      await expect(docs.getByRole("listitem")).toHaveCount(2);
      await expect(docs.locator("mark").first()).toBeVisible();
    },
  },
];
