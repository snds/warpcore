import { mkdirSync, writeFileSync } from "node:fs";
import { Server } from "@hocuspocus/server";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { WebSocket } from "ws";
import { EMPTY, NOW, SESSION, TASK, standIn, type World } from "./world";

/**
 * A picture of every main screen, on a desktop and a phone, in light and dark: `pnpm shots` (scripts/shots.mjs).
 * For a person to look at before and after a change to how the app looks; nothing is compared, and `pnpm check`
 * doesn't run it. The app is the built one, the API is the stand-in in world.ts, and the clock is fixed.
 *
 * Each picture is `<screen>-<size>-<theme>.png`. Keep a screen's name when it changes, so the old picture and the
 * new one pair up; add a scene for a new screen.
 *
 * Two runs of one build still differ by a few dozen pixels a picture, where the browser smooths rounded corners
 * and focus rings (2026-11-13: at most 42, in 22 of 100 pictures). Anything that small is noise.
 */
const OUT = process.env.SHOTS_OUT ?? "test-results/screens";

const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;
const THEMES = ["light", "dark"] as const;

type Scene = {
  name: string;
  world?: World;
  /** Gets the page to the screen and waits for what it shows. `phone` is true where panels are sheets. */
  draw: (page: Page, phone: boolean) => Promise<void>;
};

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const tasksPlace = (page: Page) => page.getByRole("region", { name: "Tasks" });
const library = (page: Page) => page.getByRole("region", { name: "Library" });
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });

async function conversation(page: Page, sessionId: string) {
  await page.goto(`/c/${sessionId}`);
  await expect(composer(page)).toBeVisible();
  await expect(page.getByRole("group", { name: "Messages" })).toBeVisible();
}

/** Beside the conversation on a desktop, a sheet over it on a phone. */
async function openPanel(page: Page) {
  await page.getByRole("button", { name: /^Show conversation panel/ }).click();
  await expect(page.getByRole("region", { name: "Tasks" })).toBeVisible();
}

