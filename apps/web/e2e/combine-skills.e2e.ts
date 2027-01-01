import { expect, test, type Page } from "@playwright/test";
import { askingInChats } from "./support/ask-api";
import { expectNoBlockingViolations as clean } from "./support/axe";
import { newFake, open, type Fake } from "./support/tasks-api";

/** Two skills made into one, from Synapse's link to Undo (canvas approved 2026-12-31, SEA-198). */
const WORKSPACE = { remote: "https://github.com/ana/workspace", baseRef: "main" };
const ALIASES = [{ alias: "coding", description: "Everyday code", model: "anthropic/a", fallback: "anthropic/z" }];
const LINK = "/ask?make=combine&skills=release-notes,changelog-writer&from=Synapse";
const PATH = "03-skills/release-notes/SKILL.md";
const SIZES = [["laptop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const;
const box = (page: Page) => page.getByRole("textbox", { name: "Message" });
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const line = (text: string, over: Record<string, unknown> = {}) => ({ text, why: null, kind: "other", swaps: false, back: false, ...over });

const combined = () => ({
  name: "release-notes",
  path: PATH,
  kept: 14,
  lines: [
    { text: "Order", heading: true, from: [], chosen: false },
    { text: "Put the biggest change first.", heading: false, from: ["release-notes"], chosen: true },
    { text: "Write for the person who uses the app.", heading: false, from: ["release-notes", "changelog-writer"], chosen: false },
    { text: "Link each change to its pull request.", heading: false, from: ["changelog-writer"], chosen: false },
  ],
  originals: [
    { name: "release-notes", path: PATH, away: true, left: [line("End with a thank-you to contributors.", { why: "Changelog writer says no sign-offs" }), line("Keep each note under 20 words.", { why: "Same rule, said twice", kind: "same" })] },
    { name: "changelog-writer", path: "03-skills/changelog-writer/SKILL.md", away: true, left: [line("List changes newest first.", { why: "You chose biggest change first", kind: "chosen", swaps: true }), line("Use the past tense.")] },
  ],
});

async function start(page: Page, repo: typeof WORKSPACE | null = WORKSPACE) {
  const fake = newFake();
  await open(page, "/tasks", fake, { aliases: ALIASES });
  await askingInChats(page, fake);
  const made = combined();
  await page.route("**/api/skills/repo", (r) => r.fulfill({ json: { repo } }));
  const moved = (over: Record<string, unknown>) => {
    fake.task = { ...fake.task!, ...over, updatedAt: new Date().toISOString() };
    return { json: { task: fake.task } };
  };
  await page.route(/\/api\/tasks\/[^/]+\/combined$/, (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: made });
    const change = r.request().postDataJSON() as { skill: string; text: string; back: boolean };
    fake.sent.push({ path: "combined", body: change });
    made.originals.find((it) => it.name === change.skill)!.left.find((it) => it.text === change.text)!.back = change.back;
    return r.fulfill(moved({}));
  });
  await page.route(/\/api\/tasks\/[^/]+\/approve$/, (r) => r.fulfill(moved({ state: "done", waiting: null, resolution: "applied", outcome: "Sent.", resultUrl: `${WORKSPACE.remote}/commit/abc` })));
  await page.route(/\/api\/tasks\/[^/]+\/undo$/, (r) => r.fulfill(moved({ undone: true })));
  await page.route(/\/api\/tasks\/[^/]+\/files\/text/, (r) => r.fulfill({ json: { text: "---\nname: release-notes\n---\n# Release notes\n\nEnd with a thank-you to contributors.\n" } }));
  return fake;
}

async function ask(page: Page, fake: Fake) {
  await page.goto(LINK);
  await expect(box(page)).toHaveValue("Combine these two skills into one. Show me what each one loses.");
  await button(page, "Send").click();
  await expect.poll(() => fake.sent.map((it) => it.path)).toEqual(["session", "ask"]);
  fake.task = { ...fake.task!, combines: ["release-notes", "changelog-writer"], title: "One skill from Release notes and Changelog writer" };
}
const wait = (fake: Fake, waiting: Record<string, unknown>) => {
  fake.task = { ...fake.task!, state: "needs_you", progress: null, elapsedMs: 65_000, waiting, updatedAt: new Date().toISOString() };
};
const PROPOSAL = { kind: "proposal", summary: "One skill.", files: [{ path: PATH, change: "modified" }], applyBlocked: null, applyAs: "push" };
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

