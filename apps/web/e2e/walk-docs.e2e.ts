import { expect, test } from "@playwright/test";
import { docs, open, PLAN, rows, SECOND } from "./support/docs-api";
import { walk } from "./support/walk";

/**
 * The top tasks of the Library and a doc (design/screens/SCR-library and SCR-doc), each done from a
 * fresh screen on realistic data and counted against its brief's step target. The Library on a
 * laptop, a doc on a phone, where it opens for reading. Runs in CI, never on Windows.
 */

/* ── The Library, /docs ── */

test.describe("the Library, on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("TASK-SCR-library.1: find a doc", async ({ page }) => {
    await open(page);
    const w = walk("SCR-library", "TASK-SCR-library.1");
    await docs(page).getByRole("searchbox", { name: "Search the Library" }).fill("plan");
    await expect(rows(page)).toHaveCount(1);
    await w.click(rows(page).first().getByRole("link", { name: "The plan" }));
    await expect(page).toHaveURL(new RegExp(`/docs/${PLAN}$`));
    w.done();
  });

  test("TASK-SCR-library.2: filter by kind", async ({ page }) => {
    await open(page);
    const w = walk("SCR-library", "TASK-SCR-library.2");
    await w.click(docs(page).getByRole("radio", { name: "Notes" }));
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("A reminder");
    w.done();
  });

  test("TASK-SCR-library.3: open a doc", async ({ page }) => {
    await open(page);
    const w = walk("SCR-library", "TASK-SCR-library.3");
    await w.click(rows(page).first().getByRole("link", { name: "The plan" }));
    await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
    w.done();
  });
});

/* ── A doc, /docs/<id> ── */

test.describe("a doc, on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("TASK-SCR-doc.1: read the doc", async ({ page }) => {
    await open(page, `/docs/${PLAN}?chat=${SECOND}`);
    const w = walk("SCR-doc", "TASK-SCR-doc.1");
    await expect(page.getByRole("heading", { name: "The plan" })).toBeVisible();
    // It opens for reading: scrolling never raises the keyboard.
    await expect(page.locator(".bn-editor")).toHaveAttribute("contenteditable", "false");
    w.done();
  });

  test("TASK-SCR-doc.2: edit it", async ({ page }) => {
    await open(page, `/docs/${PLAN}?chat=${SECOND}`);
    const w = walk("SCR-doc", "TASK-SCR-doc.2");
    await w.click(page.getByRole("button", { name: "Edit" }));
    await expect(page.locator(".bn-editor")).toHaveAttribute("contenteditable", "true");
    w.done();
  });

  test("TASK-SCR-doc.3: see what changed", async ({ page }) => {
    await open(page, `/docs/${PLAN}?chat=${SECOND}`);
    const w = walk("SCR-doc", "TASK-SCR-doc.3");
    await w.click(page.getByRole("tab", { name: "Changes" }));
    // The newest sitting is open: what it changed, line by line.
    const newest = page.getByRole("region", { name: /^Changes saved Dec 9/ });
    await expect(newest).toContainText("Test it on a phone");
    await expect(newest).toContainText("Write the release note");
    // The text is still there, a tab away.
    await expect(page.getByRole("tab", { name: "Note" }).or(page.getByRole("tab", { name: "Canvas" }))).toBeVisible();
    w.done();
  });
});
