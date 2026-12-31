import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Several accounts of one app (accounts canvas, approved 2026-12-28), against a fake API. */
const NOTION = "https://mcp.notion.com/mcp";
const GITHUB = "https://github.com";
const GARDEN = "44444444-4444-4444-8444-444444444444";
const account = (more: object = {}) => ({
  id: "11111111-1111-4111-8111-111111111111", name: "Notion", url: NOTION, account: "ana@example.com", usedBy: "you", kind: "personal", onlyProject: null, listed: true, enabled: true, state: "connected",
  rules: { read: "always", change: "ask", delete: "never" },
  abilities: [{ name: "search", title: "Search", kind: "read" }, { name: "create", title: "Create pages", kind: "change" }],
  addedAt: "2026-12-23T10:00:00Z", changedAt: "2026-12-23T10:00:00Z", ...more,
});
const home = account();
const agents = account({ id: "33333333-3333-4333-8333-333333333333", account: "bots@example.com", usedBy: "agents", addedAt: "2026-12-24T10:00:00Z", changedAt: "2026-12-24T10:00:00Z" });
type Choice = { app: string; place: { in: string; id?: string }; account?: string | null };

async function open(page: Page, at: string, apps: ReturnType<typeof account>[], { here = true, choices = [] as Choice[], gitHub = false } = {}) {
  const world = { apps, choices, sent: [] as { method: string; path: string; body: unknown }[] };
  // The desktop app keeps its page, and hands the address to the person's browser.
  await page.route("https://mcp.notion.com/**", (r) => r.abort("aborted"));
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const method = r.request().method();
    const body = r.request().postDataJSON() as Record<string, unknown> | null;
    const json = (it: unknown, status = 200) => r.fulfill({ status, json: it });
    if (path === "/health") return json({ ok: true });
    if (path === "/me") return json({ identity: { email: here ? "you@this-computer.local" : "viewer@example.com", sub: "local" } });
    if (path === "/aliases") return json({ aliases: [] });
    if (path === "/sessions") return json({ sessions: [] });
    if (path === "/projects") return json({ projects: [{ id: GARDEN, name: "Garden", folder: "garden", partition: "personal", archived: false, unsorted: false, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z" }] });
    if (path === "/connectors") return json({ connectors: [], apps: [], github: false });
    if (!path.startsWith("/connectors/apps")) return json({ error: { code: "not_found", message: "No such route." } }, 404);
    const rest = path.replace("/connectors/apps", "");
    if (method !== "GET") world.sent.push({ method, path: rest, body });
    if (rest === "/choices") {
      const next = body as Choice | null;
      if (method === "PUT") world.choices = [...world.choices.filter((it) => JSON.stringify(it.place) !== JSON.stringify(next!.place)), ...(next!.account === undefined ? [] : [next!])];
      return json({ choices: world.choices });
    }
    if (rest.endsWith("/repos")) return json({ repos: Array.from({ length: 7 }, (_, n) => ({ repo: `ana/repo-${n + 1}`, change: n > 0 })), more: false, ...(gitHub ? { grant: "https://github.com/apps/warpcore/installations/new" } : {}) });
    if (method === "GET") return json({ available: true, apps: world.apps, gitHub });
    if (method === "POST" && body?.url === GITHUB) return json({ signIn: "https://github.com/login/device", code: "AB12-34CD", ...(here ? { opened: true } : {}) });
    if (method === "POST") return json({ signIn: "https://mcp.notion.com/authorize?state=x" });
    const one = world.apps.find((it) => rest === `/${it.id}`)!;
    if (method === "PATCH") return json({ app: Object.assign(one, body) });
    world.apps = world.apps.filter((it) => it !== one);
    return json({ ok: true });
  });
  await page.goto(at);
  return world;
}
const APP = "/settings/connectors/notion";
const onGitHub = (more: object) => account({ name: "GitHub", url: GITHUB, abilities: [], addedAt: "1970-01-01T00:00:00Z", changedAt: "1970-01-01T00:00:00Z", ...more });
const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const accounts = (page: Page) => page.locator("[data-account]");
const pickIn = async (page: Page, box: ReturnType<Page["getByRole"]>, name: string) => {
  await box.click();
  await page.getByRole("option", { name }).click();
};

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("one account shows its name and nothing else about accounts", async ({ page }) => {
    await open(page, "/settings/connectors", [{ ...home }]);
    await expect(page.locator('[data-connector="notion"]')).toContainText("ana@example.com");
    await page.locator('[data-connector="notion"]').getByRole("button", { name: /^Notion/ }).click();
    await expect(accounts(page)).toHaveCount(1);
    await expect(group(page, "Which one to use")).toHaveCount(0);
    await clean(page);
  });

  test("another one: the browser signs in, then it asks who uses it", async ({ page }) => {
    const world = await open(page, APP, [{ ...home }]);
    await page.getByRole("button", { name: "Add account" }).click();
    await expect(page.getByRole("dialog", { name: "Sign in to Notion" })).toBeVisible();
    world.apps = [...world.apps, { ...agents, usedBy: "you" }];
    const add = page.getByRole("dialog", { name: "Add bots@example.com?" });
    await expect(add.getByRole("radio", { name: /Your agents/ })).toBeChecked();
    await clean(page);
    await add.getByRole("radio", { name: "Work", exact: true }).click();
    await add.getByRole("button", { name: "Add account" }).click();
    await expect(add).toBeHidden();
    expect(world.sent).toEqual([
      { method: "POST", path: "", body: { url: NOTION, another: true } },
      { method: "PATCH", path: `/${agents.id}`, body: { usedBy: "agents", kind: "work" } },
    ]);
    await expect(accounts(page).nth(1)).toContainText("Work");
  });

  test("the same account coming back says so, and one given up on is signed out again", async ({ page }) => {
    const world = await open(page, `${APP}?account=${home.id}`, [{ ...home, changedAt: "2026-12-25T10:00:00Z" }], { here: false });
    const same = page.getByRole("dialog", { name: "Notion signed you in as ana@example.com again" });
    await expect(same).toBeVisible();
    await expect(page).toHaveURL(/\/connectors\/notion$/);
    await clean(page);
    await same.getByRole("button", { name: "Cancel" }).click();
    world.apps = [{ ...home }, { ...agents, account: "", usedBy: "you" }];
    await page.goto(`${APP}?account=${agents.id}`);
    const add = page.getByRole("dialog", { name: "Add this Notion account?" });
    await add.getByRole("button", { name: "Add account" }).click();
    await expect(add).toContainText("Enter a name.");
    await clean(page);
    await add.getByRole("button", { name: "Cancel" }).click();
    await expect(accounts(page)).toHaveCount(1);
    expect(world.sent).toEqual([{ method: "DELETE", path: `/${agents.id}`, body: null }]);
  });

  test("which one to use, by default and in one project", async ({ page }) => {
    const world = await open(page, APP, [{ ...home }, { ...agents }]);
    const which = group(page, "Which one to use");
    await expect(which.getByRole("combobox", { name: "Work your agents do" })).toContainText("bots@example.com");
    await expect(which).toContainText("The same in every project");
    await clean(page);
    await which.getByRole("button", { name: "Change projects" }).click();
    const dialog = page.getByRole("dialog", { name: "Notion in your projects" });
    await pickIn(page, dialog.getByRole("combobox", { name: "Account in Garden" }), "ana@example.com");
    await expect(dialog.getByRole("combobox")).toContainText("ana@example.com");
    await clean(page);
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(which).toContainText("Garden: ana@example.com");
    expect(world.choices).toEqual([{ app: NOTION, place: { in: "project", id: GARDEN }, account: home.id }]);
  });

  test("one account: a new name, who uses it; removing it shows what uses it, and gives that another", async ({ page }) => {
    const world = await open(page, `/settings/connectors/${agents.id}`, [{ ...home }, { ...agents }], { choices: [{ app: NOTION, place: { in: "project", id: GARDEN }, account: agents.id }] });
    await expect(group(page, "Used by")).toContainText("Every project");
    await clean(page);
    await page.getByRole("textbox", { name: "Name" }).fill("Bots");
    await page.getByRole("textbox", { name: "Name" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Bots" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Remove account…" }).click();
    const sure = page.getByRole("alertdialog", { name: "Remove Bots?" }).or(page.getByRole("dialog", { name: "Remove Bots?" }));
    await expect(sure.getByRole("combobox", { name: "In Garden, instead" })).toContainText("None");
    await pickIn(page, sure.getByRole("combobox", { name: "In Garden, instead" }), "ana@example.com");
    await clean(page);
    await sure.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page).toHaveURL(/\/connectors\/notion$/);
    await expect(accounts(page)).toHaveCount(1);
    expect(world.sent.at(-1)).toMatchObject({ method: "DELETE", path: `/${agents.id}` });
    expect(world.choices[0]).toMatchObject({ account: home.id });
  });
});

