import { Server } from "@hocuspocus/server";
import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import type { Scene } from "../support/scene";
import { pipe, syncServer } from "../support/sync";
import { EMPTY } from "../world";
import { SESSION } from "../world/chat";
import { id } from "../world/kit";
import { isTaskActive } from "@warpcore/contracts";
import { TASKS_NOT_WAITING } from "../world/tasks";

/**
 * Docs (Warpcore U-16, U-17): the list, nothing picked yet on a desktop, none at all, and a doc open:
 * reading on a phone, beside the list on a desktop, being edited, reconnecting, and gone.
 * The reader scenes show today's editor skin; C2 skins it and sends their pictures to Sean.
 */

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

/**
 * A sync server whose connections can be dropped, for the reconnecting state: closing the server
 * alone leaves its open connections up. `drop` closes the page's connection and turns every new try away.
 */
async function droppableSync(page: Page) {
  const server = new Server({ port: 0, quiet: true, debounce: 10, maxDebounce: 50 });
  await server.listen();
  const open: WebSocketRoute[] = [];
  const connect = pipe(server);
  await page.routeWebSocket("**/api/docs/sync", (route) => {
    open.push(route);
    connect(route);
  });
  return {
    stop: () => server.destroy(),
    drop: async () => {
      await page.routeWebSocket("**/api/docs/sync", (route) => void route.close().catch(() => {}));
      for (const route of open.splice(0)) await route.close().catch(() => {});
    },
  };
}

/** Nothing waits on the person and nothing runs, so the frames' screens show without the shell's needs-you block or strip, as drawn. */
const QUIET = { tasks: TASKS_NOT_WAITING.filter((t) => !isTaskActive(t.state)) };

const rows = (page: Page) => docs(page).getByRole("listitem");
const editor = (page: Page) => page.locator(".bn-editor");

/** Opens the migration canvas from the list, and types its words in: on a phone after Edit, and Done again unless `stayEditing`. */
async function openCanvas(page: Page, phone: boolean, stayEditing = false) {
  await page.goto("/docs");
  await rows(page).filter({ hasText: "OPAQUE login migration" }).getByRole("link").click();
  await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}\?chat=/);
  await expect(page.getByRole("heading", { name: "OPAQUE login migration" })).toBeVisible();
  await expect(editor(page)).toBeVisible();
  if (phone) await page.getByRole("button", { name: "Edit" }).click();
  await editor(page).click();
  await page.keyboard.type(CANVAS_LINES.join("\n"));
  await expect(editor(page)).toContainText(CANVAS_LINES.at(-1)!);
  if (phone && !stayEditing) {
    await page.getByRole("button", { name: "Done" }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
  }
}

export const scenes: Scene[] = [
  {
    // Mobile 04, and medium width, where the list is the screen. On a desktop nothing is picked yet: docs-nothing-open.
    name: "library",
    area: "docs",
    screen: "list",
    kind: "drawn",
    world: QUIET,
    frames: ["37:367"],
    sizes: ["phone", "medium"],
    draw: async (page) => {
      await page.goto("/docs");
      await expect(rows(page)).toHaveCount(6);
    },
  },
  {
    name: "docs-nothing-open",
    area: "docs",
    screen: "nothing-open",
    kind: "undrawn",
    world: QUIET,
    brief: "U-16",
    frames: ["38:3257"],
    sizes: ["desktop"],
    draw: async (page) => {
      await page.goto("/docs");
      await expect(rows(page)).toHaveCount(6);
      await expect(page.getByText("Nothing open.")).toBeVisible();
    },
  },
  {
    name: "library-empty",
    area: "docs",
    screen: "empty",
    kind: "undrawn",
    brief: "U-16",
    frames: [],
    world: { ...EMPTY, tasks: [] },
    draw: async (page) => {
      await page.goto("/docs");
      await expect(docs(page).getByRole("button", { name: "New doc" })).toBeVisible();
    },
  },
  {
    name: "doc-new",
    area: "docs",
    screen: "new",
    kind: "undrawn",
    world: QUIET,
    brief: "U-16",
    frames: [],
    draw: async (page) => {
      await page.goto("/docs");
      await expect(rows(page)).toHaveCount(6);
      await page.getByRole("button", { name: "New doc", exact: true }).first().click();
      const form = page.getByRole("dialog", { name: "New doc" });
      await form.getByRole("textbox", { name: "Title" }).fill("Rollout notes");
      await expect(form.getByRole("button", { name: "Create canvas" })).toBeVisible();
    },
  },
  {
    name: "chat-picker",
    area: "docs",
    screen: "chat-picker",
    kind: "undrawn",
    world: QUIET,
    brief: "U-11",
    frames: [],
    draw: async (page) => {
      await page.goto("/docs");
      await expect(rows(page)).toHaveCount(6);
      await page.getByRole("button", { name: "New doc", exact: true }).first().click();
      await page.getByRole("dialog", { name: "New doc" }).getByRole("button", { name: /^Chat / }).click();
      await expect(page.getByRole("dialog", { name: "Chat" }).getByRole("option").first()).toHaveText(/New chat/);
    },
  },
  {
    // Mobile 05: a doc open for reading on a phone. C2 sends it, with the editor's skin.
    name: "canvas",
    area: "docs",
    screen: "reader",
    kind: "drawn",
    world: QUIET,
    frames: ["37:631"],
    sizes: ["phone", "medium"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await openCanvas(page, at.size.name === "phone");
    },
  },
  {
    // Desktop 09: the list with one doc picked, and the reader beside it.
    name: "docs-list-reader",
    area: "docs",
    screen: "list-reader",
    kind: "drawn",
    world: QUIET,
    frames: ["38:3257"],
    sizes: ["desktop"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await openCanvas(page, false);
      await page.locator("body").press("Escape");
    },
  },
  {
    // A phone after Edit: the editor can be typed in, and Edit is Done.
    name: "docs-reader-edit",
    area: "docs",
    screen: "reader-edit",
    kind: "undrawn",
    world: QUIET,
    brief: "U-17",
    frames: ["37:631"],
    sizes: ["phone"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await openCanvas(page, true, true);
      await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
    },
  },
  {
    // The sync server went away: the line under the head, and typing still works.
    name: "docs-reconnecting",
    area: "docs",
    screen: "reconnecting",
    kind: "undrawn",
    world: QUIET,
    brief: "U-17",
    frames: ["37:631", "38:3257"],
    draw: async (page, at) => {
      const sync = await droppableSync(page);
      at.after(sync.stop);
      await openCanvas(page, at.size.name === "phone");
      await sync.drop();
      await expect(page.getByText("Reconnecting // edits sync when it's back")).toBeVisible();
    },
  },
  {
    // A doc's address that holds nothing any more.
    name: "docs-gone",
    area: "docs",
    screen: "gone",
    kind: "undrawn",
    world: QUIET,
    brief: "U-17",
    frames: ["37:631", "38:3257"],
    draw: async (page) => {
      await page.goto(`/docs/${id(4, 99)}?chat=${SESSION.opaque}`);
      await expect(page.getByText("This doc isn't here any more.")).toBeVisible();
    },
  },
];
