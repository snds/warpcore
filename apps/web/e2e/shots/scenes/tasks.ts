import { expect, type Locator, type Page } from "@playwright/test";
import type { Scene } from "../support/scene";
import { EMPTY, TASK } from "../world";
import { CAPPED, DETAIL_STATES, ENDED_STATES, MONITOR_REVIEW, REFUSED, TASKS_NOT_WAITING } from "../world/tasks";

/** Tasks: the list and its filters, and a task in each state, from the form to the review. */

const tasksPlace = (page: Page) => page.getByRole("region", { name: "Board" });

/** From the Tasks list, as a person gets there: the task opens at its own address, beside the list where there's room. */
async function openTask(page: Page, taskId: string) {
  await page.goto("/tasks");
  await tasksPlace(page).locator(`[data-task="${taskId}"]`).getByRole("link").click();
  await expect(page).toHaveURL(`/tasks/${taskId}`);
}

/**
 * A row dragged sideways by `dx` with synthetic pointer events, as a finger would, starting clear of the screen's back
 * edge. (A mouse drag on the row's link would start the browser's own link drag instead.)
 */
export async function swipe(page: Page, taskId: string, dx: number) {
  const row = page.locator(`[data-swipe-task="${taskId}"]`);
  const box = (await row.boundingBox())!;
  await row.locator('[data-slot="swipe-row-content"]').evaluate(
    (el, { x, y, dx }) => {
      const fire = (type: string, at: number) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, button: type === "pointermove" ? -1 : 0, clientX: at, clientY: y }));
      fire("pointerdown", x);
      for (let step = 1; step <= 8; step++) fire("pointermove", x + (dx * step) / 8);
      fire("pointerup", x + dx);
    },
    { x: box.x + box.width / 2, y: box.y + box.height / 2, dx },
  );
}

/** New task, as the create button opens it: a dialog over the list from 600 px, its own screen on a phone. */
async function newTask(page: Page) {
  await page.goto("/tasks");
  await expect(tasksPlace(page)).toBeVisible();
  // The page head's New task: in the top bar from 600 px, beside the title on a phone.
  await page.getByRole("button", { name: "New task", exact: true }).filter({ visible: true }).first().click();
  const form = page.getByRole("form", { name: "New task" });
  await expect(form.getByRole("textbox", { name: "Task" })).toBeFocused();
  await expect(form.getByRole("textbox", { name: "Budget cap" })).not.toHaveValue("");
  return form;
}

async function pickChat(page: Page, form: Locator, title: string) {
  await form.getByRole("button", { name: /^Chat / }).click();
  await page.getByRole("dialog", { name: "Chat" }).getByRole("option", { name: new RegExp(title) }).click();
  await expect(form.getByRole("button", { name: `Chat ${title}` })).toBeVisible();
}

/** The Monitor's review, from the Tasks page head's way in, which stays after the banner is put away. */
async function monitorReview(page: Page) {
  await page.goto("/tasks");
  await page.getByRole("button", { name: /^Monitor( · 0*4|, 4 to review)?$/ }).filter({ visible: true }).first().click();
  const review = page.getByRole("dialog", { name: "Monitor" });
  await expect(review.getByRole("list", { name: "Flagged" })).toBeVisible();
  return review;
}

