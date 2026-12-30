import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";
import { ABOUT, LATEST, withWork, work } from "./support/changes";
import { FIRST, open } from "./support/panel-api";

/**
 * What the work in a chat changed, looked at beside the chat before the pull request (Sean, 2026-12-26). The fixture is
 * six changed files and the repo around them (support/changes.ts). Runs in CI, never on Windows.
 */
const TASK = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
const CSS = "src/settings/settings.css";
const panel = (page: Page) => page.locator('[data-slot="context-panel"]');
const sheet = (page: Page) => page.locator("[data-context-sheet]");
const file = (page: Page, path: string) => page.locator(`[data-file="${path}"]`);
const line = (page: Page, text: string) => page.locator('[data-kind="added"]').filter({ hasText: text }).first();
/** Counts what's sent about the work: each approval, and each message with the line it's about. */
async function sends(page: Page) {
  const sent: { approve: unknown[]; messages: Record<string, unknown>[] } = { approve: [], messages: [] };
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/approve$/, (r) => {
    sent.approve.push(r.request().postDataJSON());
    return r.fulfill({ json: { task: work({ state: "done", waiting: null, resolution: "applied", resultUrl: "https://github.com/snds/dsa/pull/9" }) } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages$/, (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    const said = r.request().postDataJSON() as Record<string, unknown>;
    sent.messages.push(said);
    return r.fulfill({ status: 201, json: { message: { ...(ABOUT[2] as object), id: said.id ?? "33333333-3333-4333-8333-119999999999", content: said.content, about: said.about } } });
  });
  return sent;
}

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("See the changes opens them in half the room; a file on the card opens at that file; each kind of tab keeps its own width", async ({ page }) => {
    await open(page, { has: withWork });
    const card = page.locator("[data-work-card]");
    await card.getByRole("button", { name: "See the changes" }).click();
    await expect(page.getByRole("tab", { name: "Changes 6" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("[data-file]")).toHaveCount(6);
    // Most changed first, and the lockfile, which has the most, last and folded.
    await expect(page.locator("[data-file]").first()).toContainText("labels.test.tsx");
    await expect(page.locator("[data-file]").last()).toContainText("pnpm-lock.yaml");
    await expect(file(page, "pnpm-lock.yaml").locator("[data-kind]")).toHaveCount(0);
    // The card says only what it is while its changes stand beside it.
    await expect(card.getByRole("button", { name: "Open pull request" })).toHaveCount(0);
    await clean(page);

    const wide = (await panel(page).boundingBox())!.width;
    expect(wide).toBeGreaterThan(560);
    await page.getByRole("tab", { name: "Files" }).click();
    await expect.poll(async () => (await panel(page).boundingBox())!.width).toBeLessThan(420);
    await card.getByRole("button", { name: /settings\.css/ }).click();
    await expect.poll(async () => Math.round((await panel(page).boundingBox())!.width)).toBe(Math.round(wide));
    await expect(file(page, CSS).getByRole("button", { name: /^settings\.css/ })).toBeInViewport();
    await expect(page.getByRole("button", { name: `Go to a file. Now at ${CSS}` })).toBeVisible();
  });

  test("goes to any file by name, and shows the lines that stayed the same: one run, or whole files", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "changes" }, has: withWork });
    await page.getByRole("button", { name: /^Go to a file/ }).click();
    await page.getByRole("combobox", { name: "Find a file" }).fill("settings.css");
    await clean(page);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: `Go to a file. Now at ${CSS}` })).toBeVisible();
    await expect(file(page, CSS)).not.toContainText(".settings-gap-6 ");
    await file(page, CSS).getByRole("button", { name: /12 lines the same/ }).click();
    await expect(file(page, CSS)).toContainText(".settings-gap-6 ");
    await expect(file(page, CSS)).not.toContainText(".settings-row-1 ");
    await page.getByRole("radio", { name: "Whole file" }).click();
    await expect(file(page, CSS)).toContainText(".settings-row-1 ");
  });

  test("a word about a line goes into the chat with its line; Escape puts it away and keeps nothing", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "changes" }, has: withWork });
    const sent = await sends(page);
    await line(page, "color: var(--text-secondary);").hover();
    await page.getByRole("button", { name: "Reply", exact: true }).last().click();
    const box = page.getByRole("textbox", { name: "Reply about line 9" });
    await expect(box).toBeFocused();
    await clean(page);
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await line(page, "color: var(--text-secondary);").hover();
    await page.getByRole("button", { name: "Reply", exact: true }).last().click();
    await box.fill("Is this light enough?");
    await page.keyboard.press("Enter");
    await expect.poll(() => sent.messages).toHaveLength(1);
    expect(sent.messages[0]).toMatchObject({ content: "Is this light enough?", about: { taskId: TASK, path: CSS, line: 9, side: "new" } });
  });

  test("a line can be changed by hand: Enter saves it, Escape leaves it, and what went wrong is said", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "changes" }, has: withWork });
    const edits: unknown[] = [];
    let fails = true;
    await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/edit$/, (r) => {
      edits.push(r.request().postDataJSON());
      return fails ? r.fulfill({ status: 409, json: { error: { code: "conflict", message: "That line has changed since. Look at it again, then try once more." } } }) : r.fulfill({ json: { task: work() } });
    });
    const was = "  color: var(--text-secondary);";
    const box = page.getByRole("textbox", { name: "Line 9" });
    const start = async () => {
      await line(page, was.trim()).hover();
      await page.getByRole("button", { name: "Edit line" }).last().click();
      await expect(box).toBeFocused();
      await expect(box).toHaveValue(was);
    };
    await start();
    await clean(page);
    await page.keyboard.press("Escape");
    await expect(box).toHaveCount(0);
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await start();
    await box.fill("  color: var(--text-primary);");
    await page.keyboard.press("Enter");
    await expect(page.getByText("That line has changed since.")).toBeVisible();
    // Nothing typed is lost.
    await expect(box).toHaveValue("  color: var(--text-primary);");
    fails = false;
    await page.keyboard.press("Enter");
    await expect(box).toHaveCount(0);
    expect(edits.at(-1)).toEqual({ path: CSS, line: 9, code: was, text: "  color: var(--text-primary);" });
  });

  test("after a fix, only what it changed shows first, with what was said where it was said; the chat's message leads to the line", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "changes" }, has: { ...withWork, messages: ABOUT, latest: LATEST } });
    await expect(page.getByRole("radio", { name: "Latest fix" })).toBeChecked();
    await expect(page.locator("[data-file]")).toHaveCount(1);
    await expect(page.getByText("The other 5 files haven't changed since.")).toBeVisible();
    await expect(page.locator("[data-line-note]")).toContainText("Is this gray light enough on black?");
    await expect(page.locator("[data-line-note]")).toContainText("Changed");
    await clean(page);
    await page.getByRole("radio", { name: "All changes" }).click();
    await expect(page.locator("[data-file]")).toHaveCount(6);
    await page.getByRole("tab", { name: "About" }).click();
    await page.getByRole("button", { name: "settings.css, line 24" }).click();
    await expect(page.locator("[data-line-note]")).toBeVisible();
  });

  test("a file can stay out of the pull request; it opens in one press, and Discard asks first", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "changes" }, has: withWork });
    const sent = await sends(page);
    await page.getByRole("button", { name: "Discard" }).click();
    await page.getByRole("dialog", { name: "Discard these changes?" }).getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "More for pnpm-lock.yaml" }).click();
    await page.getByRole("menuitem", { name: "Leave it out" }).click();
    await expect(page.getByText("5 files. pnpm-lock.yaml is left out")).toBeVisible();
    // Closing the panel loses none of it.
    await page.getByRole("button", { name: /^Hide panel/ }).click();
    await page.getByRole("button", { name: /^Show panel/ }).click();
    await panel(page).getByRole("button", { name: "Open pull request" }).click();
    await expect(panel(page).getByRole("link", { name: /Open on GitHub/ })).toHaveAttribute("href", "https://github.com/snds/dsa/pull/9");
    expect(sent.approve).toEqual([{ leaveOut: ["pnpm-lock.yaml"] }]);
  });

  test("full screen, side by side, and back with Escape", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "changes" }, has: withWork });
    await page.getByRole("button", { name: "Full screen" }).click();
    await expect(page.locator('[data-context="full"]')).toBeVisible();
    await expect(page.getByRole("radio", { name: "Side by side" })).toBeChecked();
    await clean(page);
    await page.getByRole("radio", { name: "One column" }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-context="full"]')).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  });

  test("Files: what changed on top, then every folder; a changed one opens in Changes, any other one here", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "files" }, has: withWork });
    const files = page.getByRole("tabpanel");
    await expect(files.getByRole("group", { name: "Changed in this chat" }).getByRole("option")).toHaveCount(6);
    await files.getByRole("option", { name: "src, folder, closed" }).click();
    await files.getByRole("option", { name: "settings, folder, closed" }).click();
    await clean(page);
    await files.getByRole("option", { name: "pages.ts" }).click();
    await expect(files).toContainText("export const pages = [];");
    await page.getByRole("button", { name: "Back to files" }).click();
    await files.getByRole("combobox", { name: "Find a file" }).fill("nothing like it");
    await expect(files.getByRole("status")).toHaveText("No file by that name");
    await files.getByRole("combobox", { name: "Find a file" }).fill("theme-dark");
    await files.getByRole("option", { name: /theme-dark\.css/ }).click();
    await expect(page.getByRole("tab", { name: "Changes 6" })).toHaveAttribute("aria-selected", "true");
  });

  test("an address from before, with the changes beside the chat, opens them in the panel", async ({ page }) => {
    await open(page, { path: `/c/${FIRST}?beside=diff:${TASK}`, has: withWork });
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await expect(page.getByRole("tab", { name: "Changes 6" })).toHaveAttribute("aria-selected", "true");
  });
});

