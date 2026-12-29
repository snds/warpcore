import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Settings › Providers › Helper ("A helper that learns", approved 2026-12-28), against a fake API. */
const LESSONS = [
  { about: "names", id: "n1", swap: null, chats: 3, helped: 14, at: "2026-12-20T10:00:00.000Z" },
  { about: "names", id: "n2", swap: { from: "variables", to: "tokens" }, chats: 2, helped: 1, at: "2026-12-21T10:00:00.000Z" },
  { about: "sources", id: "s1", what: "documents", from: "Trace Tool", helped: 2, at: "2026-12-20T10:00:00.000Z" },
];
const plan = { state: "off", signInUrl: null, failed: null, progress: null };
async function open(page: Page, lessons: object[] = LESSONS) {
  const world = { lessons, state: "ready", asked: [] as unknown[] };
  const computer = () => ({ claudeCode: { ...plan, state: "ready" }, chatGpt: plan, copilot: plan, grok: plan, apps: [], helper: { state: world.state, got: 1, size: 1, short: 0, memory: { takes: 3e9, of: 16e9 } }, answers: true, canKeepKeys: true });
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const method = r.request().method();
    const json = (body: unknown, status = 200) => r.fulfill({ status, json: body });
    if (path === "/health") return json({ ok: true });
    if (path === "/me") return json({ identity: { email: "you@this-computer.local", sub: "local" } });
    if (path === "/aliases") return json({ aliases: [] });
    if (path === "/sessions") return json({ sessions: [] });
    if (path === "/projects") return json({ projects: [] });
    if (path === "/this-computer") return json(computer());
    if (path === "/this-computer/helper") {
      const body = r.request().postDataJSON() as { on: boolean };
      world.asked.push(body);
      world.state = body.on ? "ready" : "off";
      return json(computer());
    }
    if (path.startsWith("/lessons")) {
      if (method === "DELETE") world.lessons = world.lessons.filter((it) => (it as { id: string }).id !== path.split("/")[2]);
      return json({ lessons: world.lessons });
    }
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto("/settings/models/~helper");
  return world;
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test("every lesson says where it came from, and can be forgotten", async ({ page }) => {
  await open(page);
  const names = page.getByRole("region", { name: "Naming chats" });
  await expect(names).toContainText("Leave the project's name out");
  await expect(names).toContainText("From 3 chats you renamed · helped 14 times");
  await expect(page.getByRole("region", { name: "Checking sources" })).toContainText("“Looks through your files” is fine");
  await shot(page, "helper");
  await clean(page);
  await page.getByRole("button", { name: "Forget: “Looks through your files” is fine" }).click();
  await expect(page.getByRole("region", { name: "Checking sources" })).toHaveCount(0);
  await expect(names.getByRole("listitem")).toHaveCount(2);
});

test("it can be turned off, and says what changes", async ({ page }) => {
  const world = await open(page, []);
  await expect(page.getByText("Nothing learned yet")).toBeVisible();
  await expect(page.getByText("Up to 3 of 16 GB of memory")).toBeVisible();
  await page.getByRole("switch", { name: "Use the helper" }).click();
  await expect(page.getByText("Your agents name chats instead")).toBeVisible();
  expect(world.asked).toEqual([{ on: false }]);
  await shot(page, "helper-off");
  await clean(page);
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("it has its own screen, with Back", async ({ page }) => {
    await open(page);
    await expect(page.getByRole("button", { name: "Back to Providers" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Naming chats" })).toBeVisible();
    await shot(page, "helper-phone");
    await clean(page);
  });
});
