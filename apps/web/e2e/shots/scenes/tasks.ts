import { expect, type Page } from "@playwright/test";
import type { Scene } from "../support/scene";
import { EMPTY, TASK } from "../world";
import { DETAIL_STATES, ENDED_STATES } from "../world/tasks";

/** Tasks: the list and its filters, and a task in each state, from the form to the review. */

const tasksPlace = (page: Page) => page.getByRole("region", { name: "Tasks" });

/** From the Tasks list, as a person gets there: the task opens at its own address, beside the list where there's room. */
async function openTask(page: Page, taskId: string) {
  await page.goto("/tasks");
  await tasksPlace(page).locator(`[data-task="${taskId}"]`).getByRole("link").click();
  await expect(page).toHaveURL(`/tasks/${taskId}`);
}

export const scenes: Scene[] = [
  {
    name: "task-new",
    area: "tasks",
    screen: "new",
    kind: "drawn",
    frames: ["37:1377", "38:2387"],
    draw: async (page) => {
      // The form over the Tasks list, as the create button opens it, with a chat picked.
      await page.goto("/tasks/new");
      const form = page.getByRole("dialog", { name: "New task" });
      await form.getByRole("button", { name: "Chat New chat" }).click();
      await page.getByRole("dialog", { name: "Chat" }).getByRole("option").nth(1).click();
      await form.getByRole("textbox", { name: "Task" }).fill("Archive decisions older than a year\n- move them to decisions/archive\n- update the index");
      await expect(form.getByRole("textbox", { name: "Repo" })).not.toHaveValue("");
    },
  },
  {
    name: "task-plan",
    area: "tasks",
    screen: "plan",
    kind: "undrawn",
    brief: "U-12",
    frames: [],
    draw: async (page) => {
      await openTask(page, TASK.token);
      await expect(page.getByRole("list", { name: "Plan" }).getByRole("textbox", { name: "Step 1" })).toHaveValue("find where the token is read");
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
    draw: async (page) => {
      await openTask(page, TASK.opaque);
      await expect(page.getByRole("region", { name: /^Awaiting your review/ })).toBeVisible();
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
      await expect(page.getByRole("region", { name: "Monitor // BND-001 // MON-0007" })).toBeVisible();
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
      await expect(page.getByText("That task isn't here any more.")).toBeVisible();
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
        await page.getByRole("region", { name: "Changes" }).getByRole("button", { name: "server/auth/login.ts" }).click();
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
    draw: async (page) => {
      await page.goto("/tasks");
      await expect(tasksPlace(page).getByRole("listitem")).toHaveCount(7);
    },
  },
  {
    name: "tasks-needs-you",
    area: "tasks",
    screen: "needs-you",
    kind: "drawn",
    frames: ["37:666", "38:756"],
    draw: async (page) => {
      await page.goto("/tasks");
      const show = tasksPlace(page).getByRole("group", { name: "Show" });
      await show.getByRole("radio", { name: "Needs you" }).or(show.getByRole("button", { name: "Needs you" })).click();
      await expect(tasksPlace(page).getByRole("listitem")).toHaveCount(2);
    },
  },
  {
    name: "tasks-empty",
    area: "tasks",
    screen: "empty",
    kind: "undrawn",
    brief: "U-15",
    // Nearest: nothing waiting (M12, D06). No frame shows no tasks at all.
    frames: ["37:1714", "38:2706"],
    world: EMPTY,
    draw: async (page) => {
      await page.goto("/tasks");
      await expect(tasksPlace(page)).toContainText("No tasks yet");
    },
  },
];
