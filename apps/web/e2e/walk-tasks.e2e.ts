import { expect, test } from "@playwright/test";
import { baseTask, detail, LIST, listId, newFake, open, openList, place, propose, askQuestion, row, TASK } from "./support/tasks-api";
import { walk } from "./support/walk";

/**
 * The top tasks of the task screens (design/screens/SCR-tasks, SCR-task and
 * SCR-task-review), each done from a fresh screen on realistic data and counted against its
 * brief's step target. On a laptop, where all four are used. Runs in CI, never on Windows.
 */
test.use({ viewport: { width: 1440, height: 900 } });

/* ── The Board, /tasks ── */

test("TASK-SCR-tasks.1: see every task by state", async ({ page }) => {
  await openList(page, "/tasks", LIST);
  const w = walk("SCR-tasks", "TASK-SCR-tasks.1");
  // Every task is on the Board on arrival, what waits on the person first; Done says how many it holds.
  await expect(row(page)).toHaveCount(LIST.length - 1);
  await expect(place(page).getByRole("heading", { name: "Done 1" })).toBeVisible();
  await expect(row(page).first()).toContainText("Question thing");
  for (const title of ["Review thing", "Running thing", "Planned thing", "Paused thing"]) await expect(place(page)).toContainText(title);
  w.done();
});

test("TASK-SCR-tasks.2: open the one that needs me", async ({ page }) => {
  await openList(page, "/tasks", LIST);
  const w = walk("SCR-tasks", "TASK-SCR-tasks.2");
  await w.click(row(page).first().getByRole("link", { name: "Question thing", exact: true }));
  await expect(page).toHaveURL(new RegExp(`/tasks/${listId(4)}$`));
  await expect(detail(page)).toContainText("Can I install vitest?");
  w.done();
});

/* ── A task, /tasks/<id> ── */

test("TASK-SCR-task.1: see where the task is", async ({ page }) => {
  await open(page, `/tasks/${TASK}`, newFake(baseTask({ state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 })));
  const w = walk("SCR-task", "TASK-SCR-task.1");
  await expect(detail(page).getByText(/^Working · snds\/hello · main$/)).toBeVisible();
  await expect(detail(page).locator("[data-part=run]")).toContainText("step 1 of 2");
  w.done();
});

test("TASK-SCR-task.2: answer its question or approve its plan", async ({ page }) => {
  const fake = newFake(baseTask({ state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 }));
  askQuestion(fake);
  await open(page, `/tasks/${TASK}`, fake);
  const w = walk("SCR-task", "TASK-SCR-task.2");
  const prompt = detail(page).getByRole("group", { name: "Question" });
  await expect(prompt).toContainText("Can I install vitest?");
  await w.click(prompt.getByRole("button", { name: "Allow once" }));
  await expect.poll(() => fake.sent.at(-1)).toEqual({ path: "answer", body: { how: "once" } });
  w.done();
});

test("TASK-SCR-task.3: stop it", async ({ page }) => {
  const fake = newFake(baseTask({ state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000 }));
  await open(page, `/tasks/${TASK}`, fake);
  const w = walk("SCR-task", "TASK-SCR-task.3");
  await w.click(detail(page).getByRole("button", { name: "Stop", exact: true }));
  expect(fake.sent.map((s) => s.path)).toEqual(["stop"]);
  await expect(detail(page).getByText(/^Stopping · snds\/hello · main$/)).toBeVisible();
  w.done();
});

/* ── The review, /tasks/<id>/review ── */

const PROPOSED = baseTask({
  id: listId(5),
  title: "Review thing",
  state: "needs_you",
  waiting: { kind: "proposal", summary: "Added hello.txt.", files: [{ path: "hello.txt", change: "added" }], applyBlocked: null, applyAs: "push" },
});

test("TASK-SCR-task-review.1: read the changes", async ({ page }) => {
  await openList(page, `/tasks/${listId(5)}/review`, [PROPOSED]);
  const w = walk("SCR-task-review", "TASK-SCR-task-review.1");
  const files = detail(page).getByRole("region", { name: "Changes" });
  await expect(files.getByRole("listitem")).toHaveCount(1);
  await expect(detail(page).getByRole("region", { name: /^Diff of / })).toContainText("hi");
  w.done();
});

test("TASK-SCR-task-review.2: approve, push or open a PR", async ({ page }) => {
  const fake = await openList(page, `/tasks/${listId(5)}/review`, [PROPOSED]);
  const w = walk("SCR-task-review", "TASK-SCR-task-review.2");
  await w.click(detail(page).getByRole("button", { name: "Push to main" }));
  await expect.poll(() => fake.sent).toEqual([`approve ${listId(5)}`]);
  w.done();
});

test("TASK-SCR-task-review.3: reject", async ({ page }) => {
  const fake = newFake(baseTask());
  propose(fake);
  await open(page, `/tasks/${TASK}/review`, fake);
  const w = walk("SCR-task-review", "TASK-SCR-task-review.3");
  await w.click(detail(page).getByRole("button", { name: "Reject" }));
  const ask = page.getByRole("alertdialog", { name: "Reject these changes?" }).or(page.getByRole("dialog", { name: "Reject these changes?" }));
  await w.click(ask.getByRole("button", { name: "Reject" }));
  await expect(page).toHaveURL(new RegExp(`/tasks/${TASK}$`));
  expect(fake.sent.at(-1)?.path).toBe("reject");
  w.done();
});
