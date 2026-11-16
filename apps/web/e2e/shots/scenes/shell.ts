import { expect, type Page } from "@playwright/test";
import { AliasesResponse } from "@warpcore/contracts";
import { composer, type Scene } from "../support/scene";
import { EMPTY } from "../world";
import { DOC } from "../world/docs";
import { SIGNED_OUT, UPDATE_OFFERED } from "../world/settings";
import { NEAR_CAP, PAUSED } from "../world/spend";
import { MONITOR, TASKS_NOT_WAITING } from "../world/tasks";

/** No model connected yet. */
const NO_MODELS = AliasesResponse.parse({ aliases: [] });

/** The Tasks list with its rows drawn, and the running task's strip where there is one. */
async function tasksList(page: Page) {
  await page.goto("/tasks");
  await expect(page.getByRole("region", { name: "Tasks" }).getByRole("link").first()).toBeVisible();
}

/** The shell: what holds every place, and the whole-app states (first run, signed out, can't reach). */
export const scenes: Scene[] = [
  {
    // U-26: the first run, in the focus frame. No model is connected, the viewer can connect one (canEdit), and
    // hasn't chosen Not now on this device. The name is the old scene's, so before and after pair up.
    name: "first-run",
    area: "shell",
    screen: "first-run",
    kind: "undrawn",
    brief: "U-26",
    // Nearest: Chat, new (M02, D08).
    frames: ["37:110", "38:3108"],
    world: { ...EMPTY, aliases: NO_MODELS },
    draw: async (page) => {
      await page.goto("/");
      await expect(page.getByRole("main", { name: "Welcome" }).getByText("Connect a model.")).toBeVisible();
    },
  },
  {
    // U-26: signed out at the start. The whole app is closed: the focus frame, with Sign in.
    name: "shell-signed-out",
    area: "shell",
    screen: "signed-out",
    kind: "undrawn",
    brief: "U-26",
    frames: [],
    world: { me: SIGNED_OUT },
    draw: async (page) => {
      // The chats are what the app opens with; asked for signed out, Cloudflare Access's server answers 401.
      await page.route("**/api/sessions", (r) => r.fulfill({ status: 401, json: { error: { code: "unauthenticated", message: "Sign in." } } }));
      await page.goto("/");
      await expect(page.getByRole("main", { name: "Sign in" }).getByText("Sign in to Warpcore.")).toBeVisible();
    },
  },
  {
    // U-26: nothing could load. The focus frame with a critical empty state, and Try again.
    name: "shell-cant-reach",
    area: "shell",
    screen: "cant-reach",
    kind: "undrawn",
    brief: "U-26",
    frames: [],
    draw: async (page) => {
      await page.route("**/api/sessions", (r) => r.abort("connectionrefused"));
      await page.goto("/");
      await expect(page.getByRole("main", { name: "Can't reach Warpcore" }).getByText("Can't reach Warpcore.")).toBeVisible();
    },
  },
  {
    // States 04: the app loading. The shell stands; the page shows its head and five skeleton rows. The drawn
    // `Syncing // 3 agents` strip is left out: nothing like it is known while loading.
    name: "shell-loading",
    area: "shell",
    screen: "loading",
    kind: "drawn",
    frames: ["51:6352", "53:8419"],
    draw: async (page) => {
      // The start's first answer never comes, so the picture holds the loading state.
      await page.route("**/api/sessions", () => new Promise(() => {}));
      await page.goto("/tasks");
      await expect(page.locator('[data-slot="skeleton"][data-variant="row"]')).toHaveCount(5);
      await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible();
    },
  },
  {
    // U-04: what waits on the person. A desktop's one block at the top of the content; a phone's yellow strip.
    name: "shell-needs-you",
    area: "shell",
    screen: "needs-you",
    kind: "undrawn",
    brief: "U-04",
    frames: ["38:756", "37:666"],
    sizes: ["phone", "desktop", "medium"],
    // It sits over a section's content, which the lanes rebuild.
    sean: "after-merge",
    draw: async (page, at) => {
      await page.goto("/docs");
      await expect(page.getByText("OPAQUE login migration")).toBeVisible();
      if (at.size.name === "phone") await expect(page.locator('[data-slot="accessory"][data-tone="needs-you"]')).toContainText("Review // 006 files // +1");
      else await expect(page.locator('[data-slot="needs-you"]')).toContainText("006 files changed // +");
    },
  },
  {
    // Warpcore 8: on Docs and Settings the desktop's block stands in the page's content column, not across the page.
    name: "shell--needs-you-settings",
    area: "shell",
    screen: "needs-you-settings",
    kind: "undrawn",
    brief: "Warpcore 8",
    frames: ["38:756"],
    sizes: ["desktop"],
    draw: async (page) => {
      await page.goto("/settings/models");
      await expect(page.locator('[data-slot="needs-you"]')).toContainText("006 files changed // +");
    },
  },
  {
    name: "shell--needs-you-doc",
    area: "shell",
    screen: "needs-you-doc",
    kind: "undrawn",
    brief: "Warpcore 8",
    frames: ["38:756"],
    sizes: ["desktop"],
    draw: async (page) => {
      await page.goto(`/docs/${DOC.migration}`);
      await expect(page.getByRole("heading", { name: "OPAQUE login migration" }).first()).toBeVisible();
      await expect(page.locator('[data-slot="needs-you"]')).toContainText("006 files changed // +");
    },
  },
  {
    // U-04: the Monitor's banner, on every screen; warning while something is paused.
    name: "shell-monitor",
    area: "shell",
    screen: "monitor",
    kind: "undrawn",
    brief: "U-04",
    frames: [],
    sean: "after-merge",
    world: { attention: MONITOR, tasks: TASKS_NOT_WAITING },
    draw: async (page) => {
      await page.goto("/docs");
      await expect(page.getByText("OPAQUE login migration")).toBeVisible();
      await expect(page.locator("[data-monitor-banner]")).toContainText("002 paused // 001 flagged");
    },
  },
  {
    // U-04: a phone's strip near the cap: neutral, put away until the next reply.
    name: "shell-strip-spend",
    area: "shell",
    screen: "strip-spend",
    kind: "undrawn",
    brief: "U-04",
    frames: ["37:666"],
    sizes: ["phone"],
    sean: "after-merge",
    world: { spend: NEAR_CAP, tasks: TASKS_NOT_WAITING },
    draw: async (page) => {
      await page.goto("/docs");
      await expect(page.getByText("OPAQUE login migration")).toBeVisible();
      await expect(page.locator('[data-slot="accessory"]')).toContainText("Near today's cap");
    },
  },
  {
    // The top bar with everything it can carry: spend paused, an update on offer, tasks that need you.
    name: "shell-top-bar-paused",
    area: "shell",
    screen: "top-bar-paused",
    kind: "undrawn",
    brief: "U-01",
    // Nearest: the bar of Desktop 01 and Desktop 11.
    frames: ["38:756", "38:3768"],
    // A phone has no top bar: its rows carry the Tasks tab and Settings, and its one strip the most pressing notice.
    sizes: ["desktop", "medium", "phone"],
    // What sits under the bar is still today's, so this waits for the screens that fill it.
    sean: "after-merge",
    world: { spend: PAUSED, updates: UPDATE_OFFERED },
    draw: async (page, at) => {
      // On a phone Spend is a pushed screen with only a way back, so its rows are shown over Docs.
      const phone = at.size.name === "phone";
      await page.goto(phone ? "/docs" : "/spend");
      const sections = page.getByRole("navigation", { name: "Sections" });
      // On a phone a task waiting on the person outranks spend in the strip (Warpcore U-04): the strip is yellow.
      if (phone) {
        await expect(page.locator('[data-slot="accessory"][data-tone="needs-you"]')).toBeVisible();
        // The picture is of the phone's new critical banner over the Docs list, so both have drawn first.
        await expect(page.getByText("Today's spend cap is reached.")).toBeVisible();
        await expect(page.getByRole("button", { name: "Open Spend" })).toBeVisible();
        await expect(page.getByRole("region", { name: "Docs" }).getByRole("listitem").first()).toBeVisible();
      } else await expect(page.getByRole("link", { name: /^Spend \/\/ paused/ })).toBeVisible();
      await expect(page.getByRole("button", { name: "Settings, update ready" })).toBeVisible();
      await expect(sections.getByRole("link", { name: "Tasks, 2 need you" })).toBeVisible();
      if (!phone) await expect(page.getByRole("region", { name: "Spend", exact: true }).first().getByRole("group", { name: "Daily cap" })).toContainText("$10.00");
    },
  },
  {
    // The phone's chrome as Mobile 06 draws it: the lockup and Settings, Search, the tab bar, create, and the running task's strip.
    // At 844 × 390 the side rail (U-03, cross-app §14); from 600 wide the top bar.
    name: "shell-phone-chrome",
    area: "shell",
    screen: "phone-chrome",
    kind: "drawn",
    frames: ["37:666", "53:7124"],
    sizes: ["phone", "short", "medium", "desktop"],
    // It sits over the Tasks list, which lane A rebuilds.
    sean: "after-merge",
    // As drawn: the running task's strip. A task waiting on the person would take the strip (U-04: shell-needs-you).
    world: { tasks: TASKS_NOT_WAITING },
    draw: async (page, at) => {
      await tasksList(page);
      if (at.size.name === "phone" || at.size.name === "short") await expect(page.locator('[data-slot="accessory"]')).toContainText("Running");
    },
  },
  {
    // States 02: scrolled. The small centred title, the tab bar shrunk to the active tab, the strip in the bottom row, the hairline.
    // The frame minimizes once the list's column scrolls; today's Tasks list scrolls inside itself, so this is right once lane A's list is the column.
    name: "shell-scrolled",
    area: "shell",
    screen: "scrolled",
    kind: "drawn",
    frames: ["51:5902", "53:8378"],
    sizes: ["phone"],
    sean: "after-merge",
    draw: async (page) => {
      await tasksList(page);
      await page.locator('[data-slot="app-frame-main"]').evaluate((main) => {
        for (const el of [main, ...main.querySelectorAll<HTMLElement>("*")]) {
          if (el.scrollHeight > el.clientHeight + 8 && getComputedStyle(el).overflowY !== "visible") {
            el.scrollTop = el.scrollHeight;
            el.dispatchEvent(new Event("scroll"));
          }
        }
      });
    },
  },
  {
    // States 03: quick create, held open over the Tasks list. Create turns into a primary Close.
    name: "shell-quick-create",
    area: "shell",
    screen: "quick-create",
    kind: "drawn",
    frames: ["51:6120", "53:8396"],
    sizes: ["phone"],
    sean: "after-merge",
    draw: async (page) => {
      await tasksList(page);
      // Held, as the frame draws it: from the keyboard the menu would open with a row picked.
      const create = (await page.locator('[data-slot="app-frame-bottom-row"] [aria-haspopup="menu"]').boundingBox())!;
      await page.mouse.move(create.x + create.width / 2, create.y + create.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(800);
      await page.mouse.up();
      await expect(page.getByRole("menu", { name: "Create" }).getByRole("menuitem")).toHaveCount(3);
    },
  },
  {
    // A folded iPhone Duo (382 × 580): the side rail. For the builders only: the scene borrows the medium size, which never goes to Sean, and sets its own.
    name: "shell-duo-folded",
    area: "shell",
    screen: "duo-folded",
    kind: "undrawn",
    brief: "U-03",
    frames: ["37:666"],
    sizes: ["medium"],
    sean: "after-merge",
    draw: async (page) => {
      await page.setViewportSize({ width: 382, height: 580 });
      await tasksList(page);
      await expect(page.locator('[data-slot="tab-bar"]')).toHaveAttribute("data-orientation", "vertical");
    },
  },
];
