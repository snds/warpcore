import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";
import { withWork, work } from "./support/changes";
import { open } from "./support/panel-api";

/**
 * A pull request that needs the person's approval (Sean, 2026-12-28): the chat says so, Review shows what it touches,
 * and the approval is on GitHub. Runs in CI, never on Windows.
 */
const URL_9 = "https://github.com/snds/dsa/pull/9";
const file = (path: string, additions: number, deletions: number) => ({ path, url: `${URL_9}/files#diff-${path.length}`, additions, deletions });
const PULL = {
  number: 9,
  title: "Faster server updates",
  url: URL_9,
  repo: "snds/dsa",
  state: "open",
  waits: true,
  own: false,
  changedSince: null as string | null,
  protected: [
    { group: "Server setup and updates", files: [file("deploy/host/update.sh", 12, 4)] },
    { group: "New packages and build steps", files: [file("package.json", 1, 0)] },
  ],
  ordinary: 4,
  checks: { state: "passed", count: 6 },
};
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

async function start(page: Page, over: Partial<typeof PULL> = {}) {
  const now = { ...PULL, ...over };
  const closed: string[] = [];
  const sent = work({ state: "done", waiting: null, resolution: "applied", resultUrl: URL_9 });
  await open(page, { has: { ...withWork, tasks: [sent] } });
  // After the fixture's own answers, so these come first.
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/pull$/, (r) => r.fulfill({ json: now }));
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/pull\/close$/, (r) => {
    closed.push(r.request().url());
    return r.fulfill({ status: 204 });
  });
  await page.reload();
  return { closed };
}
const card = (page: Page) => page.locator("[data-work-card]");
const review = (page: Page) => page.locator("[data-pull-review]");

for (const [name, width, height] of [
  ["desktop", 1440, 900],
  ["phone", 390, 844],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("the chat says it needs approval, and Review puts what's protected first", async ({ page }) => {
      await start(page);
      await expect(card(page)).toContainText("Needs your approval · Server setup and updates · New packages and build steps");
      await clean(page);
      await shot(page, `pull-card-${name}`);
      await card(page).getByRole("button", { name: "Review" }).click();
      await expect(review(page).getByRole("heading", { name: "Faster server updates" })).toBeVisible();
      const needs = review(page).getByRole("region", { name: "Needs your approval" });
      await expect(needs.getByRole("listitem")).toHaveCount(2);
      await expect(needs.getByRole("link", { name: /update\.sh/ })).toHaveAttribute("href", PULL.protected[0]!.files[0]!.url);
      await expect(review(page)).toContainText("All 6 checks passed");
      await expect(review(page).getByRole("link", { name: "Approve on GitHub" })).toHaveAttribute("href", `${URL_9}/files`);
      await clean(page);
      await shot(page, `pull-review-${name}`);
    });
  });
}

test.describe("on a desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("one that changed since says so; one opened with your account can't be approved", async ({ page }) => {
    await start(page, { changedSince: `${URL_9}/files/a..b`, own: true });
    await card(page).getByRole("button", { name: "Review" }).click();
    await expect(review(page).getByRole("link", { name: "See what changed" })).toHaveAttribute("href", `${URL_9}/files/a..b`);
    await expect(review(page)).toContainText("GitHub won't let you approve it");
    await expect(review(page).getByRole("link", { name: "Approve on GitHub" })).toHaveCount(0);
    await clean(page);
    await shot(page, "pull-again");
  });

  test("turning it down closes it, and what should change waits in the chat's box", async ({ page }) => {
    const { closed } = await start(page);
    await card(page).getByRole("button", { name: "Review" }).click();
    await review(page).getByRole("button", { name: "Turn down" }).click();
    const dialog = page.getByRole("dialog", { name: "Turn down these changes?" });
    await dialog.getByRole("textbox", { name: "What should change?" }).fill("Keep the backup before a restart.");
    await clean(page);
    await shot(page, "pull-down");
    await dialog.getByRole("button", { name: "Turn down" }).click();
    await expect(page).toHaveURL(/\/c\//);
    await expect(page.getByRole("textbox", { name: /message/i }).first()).toHaveValue("I turned down pull request 9. Keep the backup before a restart.");
    expect(closed).toHaveLength(1);
  });

  test("an ordinary one has nothing to approve", async ({ page }) => {
    await start(page, { waits: false, protected: [], ordinary: 6 });
    await expect(card(page)).toContainText("Pull request open");
    await expect(card(page).getByRole("button", { name: "Review" })).toHaveCount(0);
  });
});