for (const [size, viewport] of SIZES)
  test(`on a ${size}, two skills become one, and Undo brings both back`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const fake = await start(page);
    await page.goto(LINK);
    await expect(page.getByRole("group", { name: "Skills" })).toHaveText("Release notesChangelog writer");
    await expect(button(page, /^Repo: /)).toHaveAccessibleName("Repo: ana/workspace, main");
    expect(fake.sent).toEqual([]);
    await clean(page);
    await shot(page, `${size}-1-box`);
    await ask(page, fake);
    // The names under the words, never the line that carries them.
    await expect(page.getByText("Skills to combine")).toHaveCount(0);

    wait(fake, { kind: "question", question: "They disagree on the order. Which one wins?", permission: false, expiresInMs: 1_740_000, choices: [{ label: "Biggest change first (Release notes)", recommended: true }, { label: "Newest first (Changelog writer)", recommended: false }] });
    const rule = page.getByRole("button", { name: /^Biggest change first/ });
    await expect(rule).toBeVisible({ timeout: 15_000 });
    await expect(rule).not.toContainText("(");
    await clean(page);
    await shot(page, `${size}-2-question`);
    await rule.click();
    await expect.poll(() => fake.sent.length).toBeGreaterThan(2);

    wait(fake, PROPOSAL);
    await expect(page.getByText("14 rules kept")).toBeVisible({ timeout: 15_000 });
    await shot(page, `${size}-3-result`);
    if (size === "phone") await page.getByRole("button", { name: /^Changelog writer/ }).click();
    const back = button(page, "Put back: Use the past tense.");
    await expect(page.getByText("No reason given")).toBeVisible();
    await expect(button(page, "Switch: List changes newest first.")).toBeVisible();
    await clean(page);
    await shot(page, `${size}-4-left-out`);
    await back.click();
    await expect.poll(() => fake.sent.at(-1)).toEqual({ path: "combined", body: { skill: "changelog-writer", text: "Use the past tense.", back: true } });
    await expect(button(page, "Leave out: Use the past tense.")).toBeVisible();
    if (size === "phone") await page.keyboard.press("Escape");

    await button(page, "Read it").click();
    await expect(page.getByRole("article", { name: "Release notes" })).toContainText("You chose");
    await expect(page.getByRole("article", { name: "Release notes" })).toContainText("Both");
    await clean(page);
    await shot(page, `${size}-5-read`);
    await button(page, "Use this skill").last().click();
    await shot(page, `${size}-5b-sent`);
    if (size === "phone") await page.getByRole("button", { name: /^Close/ }).first().click();
    await expect(page.getByText("Release notes now does both jobs")).toBeVisible({ timeout: 15_000 });
    await clean(page);
    await shot(page, `${size}-6-done`);
    if (size === "laptop") {
      await button(page, "See it: Release notes, before").click();
      await expect(page.getByRole("dialog")).toContainText("End with a thank-you to contributors.");
      await page.keyboard.press("Escape");
    }
    await button(page, "Undo").click();
    await expect(page.getByText("Both skills are back as they were")).toBeVisible();
    await shot(page, `${size}-7-undone`);
  });

for (const [size, viewport] of SIZES)
  test(`on a ${size}, with no workspace, it says so before anything is sent`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await start(page, null);
    await page.goto(LINK);
    await expect(button(page, "Connect workspace")).toBeVisible();
    await clean(page);
    await shot(page, `${size}-8-no-workspace`);
    await button(page, "Show it here only").click();
    await expect(button(page, "Connect workspace")).toHaveCount(0);
    await expect(box(page)).toHaveValue(/^Combine these two skills/);
  });

test("with its words gone, the skills under them go too", async ({ page }) => {
  await start(page);
  await page.goto(LINK);
  await expect(page.getByRole("group", { name: "Skills" })).toBeVisible();
  await box(page).fill("Just one chat");
  await expect(page.getByRole("group", { name: "Skills" })).toBeVisible();
  await box(page).fill("");
  await expect(page.getByRole("group", { name: "Skills" })).toHaveCount(0);
});
