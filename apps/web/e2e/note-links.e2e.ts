import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { HARBOUR, serve } from "./support/home-api";

/**
 * `[[links]]` between notes, in a real browser: what needs one is the preview a resting pointer or a held finger
 * opens, the scroll to a heading, Back, and the list that follows the caret. The rest is in notes-page.test.tsx.
 */
const NOW = new Date().toISOString();
const note = (itemId: string, path: string, text: string) => ({ itemId, projectId: HARBOUR, kind: "note", path, text, version: 1, hash: itemId });
const FILLER = Array.from({ length: 40 }, (_, i) => `Step ${i + 1} of the runbook.`).join("\n\n");
const PLAN = note("plan", "notes/plan.md", "# Launch plan\n\nEach release follows [[deploy#Roll back|the rollback steps]], and [[budget]] sets the cap. The [[checklist]] is shared.");
const DEPLOY = note("deploy", "notes/deploy.md", `# Deploy\n\nDeploys run from main.\n\n${FILLER}\n\n## Roll back\n\nPut the last image back, then tell the team.`);
const LISTS = [note("list-a", "ops/checklist.md", "Ops checks."), note("list-b", "web/checklist.md", "Web checks.")];
const ref = (n: { itemId: string; path: string }) => ({ itemId: n.itemId, projectId: HARBOUR, path: n.path });
const link = (target: string, to: { itemId: string; path: string }[], heading: string | null = null) => ({ target, heading, block: null, alias: null, embed: false, line: 3, to: to.map(ref) });

async function open(page: Page) {
  await serve(page);
  await page.route(/\/api\/brain\/notes(\?.*)?$/, (r) => r.fulfill({ json: { notes: [PLAN, DEPLOY, ...LISTS], proposals: [], renames: true, asOf: NOW } }));
  await page.route("**/api/brain/items/*/links", (r) =>
    r.fulfill({
      json: r.request().url().includes("/plan/")
        ? { links: [link("deploy", [DEPLOY], "Roll back"), link("budget", []), link("checklist", LISTS)], backlinks: [] }
        : { links: [], backlinks: [{ ...ref(PLAN), line: 3, text: "Each release follows the rollback steps, and budget sets the cap." }] },
    }),
  );
  await page.route("**/api/brain/suggest?*", (r) =>
    r.fulfill({
      json: {
        suggestions: [
          { ...ref(DEPLOY), name: "deploy", alias: "Shipping", link: "deploy|Shipping" },
          { ...ref(LISTS[0]!), name: "checklist", alias: null, link: "ops/checklist" },
        ],
      },
    }),
  );
  await page.goto(`/notes?project=${HARBOUR}&item=plan`);
  return page.getByRole("region", { name: "notes/plan.md", exact: true });
}

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a link previews its heading, opens there, and Back returns", async ({ page }) => {
    const plan = await open(page);
    const go = plan.getByRole("link", { name: "the rollback steps" });
    await go.hover();
    await expect(page.getByText("Put the last image back, then tell the team.")).toBeVisible();
    await expectNoBlockingViolations(page);
    await go.click();
    await expect(page.getByRole("heading", { name: "Roll back" })).toBeInViewport();
    await expect(page.getByRole("list", { name: "Linked from" })).toContainText("Each release follows");
    await page.goBack();
    await expect(plan).toBeVisible();
  });

  test("renaming shows the notes it changes before anything moves", async ({ page }) => {
    await open(page);
    await page.getByRole("list", { name: "Notes" }).getByText("notes/deploy.md").click();
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Rename or move" });
    await dialog.getByRole("textbox", { name: "Name" }).fill("runbooks/release.md");
    await dialog.getByRole("button", { name: "See diff" }).click();
    await expect(dialog.getByText("1 link follows it.")).toBeVisible();
    await expect(dialog.getByText("[[release#Roll back|the rollback steps]]")).toBeVisible();
    await expectNoBlockingViolations(page);
  });

  test("two notes with one name ask which", async ({ page }) => {
    const plan = await open(page);
    await plan.getByRole("button", { name: /checklist, 2 notes/ }).click();
    // The menu fades in: until it's there, axe has no fade to wait for and reads its text part-way.
    await expect(page.getByRole("menuitem", { name: "web/checklist.md" })).toBeVisible();
    await expectNoBlockingViolations(page);
    await page.getByRole("menuitem", { name: "web/checklist.md" }).click();
    await expect(page.getByRole("region", { name: "web/checklist.md" })).toContainText("Web checks.");
  });

  test("[[ offers notes at the caret and writes the picked one", async ({ page }) => {
    const plan = await open(page);
    await plan.getByRole("button", { name: "Edit" }).click();
    const text = page.getByRole("textbox", { name: "Text" });
    await text.press("ControlOrMeta+End");
    await text.pressSequentially(" See [[sh");
    await expect(page.getByText("Shipping", { exact: true })).toBeVisible();
    await expectNoBlockingViolations(page);
    await text.press("Enter");
    await expect(text).toHaveValue(/See \[\[deploy\|Shipping\]\]$/);
    await text.pressSequentially(" now");
    await expect(text).toHaveValue(/\]\] now$/);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });

  test("a held finger previews a link, and a tap opens it", async ({ page }) => {
    const plan = await open(page);
    const go = plan.getByRole("link", { name: "the rollback steps" });
    const box = (await go.boundingBox())!;
    const at = { x: box.x + 10, y: box.y + 8 };
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    const sheet = page.getByRole("dialog", { name: "deploy" });
    await expect(sheet).toContainText("Put the last image back");
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(sheet).toBeVisible();
    await expectNoBlockingViolations(page);
    await sheet.getByRole("button", { name: "Open" }).click();
    await expect(page.getByRole("heading", { name: "Roll back" })).toBeInViewport();
  });
});