/** The project's own page, where people add things in the midst of work. */
const PAGE = `/projects/${GARDEN}?view=context`;
test.describe("in a project", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("it says who it works as; another is picked, and an app left out comes back with Undo", async ({ page }) => {
    const world = await open(page, PAGE, [{ ...home }, { ...agents }]);
    const its = group(page, "Tools and skills");
    await its.getByRole("button", { name: "Notion account, bots@example.com" }).click();
    await clean(page);
    await page.getByRole("menuitemradio", { name: /ana@example.com/ }).click();
    await page.getByRole("button", { name: "Notion account, ana@example.com" }).click();
    await page.getByRole("menuitem", { name: "Don't use Notion here" }).click();
    await expect(its.getByRole("button", { name: /Notion account/ })).toHaveCount(0);
    expect(world.choices).toEqual([{ app: NOTION, place: { in: "project", id: GARDEN }, account: null }]);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(its.getByRole("button", { name: "Notion account, ana@example.com" })).toBeVisible();
    expect(world.sent.every((it) => it.method === "PUT")).toBe(true);
  });

  test("a new account starts in this project, unless the person says every project", async ({ page }) => {
    const world = await open(page, `${PAGE}&account=${agents.id}`, [{ ...home }, { ...agents, usedBy: "you" }], { here: false });
    const add = page.getByRole("dialog", { name: "Add bots@example.com?" });
    await expect(add.getByRole("radio", { name: "Garden" })).toBeChecked();
    await expect(page).toHaveURL(/\?view=context$/);
    await clean(page);
    await add.getByRole("button", { name: "Add account" }).click();
    await expect(group(page, "Tools and skills").getByRole("button", { name: "Notion account, bots@example.com" })).toBeVisible();
    expect(world.sent).toEqual([
      { method: "PATCH", path: `/${agents.id}`, body: { usedBy: "agents", onlyProject: GARDEN } },
      { method: "PUT", path: "/choices", body: { app: NOTION, place: { in: "project", id: GARDEN }, account: agents.id } },
    ]);
  });

  test("an app signs in to another account, for this project; its settings show the same", async ({ page }) => {
    const world = await open(page, PAGE, [{ ...agents }]);
    await page.getByRole("button", { name: "Notion account, Connected" }).or(page.getByRole("button", { name: "Notion account, bots@example.com" })).click();
    await page.getByRole("menuitem", { name: "Add account" }).click();
    await expect(page.getByRole("dialog", { name: "Sign in to Notion" })).toBeVisible();
    expect(world.sent).toEqual([{ method: "POST", path: "", body: { url: NOTION, another: true, project: GARDEN } }]);
    await page.goto(`/projects/${GARDEN}/settings/connectors`);
    await expect(group(page, "Tools and skills").getByRole("button", { name: "Notion account, bots@example.com" })).toBeVisible();
    await clean(page);
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("an account opens from its app, and Back returns there", async ({ page }) => {
    await open(page, APP, [{ ...home }, { ...agents }], { here: false });
    await expect(page.getByRole("switch", { name: "On" })).toBeChecked();
    await clean(page);
    await accounts(page).nth(1).getByRole("button").first().tap();
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("bots@example.com");
    await clean(page);
    await page.getByRole("button", { name: "Back to Notion" }).tap();
    await expect(accounts(page)).toHaveCount(2);
  });
});

for (const [name, viewport] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]] as const)
  test(`GitHub's accounts, on a ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const mine = onGitHub({ account: "ana" });
    const world = await open(page, "/settings/connectors/github", [mine]);
    await expect(accounts(page)).toHaveCount(1);
    // gh and git keep the sign-ins, and chats get no abilities from it.
    await expect(group(page, "Chats may")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Remove GitHub…" })).toHaveCount(0);
    await clean(page);

    await page.getByRole("button", { name: "Add account" }).click();
    await expect(page.getByRole("dialog", { name: "Sign in to GitHub" })).toContainText("Type AB12-34CD on the page in your browser.");
    await clean(page);
    world.apps = [{ ...mine, usedBy: "you" }, onGitHub({ id: agents.id, account: "ana-bots", usedBy: "you", kind: null, addedAt: "2026-12-29T10:00:00Z", changedAt: "2026-12-29T10:00:00Z" })];
    const add = page.getByRole("dialog", { name: "Add ana-bots?" });
    await expect(add).toBeVisible({ timeout: 10_000 });
    await add.getByRole("button", { name: "Add account" }).click();
    await expect(accounts(page)).toHaveCount(2);
    await expect(group(page, "Which one to use").getByRole("combobox")).toContainText("ana-bots");
    await clean(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/github-${name}.png` });

    await accounts(page).filter({ hasText: "ana-bots" }).click();
    const reach = group(page, "Can reach");
    await expect(reach.getByRole("listitem")).toHaveCount(6);
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveCount(0);
    await clean(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/github-account-${name}.png`, fullPage: true });
    await reach.getByRole("button", { name: "Show 2 more" }).click();
    await expect(reach.getByRole("listitem")).toHaveCount(7);
    await page.getByRole("button", { name: "Remove account…" }).click();
    await expect(page.getByText("Git on this computer stays signed in.")).toBeVisible();
    await clean(page);
  });

test("GitHub with no pick leaves each repo its own account", async ({ page }) => {
  await open(page, "/settings/connectors/github", [onGitHub({ account: "ana" }), onGitHub({ id: agents.id, account: "ana-work", kind: "work" })]);
  await expect(group(page, "Which one to use").getByRole("combobox")).toContainText("Each repo's own");
  await page.goto(`/projects/${GARDEN}?view=context`);
  await expect(page.getByRole("button", { name: "GitHub account, Each repo's own" })).toBeVisible();
});

for (const [name, viewport, colorScheme] of [["desktop", { width: 1280, height: 800 }, "light"], ["phone", { width: 390, height: 844 }, "dark"]] as const)
  test.describe(`GitHub on a server, ${name}`, () => {
    test.use({ viewport, colorScheme });
    test("signs in with a code, twice, and says which repos each may use", async ({ page, context }) => {
      await context.route("https://github.com/**", (r) => r.fulfill({ contentType: "text/html", body: "GitHub" }));
      const world = await open(page, "/settings/connectors", [], { here: false, gitHub: true });
      const shot = async (at: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/server-${at}-${name}.png` })));
      await page.getByRole("button", { name: name === "phone" ? "GitHub" : /^Sign in/ }).first().click();
      const wait = page.getByRole("dialog", { name: "Sign in to GitHub" });
      await expect(wait).toContainText("AB12-34CD");
      await clean(page);
      await shot("code");
      const [tab] = await Promise.all([context.waitForEvent("page"), wait.getByRole("button", { name: "Open GitHub" }).click()]);
      expect(tab.url()).toBe("https://github.com/login/device");
      await tab.close();
      const mine = onGitHub({ account: "ana", usedBy: "agents" });
      world.apps = [mine];
      await expect(wait).toHaveCount(0, { timeout: 10_000 });

      await page.goto("/settings/connectors/github");
      await page.getByRole("button", { name: "Add account" }).click();
      await expect(wait).toBeVisible();
      world.apps = [mine, onGitHub({ id: agents.id, account: "ana-bots", usedBy: "you", kind: null, addedAt: "2026-12-29T10:00:00Z", changedAt: "2026-12-29T10:00:00Z" })];
      const add = page.getByRole("dialog", { name: "Add ana-bots?" });
      await expect(add).toBeVisible({ timeout: 10_000 });
      await add.getByRole("button", { name: "Add account" }).click();
      await accounts(page).filter({ hasText: "ana-bots" }).click();
      await expect(group(page, "Can reach").getByText("Pick repos on GitHub")).toBeVisible();
      await shot("account");
      await clean(page);
      await page.getByRole("button", { name: "Remove account…" }).click();
      await expect(page.getByText("Warpcore signs out and forgets the account.")).toBeVisible();
    });
  });

test("a server that can't sign in to GitHub offers nothing new", async ({ page }) => {
  await open(page, "/settings/connectors", [], { here: false });
  await expect(page.getByText("Notion")).toBeVisible();
  await expect(page.getByText("GitHub", { exact: true })).toHaveCount(0);
});
