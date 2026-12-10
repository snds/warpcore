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
 * reading on a phone, beside the list on a desktop, being edited, reconnecting, and gone. Then the
 * editor's own parts (U-17 "In the editor"): the slash menu, the formatting toolbar over a selection,
 * and the diagram block, drawn and with text it can't draw. Then the reader's layers (Rename, Delete) and a
 * canvas's comments (U-18): beside the text on a desktop, docked under it on a phone and at medium width.
 */

const docs = (page: Page) => page.getByRole("region", { name: "Library" });

/** Typed into the canvas, since its words live on the sync server and not in the API. `## ` and `- ` are the editor's own shortcuts. */
export const CANVAS_LINES = [
  "### Why",
  "The vault login sends a password hash to the server. OPAQUE keeps the password on the device.",
  "### What changes",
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
  // Its own address, with no ?chat= (Warpcore 13).
  await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}$/);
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

/** Chat workspace 06's login flow, as text: three lifelines and five numbered messages. */
const LOGIN_FLOW = [
  "sequenceDiagram",
  "  participant SDK",
  "  participant Auth as Auth service",
  "  participant DB as Vault DB",
  "  SDK->>Auth: 01 · loginStart(msg1)",
  "  Auth->>DB: 02 · read OPAQUE record",
  "  DB-->>Auth: 03 · record",
  "  Auth-->>SDK: 04 · msg2 + session hold 60 s",
  "  SDK->>Auth: 05 · loginFinish(msg3)",
].join("\n");

/** A new line under the canvas's words, ready for a block kind. */
async function newLine(page: Page) {
  await page.keyboard.press("Control+End");
  // The words end in a list: Enter starts an item, and Enter on an empty item leaves the list.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
}

/** Adds the login flow as a diagram block under the canvas's words, and leaves its text field. */
async function addDiagram(page: Page) {
  await newLine(page);
  await page.keyboard.type("/diagram");
  await expect(page.getByRole("option", { name: /Diagram/ })).toBeVisible();
  await page.keyboard.press("Enter");
  const block = page.getByTestId("mermaid-block");
  await expect(block.locator("svg")).toBeVisible();
  await block.getByRole("button", { name: "Edit diagram" }).click();
  await block.getByRole("textbox", { name: "Diagram text" }).fill(LOGIN_FLOW);
  await expect(block.getByRole("img", { name: "Diagram" })).toContainText("loginFinish");
  return block;
}

/** Comments on the canvas's words: the first with a reply, a second one open. Leaves the list showing. */
async function addComments(page: Page) {
  const comment = async (words: string, text: string) => {
    await editor(page).getByText(words).selectText();
    await page.getByRole("toolbar", { name: "Formatting" }).getByRole("button", { name: "Add comment" }).click();
    const box = page.getByRole("textbox", { name: "Write a comment" });
    await box.fill(text);
    await comments(page).getByRole("button", { name: "Comment", exact: true }).click();
    await expect(box).toHaveCount(0);
  };
  await comment("OPAQUE keeps the password on the device", "Does this hold for the SDK's offline login too?");
  await comment("The old route stays until every account has an envelope", "How long do we expect that to take?");
  await page.keyboard.press("Escape");
}

const comments = (page: Page) => page.getByRole("region", { name: "Comments" });

/** On a phone or at medium width the comments are docked: opens the bar if it's shut. */
async function openDock(page: Page) {
  const bar = comments(page).getByRole("button", { name: /^Comments/ });
  if ((await bar.count()) > 0 && (await bar.getAttribute("aria-expanded")) === "false") await bar.click();
}

/** One thread open, with a reply in it. */
async function openThread(page: Page) {
  await openDock(page);
  await comments(page).getByRole("button", { name: /offline login/ }).click();
  const reply = comments(page).getByRole("textbox", { name: "Reply" });
  await reply.fill("Yes: the envelope is stored on the device after the first login.");
  await comments(page).getByRole("button", { name: "Reply", exact: true }).click();
  await expect(comments(page)).toContainText("stored on the device");
}