export const scenes: Scene[] = [
  {
    name: "task-new",
    area: "tasks",
    screen: "new-task",
    kind: "drawn",
    frames: ["37:1377", "38:2387"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      // As the create button opens it: over the list on a desktop, its own screen on a phone. A chat picked, the
      // task typed, its repo filled from the chat's latest task, and focus back in Task, as Mobile 09 draws it.
      const form = await newTask(page);
      await pickChat(page, form, "Vale decisions index");
      await expect(form.getByRole("textbox", { name: "Repo" })).toHaveValue("https://github.com/snds/vale.git");
      await form.getByRole("textbox", { name: "Task" }).fill("Rotate the Vale IMAP token");
      await expect(form.getByRole("textbox", { name: "Budget cap" })).toHaveValue("2.00");
      await form.getByRole("textbox", { name: "Task" }).focus();
    },
  },
  {
    name: "tasks--new-task-chat-picker",
    area: "tasks",
    screen: "new-task-chat-picker",
    kind: "undrawn",
    brief: "U-11",
    frames: ["37:1377", "38:2387"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      const form = await newTask(page);
      await form.getByRole("textbox", { name: "Task" }).fill("Rotate the Vale IMAP token");
      await form.getByRole("button", { name: "Chat New chat" }).click();
      await expect(page.getByRole("dialog", { name: "Chat" }).getByRole("option").first()).toHaveText(/New chat/);
    },
  },
  {
    name: "tasks--new-task-refused",
    area: "tasks",
    screen: "new-task-refused",
    kind: "undrawn",
    brief: "U-11",
    frames: ["37:1377", "38:2387"],
    sizes: ["phone", "desktop", "medium"],
    world: { refuseNewTask: REFUSED },
    draw: async (page) => {
      const form = await newTask(page);
      await pickChat(page, form, "Vale decisions index");
      await form.getByRole("textbox", { name: "Task" }).fill("Rotate the Vale IMAP token");
      await expect(form.getByRole("textbox", { name: "Repo" })).toHaveValue("https://github.com/snds/vale.git");
      await form.getByRole("textbox", { name: "Task" }).press("ControlOrMeta+Enter");
      await expect(form.getByRole("alert").filter({ hasText: REFUSED })).toBeVisible();
      await form.getByRole("alert").filter({ hasText: REFUSED }).scrollIntoViewIfNeeded();
    },
  },
  {
    name: "tasks--new-task-from-this-one",
    area: "tasks",
    screen: "new-task-from-this-one",
    kind: "undrawn",
    brief: "U-11",
    frames: ["37:1377", "38:2387"],
    sizes: ["phone", "desktop", "medium"],
    world: ENDED_STATES,
    draw: async (page, at) => {
      await openTask(page, TASK.halted);
      await page.getByRole("button", { name: "New task from this one" }).click();
      const form = page.getByRole("form", { name: "New task" });
      const plan = form.getByRole("group", { name: "Plan" });
      await expect(plan).toContainText(/steps · from Rename the vault fields/i);
      // What this screen adds is the plan's row, at the foot of the form: in view, with Plan under it. A phone's top
      // row (close and Plan) steps aside once the screen scrolls, so there the picture is of the form as it opens.
      if (at.size.name === "phone") return;
      await plan.scrollIntoViewIfNeeded();
      const dialogBody = page.locator('[data-slot="dialog-scroll"]');
      if (await dialogBody.count()) await dialogBody.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    },
  },
  {
    name: "task-plan",
    area: "tasks",
    screen: "plan",
    kind: "undrawn",
    brief: "U-12",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openTask(page, TASK.token);
      await expect(page.getByRole("list", { name: "Plan" }).getByRole("textbox", { name: "Step 1" })).toHaveValue("find where the token is read");
      await expect(page.getByRole("group", { name: "Context" })).toBeVisible();
    },
  },
  {
    name: "tasks--plan-start-off",
    area: "tasks",
    screen: "plan-start-off",
    kind: "undrawn",
    brief: "U-12",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    world: { tasksUnavailable: true },
    draw: async (page) => {
      await openTask(page, TASK.token);
      await expect(page.getByText("Tasks can't run on this server yet.")).toBeVisible();
    },
  },
  {
    name: "tasks--plan-cancel-confirm",
    area: "tasks",
    screen: "plan-cancel-confirm",
    kind: "undrawn",
    brief: "U-12",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openTask(page, TASK.token);
      await page.getByRole("button", { name: "Cancel task" }).click();
      const ask = page.getByRole("alertdialog", { name: "Cancel this task?" }).or(page.getByRole("dialog", { name: "Cancel this task?" }));
      await expect(ask.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    },
  },
  {
    name: "task-question",
    area: "tasks",
    screen: "detail-question",
    kind: "undrawn",
    brief: "U-13",
    // Nearest: a task waiting on you (M07, D01).
    frames: ["37:944", "38:756"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openTask(page, TASK.popover);
      const prompt = page.getByRole("group", { name: "Question from the task" });
      await expect(prompt).toContainText("Can I add @axe-core/playwright");
      // Deny takes focus on arrival; the picture is of the screen as it opens.
      await expect(prompt.getByRole("button", { name: "Deny" })).toBeFocused();
    },
  },
  {
    name: "task-running",
    area: "tasks",
    screen: "detail-running",
    kind: "drawn",
    frames: ["37:1425", "38:1585"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openTask(page, TASK.drift);
      await expect(page.getByRole("region", { name: "Activity" })).toContainText("Running tests: 41 of 57");
    },
  },
  {
    name: "tasks--detail-needs-you",
    area: "tasks",
    screen: "detail-needs-you",
    kind: "drawn",
    frames: ["37:944", "38:756"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      await openTask(page, TASK.opaque);
      // On a phone the bottom row's Review changes says it (Mobile 07): no block.
      if (at.size.name === "phone") await expect(page.getByRole("button", { name: "Review changes" })).toBeVisible();
      else await expect(page.getByRole("region", { name: /^Waiting for your review/ })).toBeVisible();
      await expect(page.getByRole("region", { name: "Steps" })).toContainText(/run the full test suite/i);
    },
  },
  {
    name: "tasks--detail-hold",
    area: "tasks",
    screen: "detail-hold",
    kind: "undrawn",
    brief: "U-14",
    frames: ["37:944", "38:756"],
    sizes: ["phone", "desktop", "medium"],
    world: DETAIL_STATES,
    draw: async (page) => {
      await openTask(page, TASK.held);
      await expect(page.getByRole("region", { name: "Monitor · BND-001 · MON-0007" })).toBeVisible();
    },
  },
  {
    name: "tasks--detail-paused-game",
    area: "tasks",
    screen: "detail-paused-game",
    kind: "undrawn",
    brief: "U-14",
    frames: ["37:1425", "38:1585"],
    sizes: ["phone", "desktop", "medium"],
    world: DETAIL_STATES,
    draw: async (page) => {
      await openTask(page, TASK.game);
      await expect(page.getByRole("region", { name: "Task", exact: true }).getByRole("img", { name: /^Paused while the desktop games/ })).toBeVisible();
    },
  },
  {
    name: "tasks--detail-stopping",
    area: "tasks",
    screen: "detail-stopping",
    kind: "undrawn",
    brief: "U-14",
    frames: ["37:1425", "38:1585"],
    sizes: ["phone", "desktop", "medium"],
    world: DETAIL_STATES,
    draw: async (page) => {
      await openTask(page, TASK.stopping);
      await expect(page.getByRole("region", { name: "Activity" })).toContainText("Stop asked");
    },
  },
  {
    name: "tasks--detail-gone",
    area: "tasks",
    screen: "detail-gone",
    kind: "undrawn",
    brief: "U-15",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await page.goto(`/tasks/${TASK.gone}`);
      await expect(page.getByText("That task isn't here any more")).toBeVisible();
    },
  },
  {
    name: "task-review",
    area: "tasks",
    screen: "review",
    kind: "drawn",
    frames: ["37:1180", "38:1252"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      await page.goto(`/tasks/${TASK.opaque}/review`);
      const diff = page.getByRole("region", { name: /^Diff of / });
      if (at.narrow) {
        // One column, as Mobile 08 draws it: the files first, the first one's diff under them.
        await expect(diff).toContainText("loginStart");
      } else {
        // As Desktop 02 draws it: the second file chosen, its diff beside the list.
        await page.getByRole("region", { name: "Changes" }).getByRole("button", { name: "server/auth/login.ts", exact: true }).click();
        await expect(diff).toContainText("envelopes.has(account.id)");
      }
      await expect(page.getByRole("button", { name: "Open pull request" })).toBeVisible();
    },
  },
  {
    name: "tasks--review-blocked",
    area: "tasks",
    screen: "review-blocked",
    kind: "undrawn",
    brief: "U-15",
    frames: ["37:1180", "38:1252"],
    sizes: ["phone", "desktop", "medium"],
    world: ENDED_STATES,
    draw: async (page) => {
      await page.goto(`/tasks/${TASK.blocked}/review`);
      await expect(page.getByText("Only GitHub repos can take changes from here yet.", { exact: false })).toBeVisible();
      await expect(page.getByRole("button", { name: "Approve" })).toHaveAttribute("aria-disabled", "true");
    },
  },
  {
    name: "tasks--review-reject-confirm",
    area: "tasks",
    screen: "review-reject-confirm",
    kind: "undrawn",
    brief: "U-15",
    frames: ["37:1180", "38:1252"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await page.goto(`/tasks/${TASK.opaque}/review`);
      await expect(page.getByRole("region", { name: /^Diff of / })).toBeVisible();
      // A plain click event: Playwright's own scroll-into-view moves the phone's detail column under its bottom row,
      // which a tap never does.
      await page.getByRole("button", { name: "Reject" }).dispatchEvent("click");
      const ask = page.getByRole("alertdialog", { name: "Reject these changes?" }).or(page.getByRole("dialog", { name: "Reject these changes?" }));
      await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
    },
  },
  {
    name: "task-failed",
    area: "tasks",
    screen: "detail-failed",
    kind: "drawn",
    frames: ["37:1508", "38:1928"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openTask(page, TASK.audit);
      await expect(page.getByRole("alert").filter({ hasText: "Failed" })).toContainText("The task reached its spend cap.");
      await expect(page.getByRole("region", { name: "Steps" })).toContainText("Scan the lockfiles");
    },
  },
  {
    name: "tasks--detail-done",
    area: "tasks",
    screen: "detail-done",
    kind: "undrawn",
    brief: "U-15",
    // Nearest: a task that ended (M11, D04).
    frames: ["37:1508", "38:1928"],
    sizes: ["phone", "desktop", "medium"],
    world: ENDED_STATES,
    draw: async (page) => {
      await openTask(page, TASK.shipped);
      await expect(page.getByRole("link", { name: "Pull request" })).toBeVisible();
      await expect(page.getByRole("region", { name: "Changes" }).getByRole("listitem")).toHaveCount(2);
    },
  },
  {
    name: "tasks--detail-stopped",
    area: "tasks",
    screen: "detail-stopped",
    kind: "undrawn",
    brief: "U-15",
    frames: ["37:1508", "38:1928"],
    sizes: ["phone", "desktop", "medium"],
    world: ENDED_STATES,
    draw: async (page) => {
      await openTask(page, TASK.halted);
      await expect(page.getByRole("region", { name: "Changes" }).getByRole("listitem")).toHaveCount(1);
      await expect(page.getByRole("region", { name: "Steps" })).toContainText("Not run");
    },
  },
  {
    name: "tasks",
    area: "tasks",
    screen: "list",
    kind: "drawn",
    frames: ["37:666", "38:756"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      await page.goto("/tasks");
      await expect(tasksPlace(page).getByRole("listitem")).toHaveCount(7);
      await expect(page.getByRole("radio", { name: /^All/ })).toBeVisible();
      // Desktop 01: the first row is chosen, and the task that waits stands beside the list.
      if (!at.narrow) await expect(page.getByRole("region", { name: /^Waiting for your review/ })).toBeVisible();
    },
  },
  {
    name: "tasks-needs-you",
    area: "tasks",
    screen: "list-waiting",
    kind: "undrawn",
    brief: "U-15",
    // Nearest: the list (M06, D01). The Board's state chips are gone, so this is the Board with two waiting.
    frames: ["37:666", "38:756"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      // The Board has no state chips now: what waits on the person stands first, with its Needs you word.
      await page.goto("/tasks");
      // (A phone's rows say what waits in their own words, review 6 files, so the order is the check.)
      await expect(tasksPlace(page).getByRole("listitem").nth(0)).toContainText("Migrate vault login to OPAQUE");
      await expect(tasksPlace(page).getByRole("listitem").nth(1)).toContainText("Promote Popover");
      if (!at.narrow) await expect(page.getByRole("region", { name: /^Waiting for your review/ })).toBeVisible();
    },
  },
  {
    name: "tasks--list-nothing-waiting",
    area: "tasks",
    screen: "list-nothing-waiting",
    kind: "drawn",
    frames: ["37:1714", "38:2706"],
    world: { tasks: TASKS_NOT_WAITING },
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      await page.goto("/tasks");
      await expect(tasksPlace(page).getByRole("listitem").first()).toBeVisible();
      await expect(tasksPlace(page).getByRole("listitem").filter({ hasText: "Needs you" })).toHaveCount(0);
      // Beside the Board, the first row's task: the one running.
      if (!at.narrow) await expect(page.getByRole("heading", { name: "Add baseline drift check", level: 1 })).toBeVisible();
    },
  },
  {
    name: "tasks-empty",
    area: "tasks",
    screen: "list-empty",
    kind: "undrawn",
    brief: "U-15",
    // Nearest: nothing waiting (M12, D06). No frame shows no tasks at all.
    frames: ["37:1714", "38:2706"],
    world: EMPTY,
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await page.goto("/tasks");
      await expect(tasksPlace(page)).toContainText("No tasks yet");
    },
  },
  {
    name: "tasks--list-planned",
    area: "tasks",
    screen: "list-planned",
    kind: "undrawn",
    brief: "U-15",
    frames: ["37:666", "38:756"],
    // Desktop shows the plan beside the list, which A4 rebuilds: Sean's desktop picture waits for it.
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await page.goto("/tasks");
      // One planned task in the Board, its row saying so.
      await expect(tasksPlace(page).getByRole("listitem").filter({ hasText: "Planned" })).toHaveCount(1);
    },
  },
  {
    name: "tasks--list-loading",
    area: "tasks",
    screen: "list-loading",
    kind: "undrawn",
    brief: "U-15",
    // Nearest: States 04, the loading list.
    frames: ["51:6352"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      // The list's read never answers; everything else does.
      await page.route(/\/api\/tasks$/, () => undefined);
      await page.goto("/tasks");
      await expect(tasksPlace(page).locator('[data-slot="skeleton"]').first()).toBeVisible();
    },
  },
  {
    name: "tasks--list-failed",
    area: "tasks",
    screen: "list-failed",
    kind: "undrawn",
    brief: "U-15",
    frames: ["37:666", "38:756"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      // The first read answers; the next one fails, and the last good list stays under the Banner.
      let reads = 0;
      await page.route(/\/api\/tasks$/, (route) => (reads++ === 0 ? route.fallback() : route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "The server is starting." } } })));
      await page.goto("/tasks");
      await expect(tasksPlace(page).getByRole("listitem")).toHaveCount(7);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(tasksPlace(page).getByRole("alert").filter({ hasText: "Tasks couldn't be loaded" })).toBeVisible();
    },
  },
  {
    name: "tasks--list-unreadable",
    area: "tasks",
    screen: "list-unreadable",
    kind: "undrawn",
    brief: "U-15",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await page.route(/\/api\/tasks$/, (route) => route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "The server is starting." } } }));
      await page.goto("/tasks");
      await expect(tasksPlace(page)).toContainText("Tasks couldn't be loaded");
    },
  },
  {
    name: "tasks--list-capped",
    area: "tasks",
    screen: "list-capped",
    kind: "undrawn",
    brief: "U-15",
    frames: ["37:666", "38:756"],
    world: CAPPED,
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await page.goto("/tasks");
      await expect(tasksPlace(page).getByRole("listitem")).toHaveCount(200);
    },
  },
  {
    name: "tasks--swipe",
    area: "tasks",
    screen: "swipe",
    kind: "drawn",
    frames: ["51:5677"],
    sizes: ["phone"],
    draw: async (page) => {
      // States 01, row 1: swiped right, the yellow Review that only opens the review.
      await page.goto("/tasks");
      await swipe(page, TASK.opaque, 120);
      await expect(page.locator(`[data-swipe-task="${TASK.opaque}"]`)).toHaveAttribute("data-open", "leading");
    },
  },
  {
    name: "tasks--swipe-stop",
    area: "tasks",
    screen: "swipe-stop",
    kind: "drawn",
    frames: ["51:5677"],
    sizes: ["phone"],
    draw: async (page) => {
      // States 01, row 2: swiped left, Stop. There's no Pause, and Stop doesn't run on a full swipe.
      await page.goto("/tasks");
      await swipe(page, TASK.drift, -120);
      await expect(page.locator(`[data-swipe-task="${TASK.drift}"]`)).toHaveAttribute("data-open", "trailing");
    },
  },
  {
    // U-05: what the session monitor paused and flagged, a dialog on a desktop and a full-height sheet on a phone.
    name: "tasks--monitor-review",
    area: "tasks",
    screen: "monitor-review",
    kind: "undrawn",
    brief: "U-05",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    world: { tasks: TASKS_NOT_WAITING, attention: MONITOR_REVIEW },
    draw: async (page) => {
      const review = await monitorReview(page);
      await expect(review.getByText("Monitor · 2 paused · 2 flagged")).toBeVisible();
    },
  },
  {
    // U-05: everything it held cleared while the review was open.
    name: "tasks--monitor-empty",
    area: "tasks",
    screen: "monitor-empty",
    kind: "undrawn",
    brief: "U-05",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    world: { tasks: TASKS_NOT_WAITING, attention: MONITOR_REVIEW },
    draw: async (page) => {
      const review = await monitorReview(page);
      // The monitor's next look finds nothing held; coming back to the window looks at once.
      await page.route("**/api/monitor/attention", (route) => route.fulfill({ json: { paused: [], flagged: [] } }));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(review.getByText("Nothing held")).toBeVisible();
    },
  },
];
