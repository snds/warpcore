import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";
import { project, serve, HARBOUR } from "./support/home-api";

/** Agent roles canvas, "Experts in Settings": the person adds an expert, changes it, removes it, and takes that back. */
const ID = "66666666-6666-4666-8666-666666666666";
type Own = { id: string; name: string; covers: string; words: string; removed: boolean };

async function open(page: Page, path: string, experts: Own[] = []) {
  const world = { experts, sent: [] as string[], fail: false };
  await serve(page, { projects: [project(HARBOUR, "Harbour")] });
  await page.route("**/api/experts**", (r) => {
    const at = new URL(r.request().url()).pathname.replace("/api", "");
    const verb = r.request().method();
    if (verb === "GET") return r.fulfill({ json: { experts: world.experts } });
    world.sent.push(`${verb} ${at}`);
    if (world.fail) return r.fulfill({ status: 409, json: { error: { code: "conflict", message: "There's already an expert called Sound." } } });
    const was = world.experts.find((it) => it.id === ID);
    const expert: Own = at.endsWith("/remove") ? { ...was!, removed: true } : { ...(r.request().postDataJSON() as Own), id: ID, removed: false };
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
const SOUND: Own = { id: ID, name: "Sound", covers: "Music, effects, and how they mix", words: "", removed: false };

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
