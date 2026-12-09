import { expect, test } from "@playwright/test";
import { calls, GARDEN, HARBOUR, HARBOUR_CHAT, MADE_PROJECT, OLD_PIER, project, serve } from "./support/home-api";
import { walk } from "./support/walk";

/**
 * The top tasks of Projects and a project (design/screens/SCR-projects and SCR-project), each done
 * from a fresh screen on realistic data and counted against its brief's step target. On a phone:
 * Projects is the phone's tab, and wider a project opens on its chat. Runs in CI, never on Windows.
 */
test.use({ viewport: { width: 390, height: 844 } });

const PROJECTS = [project(GARDEN, "Garden"), project(HARBOUR, "Harbour"), OLD_PIER];
const list = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Projects" }).or(page.locator('[data-slot="projects"]'));

/* ── Projects, /projects ── */

test("TASK-SCR-projects.1: open a project", async ({ page }) => {
  await serve(page, { projects: PROJECTS });
  await page.goto("/projects");
  const w = walk("SCR-projects", "TASK-SCR-projects.1");
  await w.click(list(page).getByRole("link", { name: /^Harbour/ }));
  await expect(page).toHaveURL(`/projects/${HARBOUR}`);
  w.done();
});

test("TASK-SCR-projects.2: make a new project", async ({ page }) => {
  await serve(page, { projects: PROJECTS });
  await page.goto("/projects");
  const w = walk("SCR-projects", "TASK-SCR-projects.2");
  await w.click(page.getByRole("button", { name: "New project" }));
  const made = page.getByRole("dialog", { name: "New project" });
  await w.submit(made.getByRole("textbox", { name: "Name" }), "Lighthouse", made.getByRole("button", { name: "Create" }));
  await expect.poll(() => calls.made).toEqual([{ name: "Lighthouse", partition: "personal" }]);
  await expect(page).toHaveURL(`/projects/${MADE_PROJECT}`);
  w.done();
});

test("TASK-SCR-projects.3: find an inactive project", async ({ page }) => {
  await serve(page, { projects: PROJECTS });
  await page.goto("/projects");
  const w = walk("SCR-projects", "TASK-SCR-projects.3");
  await w.click(list(page).getByRole("button", { name: "Inactive projects" }));
  await expect(page.getByRole("list", { name: "Inactive projects" })).toContainText("Old pier");
  w.done();
});

/* ── A project, /projects/<id> ── */

test("TASK-SCR-project.1: see this project's open chats and tasks", async ({ page }) => {
  await serve(page, { projects: PROJECTS });
  await page.goto(`/projects/${HARBOUR}`);
  const w = walk("SCR-project", "TASK-SCR-project.1");
  // Threads, by attention, on arrival: what needs the person, then what is working.
  const threads = page.locator('[data-slot="project-threads"]');
  await expect(threads.getByRole("list", { name: "Needs you", exact: true })).toContainText("Add axe to the dev dependencies");
  await expect(threads.getByRole("list", { name: "Working", exact: true })).toContainText("Chart the harbour");
  w.done();
});

test("TASK-SCR-project.2: open the project's chat", async ({ page }) => {
  await serve(page, { projects: PROJECTS });
  await page.goto(`/projects/${HARBOUR}`);
  const w = walk("SCR-project", "TASK-SCR-project.2");
  await w.click(page.getByRole("tablist", { name: "Project" }).getByRole("tab", { name: "Chat" }));
  await expect(page).toHaveURL(`/c/${HARBOUR_CHAT}`);
  w.done();
});

test("TASK-SCR-project.3: see what the project knows", async ({ page }) => {
  await serve(page, { projects: PROJECTS });
  await page.goto(`/projects/${HARBOUR}`);
  const w = walk("SCR-project", "TASK-SCR-project.3");
  await w.click(page.getByRole("tablist", { name: "Project" }).getByRole("tab", { name: "Context" }));
  const knows = page.getByRole("region", { name: /^Knowledge/ });
  await expect(knows).toBeVisible();
  await expect(knows).not.toContainText("aren't available");
  w.done();
});