for (const theme of ["light", "dark"] as const) {
  test.describe(`on a phone, ${theme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test("the list first, then one file at a time; a held line has Reply, Edit, and Copy", async ({ page }) => {
      await open(page, { theme, has: withWork });
      await page.getByRole("button", { name: "See the changes" }).click();
      await expect(sheet(page)).toContainText("6 files");
      await clean(page);
      await sheet(page).getByRole("button", { name: /settings\.css/ }).click();
      await expect(sheet(page).getByRole("heading", { name: "settings.css" })).toBeVisible();
      await expect(sheet(page)).toContainText("File 3 of 6");
      await clean(page);
      await line(page, ".settings-hint").dispatchEvent("pointerdown", { pointerType: "touch", bubbles: true });
      const held24 = page.getByRole("dialog", { name: "Line 24" });
      await expect(held24).toBeVisible();
      await expect(held24.getByRole("button", { name: "Edit line" })).toBeVisible();
      await held24.getByRole("button", { name: "Reply" }).click();
      await expect(page.getByRole("textbox", { name: "Reply about line 24" })).toBeVisible();
      await sheet(page).getByRole("button", { name: "Next file" }).click();
      await expect(sheet(page)).toContainText("File 4 of 6");
      await sheet(page).getByRole("button", { name: "Back", exact: true }).click();
      await expect(sheet(page).getByRole("button", { name: "Open pull request" })).toBeVisible();
    });
  });
}
