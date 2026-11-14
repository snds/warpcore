import { expect, type Page } from "@playwright/test";
import type { Scene } from "../support/scene";
import { syncServer } from "../support/sync";
import { EMPTY } from "../world";

/** Docs: every canvas and note, none yet, and a canvas open with words in it. */

const docs = (page: Page) => page.getByRole("region", { name: "Docs" });

/** Typed into the canvas, since its words live on the sync server and not in the API. `## ` and `- ` are the editor's own shortcuts. */
const CANVAS_LINES = [
  "## Why",
  "The vault login sends a password hash to the server. OPAQUE keeps the password on the device.",
  "## What changes",
  "- New routes beside the old login",
  "Accounts move over the next time they sign in",
  "The old route stays until every account has an envelope",
];

export const scenes: Scene[] = [
  {
    name: "library",
    area: "docs",
    screen: "list",
    kind: "drawn",
    frames: ["37:367", "38:3257"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await page.goto("/docs");
      await expect(docs(page).getByRole("listitem")).toHaveCount(6);
    },
  },
  {
    name: "library-empty",
    area: "docs",
    screen: "empty",
    kind: "undrawn",
    brief: "U-16",
    frames: [],
    world: EMPTY,
    draw: async (page) => {
      await page.goto("/docs");
      await expect(docs(page)).toContainText("Start one from a conversation's panel");
    },
  },
  {
    name: "canvas",
    area: "docs",
    screen: "canvas",
    kind: "drawn",
    frames: ["37:631", "38:3257", "45:4070"],
    draw: async (page, at) => {
      // The editor needs a real sync server to open at all.
      at.after(await syncServer(page));
      await page.goto("/docs");
      await docs(page).getByRole("listitem").filter({ hasText: "OPAQUE login migration" }).getByRole("button").click();
      await expect(page.getByRole("textbox", { name: "Title of this canvas" })).toHaveValue("OPAQUE login migration");
      const body = page.locator(".bn-editor");
      await body.click();
      await page.keyboard.type(CANVAS_LINES.join("\n"));
      await expect(body).toContainText(CANVAS_LINES.at(-1)!);
    },
  },
];