/** The list is pinned on a desktop. On a phone it's a sheet. */
async function conversationList(page: Page, phone: boolean) {
  if (phone) await page.getByRole("button", { name: "Show conversations" }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
}

/** From the Tasks place, as a person gets there: the task opens in its conversation's panel. */
async function openTask(page: Page, taskId: string) {
  await page.goto("/tasks");
  await tasksPlace(page).locator(`[data-task="${taskId}"]`).getByRole("button").click();
  await expect(page).toHaveURL(/\/c\//);
}

/** Settings is one long sheet, so each part of it gets a picture, with its heading at the top. */
async function openSettings(page: Page, heading: string) {
  await conversation(page, SESSION.opaque);
  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  // Each part loads on its own, and the ones above push the rest down as they arrive.
  for (const part of ["Spend", "Model providers", "Download sources"]) await expect(settings(page).getByRole("heading", { name: part, exact: true })).toBeVisible();
  await expect(settings(page).getByText("Up to date")).toBeVisible();
  await expect(settings(page).getByText("Work GitLab")).toBeVisible();
  await settings(page).getByRole("heading", { name: heading, exact: true }).evaluate((element) => element.scrollIntoView({ block: "start" }));
}

/** Hands the browser's sync connection on to a real Hocuspocus server, as e2e/canvas.e2e.ts does. */
function pipe(server: Server) {
  return (route: WebSocketRoute) => {
    const upstream = new WebSocket(server.webSocketURL);
    const waiting: (string | Buffer)[] = [];
    upstream.on("open", () => {
      for (const message of waiting.splice(0)) upstream.send(message);
    });
    upstream.on("message", (data: Buffer) => route.send(data));
    upstream.on("close", () => void route.close().catch(() => {}));
    upstream.on("error", () => {});
    route.onMessage((message) => {
      if (upstream.readyState === WebSocket.OPEN) upstream.send(message);
      else waiting.push(message);
    });
    route.onClose(() => upstream.close());
  };
}

/** Typed into the canvas, since its words live on the sync server and not in the API. `## ` and `- ` are the editor's own shortcuts. */
const CANVAS_LINES = [
  "## Why",
  "The vault login sends a password hash to the server. OPAQUE keeps the password on the device.",
  "## What changes",
  "- New routes beside the old login",
  "Accounts move over the next time they sign in",
  "The old route stays until every account has an envelope",
];

/** What a scene started and the test stops once its picture is taken. */
const afterwards: (() => Promise<unknown>)[] = [];
test.afterEach(async () => {
  for (const stop of afterwards.splice(0)) await stop();
});

const SCENES: Scene[] = [
  {
    name: "first-run",
    world: EMPTY,
    draw: async (page) => {
      await page.goto("/");
      await expect(composer(page)).toBeVisible();
    },
  },
  {
    name: "new-conversation",
    draw: async (page) => {
      await page.goto("/new");
      await expect(composer(page)).toBeVisible();
      await expect(page.getByRole("button", { name: /^Alias: / })).toBeVisible();
    },
  },
  {
    name: "alias-picker",
    draw: async (page) => {
      await page.goto("/new");
      await page.getByRole("button", { name: /^Alias: / }).click();
      await expect(page.getByRole("combobox", { name: "Find an alias" })).toBeVisible();
    },
  },
  {
    name: "conversation",
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      await expect(page.getByText("They keep the old record")).toBeVisible();
    },
  },
  {
    name: "conversation-list",
    draw: async (page, phone) => {
      await conversation(page, SESSION.opaque);
      await conversationList(page, phone);
      await expect(page.getByRole("navigation", { name: "Conversations" }).getByText("How do tides work?")).toBeVisible();
    },
  },
  {
    name: "conversation-search",
    draw: async (page, phone) => {
      await conversation(page, SESSION.opaque);
      await conversationList(page, phone);
      await page.getByRole("searchbox", { name: "Search conversations" }).fill("opaque");
      await expect(page.getByRole("navigation", { name: "Conversations" }).locator("mark").first()).toBeVisible();
    },
  },
  {
    name: "conversation-panel",
    draw: async (page) => {
      await conversation(page, SESSION.opaque);
      await openPanel(page);
      await expect(page.getByRole("region", { name: "Tasks" }).getByRole("button", { name: "Review", exact: true })).toBeVisible();
      await expect(page.getByRole("region", { name: "Canvases" }).getByText("OPAQUE login migration")).toBeVisible();
      await expect(page.getByRole("region", { name: "Notes" }).getByText("Rollback steps")).toBeVisible();
    },
  },
  {
    name: "task-new",
    draw: async (page) => {
      await conversation(page, SESSION.vale);
      await openPanel(page);
      await page.getByRole("region", { name: "Tasks" }).getByRole("button", { name: "New task" }).click();
      const form = page.getByRole("form", { name: "New task" });
      await form.getByRole("textbox", { name: "What should it do?" }).fill("Archive decisions older than a year\n- move them to decisions/archive\n- update the index");
      await expect(form.getByRole("textbox", { name: "Repo" })).toHaveValue("https://github.com/snds/vale.git");
    },
  },
  {
    name: "task-plan",
    draw: async (page) => {
      await conversation(page, SESSION.vale);
      await openPanel(page);
      await expect(page.getByRole("list", { name: "Plan" }).getByRole("textbox", { name: "Step 1" })).toHaveValue("find where the token is read");
    },
  },
  {
    name: "task-question",
    draw: async (page) => {
      await openTask(page, TASK.popover);
      await expect(page.locator("[data-prompt]").filter({ hasText: "Can I add @axe-core/playwright" }).first()).toBeVisible();
    },
  },
  {
    name: "task-running",
    draw: async (page) => {
      await openTask(page, TASK.drift);
      await expect(page.getByRole("region", { name: "Steps" })).toContainText("Read the visual QA config");
    },
  },
  {
    name: "task-review",
    draw: async (page) => {
      await openTask(page, TASK.opaque);
      const changes = page.getByRole("region", { name: "Changes" });
      await changes.getByRole("button", { name: /server\/auth\/login\.ts/ }).click();
      await expect(changes.getByLabel("Diff")).toContainText("envelopes.has(account.id)");
    },
  },
  {
    name: "task-failed",
    draw: async (page) => {
      await openTask(page, TASK.audit);
      await expect(page.getByRole("region", { name: "Steps" })).toContainText("Scan the lockfiles");
    },
  },
  {
    name: "tasks",
    draw: async (page) => {
      await page.goto("/tasks");
      await expect(tasksPlace(page).getByRole("listitem")).toHaveCount(7);
    },
  },
  {
    name: "tasks-needs-you",
    draw: async (page) => {
      await page.goto("/tasks");
      const show = tasksPlace(page).getByRole("group", { name: "Show" });
      await show.getByRole("radio", { name: "Needs you" }).or(show.getByRole("button", { name: "Needs you" })).click();
      await expect(tasksPlace(page).getByRole("listitem")).toHaveCount(2);
    },
  },
  {
    name: "tasks-empty",
    world: EMPTY,
    draw: async (page) => {
      await page.goto("/tasks");
      await expect(tasksPlace(page)).toContainText("No tasks yet");
    },
  },
  {
    name: "library",
    draw: async (page) => {
      await page.goto("/library");
      await expect(library(page).getByRole("listitem")).toHaveCount(6);
    },
  },
  {
    name: "library-search",
    draw: async (page) => {
      await page.goto("/library");
      await page.getByRole("searchbox", { name: "Search the library" }).fill("opaque");
      await expect(library(page).getByRole("listitem")).toHaveCount(2);
      await expect(library(page).locator("mark").first()).toBeVisible();
    },
  },
  {
    name: "library-empty",
    world: EMPTY,
    draw: async (page) => {
      await page.goto("/library");
      await expect(library(page)).toContainText("Start one from a conversation's panel");
    },
  },
  {
    name: "canvas",
    draw: async (page) => {
      // The editor needs a real sync server to open at all. A new one each time, so the canvas starts blank.
      const server = new Server({ port: 0, quiet: true, debounce: 10, maxDebounce: 50 });
      await server.listen();
      afterwards.push(() => server.destroy());
      await page.routeWebSocket("**/api/docs/sync", pipe(server));
      await page.goto("/library");
      await library(page).getByRole("listitem").filter({ hasText: "OPAQUE login migration" }).getByRole("button").click();
      await expect(page.getByRole("textbox", { name: "Title of this canvas" })).toHaveValue("OPAQUE login migration");
      const body = page.locator(".bn-editor");
      await body.click();
      await page.keyboard.type(CANVAS_LINES.join("\n"));
      await expect(body).toContainText(CANVAS_LINES.at(-1)!);
    },
  },
  {
    name: "artifact",
    draw: async (page) => {
      await conversation(page, SESSION.page);
      await page.getByRole("button", { name: "Page", exact: true }).click();
      await expect(page.frameLocator('[data-testid="artifact-frame"]').getByRole("heading", { name: "Login flow" })).toBeVisible({ timeout: 15_000 });
    },
  },
  { name: "settings", draw: (page) => openSettings(page, "Appearance") },
  { name: "settings-spend", draw: (page) => openSettings(page, "Spend") },
  { name: "settings-providers", draw: (page) => openSettings(page, "Model providers") },
  { name: "settings-sources", draw: (page) => openSettings(page, "Download sources") },
];

/**
 * The pointer out of the way, since a click leaves a hover behind it. Then fonts in, and the same picture twice
 * running, so nothing in it was still on its way somewhere.
 */
async function shoot(page: Page, name: string) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  let picture = await page.screenshot({ animations: "disabled" });
  for (let again = 0; again < 10; again++) {
    const next = await page.screenshot({ animations: "disabled" });
    if (next.equals(picture)) break;
    picture = next;
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}.png`, picture);
}

for (const size of SIZES) {
  for (const theme of THEMES) {
    test.describe(`${size.name}-${theme}`, () => {
      test.use({ viewport: { width: size.width, height: size.height }, colorScheme: theme, timezoneId: "UTC", locale: "en-US" });

      for (const scene of SCENES) {
        test(scene.name, async ({ page }) => {
          await page.clock.setFixedTime(NOW);
          await page.addInitScript((chosen) => localStorage.setItem("warpcore.theme", chosen), theme);
          const api = await standIn(page, scene.world);
          await scene.draw(page, size.name === "phone");
          await shoot(page, `${scene.name}-${size.name}-${theme}`);
          expect(api.unanswered, "the app asked the stand-in API for something it doesn't have").toEqual([]);
        });
      }
    });
  }
}
