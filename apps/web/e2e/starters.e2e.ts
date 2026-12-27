import { expect, test, type Page } from "@playwright/test";
import { calls, NEW_CHAT, serve } from "./support/home-api";

/** The chips above the box start a chat in place, and the project chip's list adds a project (Sean, 2026-12-22). Runs in CI, never on Windows. */
const message = (page: Page) => page.getByRole("textbox", { name: "Message" });
const chips: [string, string][] = [
  ["Start a task", "Help me plan a task"],
  ["Write a doc", "Help me write a doc"],
  ["Look something up", "Help me look something up"],
];

for (const [chip, words] of chips) {
  test(`${chip} starts the chat with its own words, and opens no dialog`, async ({ page }) => {
    await serve(page);
    await page.goto("/new");
    await page.getByRole("button", { name: chip, exact: true }).click();
    await expect(page).toHaveURL(`/c/${NEW_CHAT}`);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => calls.sent).toEqual([expect.objectContaining({ content: words })]);
    // Named once the person has said what it's about, not after the chip.
    expect(calls.started).toEqual([expect.not.objectContaining({ title: expect.anything() })]);
  });
}

test("what was already typed goes with the chip's words", async ({ page }) => {
  await serve(page);
  await page.goto("/new");
  await message(page).fill("Release notes for the harbour app");
  await page.getByRole("button", { name: "Write a doc", exact: true }).click();
  await expect.poll(() => calls.sent).toEqual([expect.objectContaining({ content: expect.stringMatching(/^Help me write a doc[\s\S]*Release notes for the harbour app$/) })]);
});

test("the project list finds one, and makes one with the name typed", async ({ page }) => {
  await serve(page);
  await page.goto("/new");
  const chip = page.getByRole("button", { name: /^Project: / });
  await chip.click();
  await page.getByPlaceholder("Find a project").fill("harb");
  await page.getByRole("option", { name: "Harbour" }).click();
  await expect(chip).toHaveAccessibleName("Project: Harbour");

  await chip.click();
  await page.getByPlaceholder("Find a project").fill("Lighthouse");
  await page.getByRole("option", { name: "New project “Lighthouse”" }).click();
  const form = page.getByRole("dialog", { name: "New project" });
  await expect(form.getByRole("textbox", { name: "Name" })).toHaveValue("Lighthouse");
  await form.getByRole("button", { name: /^(Create|Make|Add)/ }).click();
  await expect(form).toHaveCount(0);
  expect(calls.made).toEqual([expect.objectContaining({ name: "Lighthouse" })]);
});