const menu = async (page: Page, item: string) => {
  await page.getByRole("button", { name: "Canvas actions" }).click();
  await page.getByRole("menuitem", { name: item }).or(page.getByRole("button", { name: item })).first().click();
};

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
      await expect(rows(page)).toHaveCount(7);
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
      await expect(rows(page)).toHaveCount(7);
      await expect(page.getByText("Nothing open")).toBeVisible();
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
    screen: "new-doc",
    kind: "undrawn",
    world: QUIET,
    brief: "U-16",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await page.goto("/docs");
      await expect(rows(page)).toHaveCount(7);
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
      await expect(rows(page)).toHaveCount(7);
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
      await expect(page.getByText("Reconnecting. Edits sync when it's back.")).toBeVisible();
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
      await expect(page.getByText("This doc isn't here any more")).toBeVisible();
    },
  },
  {
    // Typing / on a new line: the block kinds, Diagram among them, on Unicron's command list.
    name: "docs-slash-menu",
    area: "docs",
    screen: "slash-menu",
    kind: "undrawn",
    world: QUIET,
    brief: "U-17",
    frames: ["37:631", "38:3257"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await openCanvas(page, at.size.name === "phone", true);
      await newLine(page);
      await page.keyboard.type("/");
      await expect(page.getByRole("option", { name: /^Heading 1/ })).toBeVisible();
    },
  },
  {
    // A selection: the formatting toolbar over it, on Unicron's Toolbar, with Add comment on a canvas.
    name: "docs-toolbar",
    area: "docs",
    screen: "toolbar",
    kind: "undrawn",
    world: QUIET,
    brief: "U-17",
    frames: ["37:631", "38:3257"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await openCanvas(page, at.size.name === "phone", true);
      await editor(page).getByText("keeps the password").selectText();
      const bar = page.getByRole("toolbar", { name: "Formatting" });
      await expect(bar).toBeVisible();
      await expect(bar.getByRole("button", { name: "Add comment" })).toBeVisible();
    },
  },
  {
    // A diagram block in Warpcore's diagram theme: Chat workspace 06's lifelines, arrows and mono labels.
    name: "docs-diagram",
    area: "docs",
    screen: "diagram",
    kind: "undrawn",
    world: QUIET,
    brief: "U-17",
    frames: ["45:4070"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      const phone = at.size.name === "phone";
      await openCanvas(page, phone, true);
      const block = await addDiagram(page);
      await block.getByRole("button", { name: "Done" }).click();
      if (phone) await page.getByRole("button", { name: "Done" }).click();
      await expect(block.getByRole("textbox", { name: "Diagram text" })).toHaveCount(0);
      // Off the block, so it shows as read, not as the picked block.
      if (!phone) await editor(page).getByText("Accounts move over").click();
      await block.scrollIntoViewIfNeeded();
    },
  },
  {
    // Text that can't be drawn: one critical line, and the last good drawing kept.
    name: "docs-diagram-error",
    area: "docs",
    screen: "diagram-error",
    kind: "undrawn",
    world: QUIET,
    brief: "U-17",
    frames: ["45:4070"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await openCanvas(page, at.size.name === "phone", true);
      const block = await addDiagram(page);
      await block.getByRole("textbox", { name: "Diagram text" }).fill(`${LOGIN_FLOW}\n  SDK->>`);
      await expect(block.getByRole("status")).toHaveText("This diagram can't be drawn yet. Check its text.");
      await expect(block.getByRole("img", { name: "Diagram" })).toContainText("loginFinish");
      await block.getByRole("status").scrollIntoViewIfNeeded();
    },
  },
  {
    // The reader's Rename layer: a question-size form, a sheet on a phone.
    name: "docs--rename",
    area: "docs",
    screen: "rename",
    kind: "undrawn",
    world: QUIET,
    brief: "U-17",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await openCanvas(page, at.size.name === "phone");
      await menu(page, "Rename");
      await expect(page.getByRole("dialog", { name: "Rename canvas" }).getByRole("textbox", { name: "Name" })).toBeFocused();
    },
  },
  {
    // Delete this canvas?, with focus on Cancel.
    name: "docs--delete",
    area: "docs",
    screen: "delete",
    kind: "undrawn",
    world: QUIET,
    brief: "U-17",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await openCanvas(page, at.size.name === "phone");
      await menu(page, "Delete");
      await expect(page.getByRole("dialog", { name: "Delete this canvas?" }).getByRole("button", { name: "Cancel" })).toBeFocused();
    },
  },
  {
    // Desktop 09's reader with the comments beside the text: the list of open threads.
    name: "docs--comments-column",
    area: "docs",
    screen: "comments-column",
    kind: "undrawn",
    world: QUIET,
    brief: "U-18",
    frames: ["38:3257"],
    sizes: ["desktop"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      await openCanvas(page, false);
      await addComments(page);
      // The column now folds to its bar after Escape too: open it again.
      await openDock(page);
      await expect(comments(page).getByRole("listitem")).toHaveCount(2);
      await editor(page).getByText("Accounts move over").click();
    },
  },
  {
    // A phone's reader and medium width: the comments docked under the text, the list open.
    name: "docs--comments-dock",
    area: "docs",
    screen: "comments-dock",
    kind: "undrawn",
    world: QUIET,
    brief: "U-18",
    frames: ["37:631"],
    sizes: ["phone", "medium"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      const phone = at.size.name === "phone";
      await openCanvas(page, phone, true);
      await addComments(page);
      if (phone) await page.getByRole("button", { name: "Done" }).click();
      await openDock(page);
      await expect(comments(page).getByRole("listitem")).toHaveCount(2);
      await comments(page).scrollIntoViewIfNeeded();
    },
  },
  {
    // One thread: its quote, each comment with its author and time, Resolve, and the reply box.
    name: "docs--comment-thread",
    area: "docs",
    screen: "comment-thread",
    kind: "undrawn",
    world: QUIET,
    brief: "U-18",
    frames: ["38:3257", "37:631"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      const phone = at.size.name === "phone";
      await openCanvas(page, phone, true);
      await addComments(page);
      if (phone) await page.getByRole("button", { name: "Done" }).click();
      await openThread(page);
      await comments(page).getByRole("button", { name: "Resolve" }).scrollIntoViewIfNeeded();
    },
  },
  {
    // Delete this comment?, over a thread.
    name: "docs--comment-delete",
    area: "docs",
    screen: "comment-delete",
    kind: "undrawn",
    world: QUIET,
    brief: "U-18",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      at.after(await syncServer(page));
      const phone = at.size.name === "phone";
      await openCanvas(page, phone, true);
      await addComments(page);
      if (phone) await page.getByRole("button", { name: "Done" }).click();
      await openThread(page);
      await comments(page).getByRole("button", { name: /^Delete comment/ }).first().click();
      await expect(page.getByRole("dialog", { name: "Delete this comment?" }).getByRole("button", { name: "Cancel" })).toBeFocused();
    },
  },
];
