import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { HARBOUR, project, serve } from "./support/home-api";

/** Notes read on a phone open again with no connection, to read only (w7-02). */
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" });

const NOW = new Date().toISOString();
const note = (itemId: string, path: string, text: string) => ({ itemId, projectId: HARBOUR, kind: "note", path, text, version: 1, hash: itemId });
const NOTES = [note("n-tidetide", "notes/tides.md", "High water at six.\n\nSee [[moorings]]."), note("n-moorings", "notes/moorings.md", "Two rings on the north wall.")];

test("a note read before opens from Home with no connection, and can be changed again once back", async ({ page, context }) => {
  let down = false;
  // The page's own calls and the worker's both go through the context.
  await serve(context as unknown as Page, { recent: [{ title: "tides", projectId: HARBOUR, itemId: "n-tidetide", docId: null, changedAt: NOW }] });
  await context.route(/\/api\/brain\/notes(\?.*)?$/, (r) => r.fulfill({ json: { notes: NOTES, proposals: [], renames: true, asOf: NOW } }));
  await context.route(/\/api\/brain\/items\/[^/]+\/links$/, (r) => r.fulfill({ json: { links: [], backlinks: [] } }));
  await context.route(`**/api/projects/${HARBOUR}`, (r) => r.fulfill({ json: { project: project(HARBOUR, "Harbour") } }));
  await context.route("**/api/**", (r) => (down ? r.abort("internetdisconnected") : r.fallback()));

  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));
  });
  await page.reload();
  await page.getByRole("link", { name: /tides/ }).click();
  const open = page.getByRole("region", { name: "notes/tides.md", exact: true });
  await expect(open).toContainText("High water at six.");
  await expect(open.getByRole("button", { name: "Edit" })).toBeVisible();

  down = true;
  await context.setOffline(true);
  await page.goto("/");
  await page.getByRole("link", { name: /tides/ }).click();
  await expect(open).toContainText("High water at six.");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Harbour");
  await expect(open.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New note" })).toHaveCount(0);
  await expectNoBlockingViolations(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/offline-note.png` });
  // Its links still lead to the notes kept beside it.
  await open.getByText("moorings").click();
  await expect(page.getByRole("region", { name: "notes/moorings.md", exact: true })).toContainText("Two rings");
  await expect(page.getByRole("list", { name: "Linked from" })).toContainText("tides");

  down = false;
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "Edit" })).toBeVisible({ timeout: 15_000 });
});
