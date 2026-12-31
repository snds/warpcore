import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";
import { HARBOUR, PLANS, project, serve } from "./support/home-api";

/** Agent roles canvas, "Experts in Settings": the person adds an expert, changes it, removes it, and takes that back. */
const ID = "66666666-6666-4666-8666-666666666666";
type Own = { id: string; name: string; covers: string; words: string; skills: string[]; removed: boolean };

async function open(page: Page, path: string, experts: Own[] = [], messages: Record<string, object[]> = {}) {
  const world = { experts, sent: [] as string[], fail: false };
  await serve(page, { projects: [project(HARBOUR, "Harbour")], messages });
  await page.route("**/api/experts**", (r) => {
    const at = new URL(r.request().url()).pathname.replace("/api", "");
    const verb = r.request().method();
    if (verb === "GET") return r.fulfill({ json: { experts: world.experts } });
    world.sent.push(`${verb} ${at}`);
    if (world.fail) return r.fulfill({ status: 409, json: { error: { code: "conflict", message: "There's already an expert called Sound." } } });
    const was = world.experts.find((it) => it.id === ID);
    const expert: Own = at.endsWith("/remove") ? { ...was!, removed: true } : { ...(r.request().postDataJSON() as Own), id: ID, skills: was?.skills ?? [], removed: false };
    world.experts = [expert];
    return r.fulfill({ status: verb === "POST" && !was ? 201 : 200, json: { expert } });
  });
  await page.goto(path);
  return world;
}
const rows = (page: Page) => page.getByRole("list", { name: "Experts" }).getByRole("listitem");
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/own-experts-${name}.png` });
};
const SOUND: Own = { id: ID, name: "Sound", covers: "Music, effects, and how they mix", words: "", skills: [], removed: false };

for (const [name, viewport, colorScheme] of [["desktop", { width: 1280, height: 800 }, "light"], ["phone", { width: 390, height: 844 }, "dark"]] as const)
  test(`an expert is added, changed, removed, and brought back (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const world = await open(page, "/settings/experts");
    await expect(rows(page)).toHaveCount(5);
    await page.getByRole("button", { name: "Add an expert" }).click();
    const dialog = page.getByRole("dialog", { name: "Add an expert" });
    await expect(dialog.getByRole("button", { name: "Add" })).toBeDisabled();
    await dialog.getByLabel("Name").fill("Sound");
    await dialog.getByLabel("Good at").fill(SOUND.covers);
    await dialog.getByLabel("Instructions").fill("Mix for phone speakers first.");
    await shot(page, `add-${name}`);
    await clean(page);
    // A name that's taken is said where it was typed, and nothing typed is lost.
    world.fail = true;
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(dialog.getByText("There's already an expert called Sound.")).toBeVisible();
    world.fail = false;
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(dialog).toBeHidden();
    await expect(rows(page)).toHaveCount(6);
    await expect(rows(page).last()).toContainText(SOUND.covers);
    await shot(page, `list-${name}`);
    await clean(page);

    await rows(page).last().getByRole("button", { name: /More/ }).click();
    await page.getByRole("menuitem", { name: "Change" }).click();
    const change = page.getByRole("dialog", { name: "Sound" });
    await expect(change.getByLabel("Instructions")).toHaveValue("Mix for phone speakers first.");
    await change.getByLabel("Good at").fill("Music and effects");
    await change.getByRole("button", { name: "Save" }).click();
    await expect(rows(page).last()).toContainText("Music and effects");

    await rows(page).last().getByRole("button", { name: /More/ }).click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    await expect(rows(page)).toHaveCount(5);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(rows(page)).toHaveCount(6);
    expect(world.sent.slice(-3)).toEqual([`PUT /experts/${ID}`, `POST /experts/${ID}/remove`, `PUT /experts/${ID}`]);
  });

test("a new chat can start with an expert the person added, and a removed one isn't offered", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "/c/new", [SOUND, { ...SOUND, id: "66666666-6666-4666-8666-666666666667", name: "Smell", removed: true }]);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const row = (name: string) => page.getByRole("menuitemradio", { name });
  await expect(row("Sound")).toBeVisible();
  await expect(row("Smell")).toHaveCount(0);
  await row("Sound").click();
  await expect(page.locator("[data-new-expert]")).toHaveAccessibleName("Expert: Sound");
});

test("one the project's chat added is shown under its message, and can be changed or removed there", async ({ page }) => {
  const made: Own = { ...SOUND, skills: ["sound-design", "music-basics"] };
  const said = { id: "33333333-3333-4333-8333-000000000001", sessionId: PLANS.id, seq: 1, role: "assistant", content: "I've added a Sound expert and started on the message sound.", threads: null, status: "complete", toolCalls: [{ id: "c1", name: "add_expert", arguments: JSON.stringify({ expert: ID, name: "Sound" }) }], toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: PLANS.createdAt };
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, `/c/${PLANS.id}`, [made], { [PLANS.id]: [said] });
  const card = page.getByRole("group", { name: "New expert: Sound" });
  await expect(card.getByText(SOUND.covers)).toBeVisible();
  await shot(page, "added");
  await clean(page);
  await card.getByRole("button", { name: "Change" }).click();
  const dialog = page.getByRole("dialog", { name: "Sound" });
  await expect(dialog.getByText("sound-design, music-basics")).toBeVisible();
  await shot(page, "added-change");
  await dialog.getByLabel("Instructions").fill("Always under a second.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await card.getByRole("button", { name: "Remove" }).click();
  await expect(card.getByText("Removed")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card.getByRole("button", { name: "Change" })).toBeVisible();
});

test("a project's chat asks before it has skills made", async ({ page }) => {
  const said = { id: "33333333-3333-4333-8333-000000000002", sessionId: PLANS.id, seq: 1, role: "assistant", content: "The contract needs someone who knows law, and nobody here does.", threads: null, status: "complete", toolCalls: [{ id: "c1", name: "offer_skills", arguments: JSON.stringify({ offer: ID, field: "Law" }) }], toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: PLANS.createdAt };
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, `/c/${PLANS.id}`, [], { [PLANS.id]: [said] });
  const answers: unknown[] = [];
  await page.route("**/answers", (r) => {
    answers.push(r.request().postDataJSON());
    return r.fulfill({ status: 409, json: { error: { code: "conflict", message: "It was answered already." } } });
  });
  await expect(page.getByText("There are no skills for Law yet. Make some?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Not now" })).toBeVisible();
  await shot(page, "offer");
  await clean(page);
  await page.getByRole("button", { name: "Make them" }).click();
  await expect.poll(() => answers).toEqual([{ callId: "c1", choice: "Make them" }]);
});
