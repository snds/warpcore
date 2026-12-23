import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Settings › Connectors (canvas approved 2026-12-22), against a fake API: what's installed, what isn't, and each sign-in. */
const linear = (more: object = {}) => ({ id: "linear", name: "Linear", usedBy: "Task status mirror", state: "connected", expiresAt: "2027-06-01T12:00:00Z", daysLeft: 160, source: "warpcore", canConnect: true, inUse: true, ...more });
const NEW = { state: "needs_signin", expiresAt: null, daysLeft: null, source: null };
const gitHub = (more: object = {}) => ({ state: "ready", accounts: [{ login: "ana", kind: null, repos: 4, folder: "~/Projects" }], unmatched: [], code: null, canSignIn: true, failed: false, ...more });

type World = { here: boolean; linear: object; synapse: string | null; gitHub: object; serverGitHub: boolean; asked: string[] };
async function open(page: Page, more: Partial<World> = {}) {
  const world: World = { here: true, linear: linear(), synapse: "this-computer", gitHub: gitHub(), serverGitHub: false, asked: [], ...more };
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const method = r.request().method();
    if (method !== "GET") world.asked.push(`${method} ${path}`);
    const json = (body: unknown, status = 200) => r.fulfill({ status, json: body });
    if (path === "/health") return json({ ok: true });
    if (path === "/me") return json({ identity: { email: world.here ? "you@this-computer.local" : "viewer@example.com", sub: "local" } });
    if (path === "/aliases") return json({ aliases: [] });
    if (path === "/sessions") return json({ sessions: [] });
    if (path === "/projects") return json({ projects: [] });
    if (path === "/connectors") return json({ connectors: [world.linear], apps: [{ id: "synapse", name: "Synapse", where: world.synapse }], github: world.serverGitHub });
    if (path === "/connectors/linear") {
      world.linear = linear(method === "DELETE" ? NEW : {});
      return json({ ok: true });
    }
    if (path === "/this-computer/tools/github/sign-in") world.gitHub = gitHub({ state: "waiting", accounts: [], code: "AB12-CD34" });
    if (path.startsWith("/this-computer/tools")) return json({ github: world.gitHub, synapse: "on" });
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto("/settings/connectors");
  await expect(row(page, "synapse")).toBeVisible();
  return world;
}
const row = (page: Page, id: string) => page.locator(`[data-connector="${id}"]`);
const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("installed ones say what they're for; Linear can be disconnected, and then waits with what isn't installed", async ({ page }) => {
    const world = await open(page);
    await expect(group(page, "Installed").getByRole("listitem")).toHaveCount(3);
    await expect(group(page, "Not installed")).toHaveCount(0);
    await expect(row(page, "github")).toContainText("Repos and pull requests · ana");
    await expect(row(page, "synapse")).toContainText("Your workspace · on this computer");
    await clean(page);

    await row(page, "linear").hover();
    await row(page, "linear").getByRole("button", { name: /More/ }).click();
    await page.getByRole("menuitem", { name: "Disconnect" }).click();
    await page.getByRole("alertdialog", { name: "Disconnect Linear?" }).or(page.getByRole("dialog", { name: "Disconnect Linear?" })).getByRole("button", { name: "Disconnect" }).click();
    await expect(group(page, "Not installed").locator('[data-connector="linear"]')).toBeVisible();
    expect(world.asked).toEqual(["DELETE /connectors/linear"]);

    await page.getByRole("button", { name: "Connect Linear" }).click();
    const dialog = page.getByRole("dialog", { name: "Connect Linear" });
    await dialog.getByLabel("Client ID").fill("id");
    await dialog.getByLabel("Client secret", { exact: true }).fill("a-secret");
    await dialog.getByLabel("Team key").fill("eng");
    await dialog.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(group(page, "Installed").locator('[data-connector="linear"]')).toBeVisible();
  });

  test("a sign-in that's ending asks for one thing, and GitHub's sign-in shows its code until it's done", async ({ page }) => {
    const world = await open(page, { linear: linear({ state: "expiring", expiresAt: "2026-12-25T12:00:00Z", daysLeft: 2, source: "synapse" }), gitHub: gitHub({ state: "signed-out", accounts: [] }) });
    await expect(row(page, "linear")).toContainText("Signs out Dec 25");
    await expect(page.getByRole("button", { name: "Reconnect Linear" })).toBeVisible();
    await page.getByRole("button", { name: "Sign in to GitHub" }).click();
    await expect(row(page, "github")).toContainText("Type AB12-CD34 on GitHub's page");
    await clean(page);
    world.gitHub = gitHub();
    await expect(group(page, "Installed").locator('[data-connector="github"]')).toContainText("ana");
  });

  test("on a server GitHub is there only when the server has it, and Synapse says it's optional", async ({ page }) => {
    await open(page, { here: false, synapse: null });
    await expect(row(page, "github")).toHaveCount(0);
    await expect(group(page, "Not installed").locator('[data-connector="synapse"]')).toContainText("Warpcore works without it.");
    await open(page, { here: false, serverGitHub: true });
    await expect(row(page, "github")).toContainText("the server's own sign-in");
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the whole row connects", async ({ page }) => {
    await open(page, { here: false, linear: linear(NEW) });
    await clean(page);
    await row(page, "linear").getByRole("button", { name: "Linear", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Connect Linear" })).toBeVisible();
  });
});
