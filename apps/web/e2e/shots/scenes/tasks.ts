import { expect, type Page } from "@playwright/test";
import { conversation, openPanel, type Scene } from "../support/scene";
import { EMPTY, SESSION, TASK } from "../world";

/** Tasks: the list and its filters, and a task in each state, from the form to the review. */

const tasksPlace = (page: Page) => page.getByRole("region", { name: "Tasks" });

/** From the Tasks list, as a person gets there: the task opens at its own address, beside the list where there's room. */
async function openTask(page: Page, taskId: string) {
  await page.goto("/tasks");
  await tasksPlace(page).locator(`[data-task="${taskId}"]`).getByRole("button").click();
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
    area: "tasks",
    screen: "plan",
    kind: "undrawn",
    brief: "U-12",
    frames: [],
    draw: async (page) => {
      await conversation(page, SESSION.vale);
      await openPanel(page);
      await expect(page.getByRole("list", { name: "Plan" }).getByRole("textbox", { name: "Step 1" })).toHaveValue("find where the token is read");
    },
  },
  {
    name: "task-question",
    area: "tasks",
    screen: "question",
    kind: "undrawn",
    brief: "U-13",
    // Nearest: a task waiting on you (M07, D01).
    frames: ["37:944", "38:756"],
    draw: async (page) => {
      await openTask(page, TASK.popover);
      await expect(page.locator("[data-prompt]").filter({ hasText: "Can I add @axe-core/playwright" }).first()).toBeVisible();
    },
  },
  {
    name: "task-running",
    area: "tasks",
    screen: "running",
    kind: "drawn",
    frames: ["37:1425", "38:1585"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openTask(page, TASK.drift);
      await expect(page.getByRole("region", { name: "Steps" })).toContainText("Read the visual QA config");
    },
  },
  {
    name: "task-review",
    area: "tasks",
    screen: "review",
    kind: "drawn",
    frames: ["37:1180", "38:1252"],
    draw: async (page) => {
      await page.goto(`/tasks/${TASK.opaque}/review`);
      const changes = page.getByRole("region", { name: "Changes" });
      await changes.getByRole("button", { name: /server\/auth\/login\.ts/ }).click();
      await expect(changes.getByLabel("Diff")).toContainText("envelopes.has(account.id)");
    },
  },
  {
    name: "task-failed",
    area: "tasks",
    screen: "failed",
    kind: "drawn",
    frames: ["37:1508", "38:1928"],
    draw: async (page) => {
      await openTask(page, TASK.audit);
      await expect(page.getByRole("region", { name: "Steps" })).toContainText("Scan the lockfiles");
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
