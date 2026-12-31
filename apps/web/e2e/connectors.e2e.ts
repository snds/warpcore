import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Settings › Connectors (canvas approved 2026-12-22), against a fake API: what's installed, what isn't, and each sign-in. */
const linear = (more: object = {}) => ({ id: "linear", name: "Linear", usedBy: "Task status mirror", state: "connected", expiresAt: "2027-06-01T12:00:00Z", daysLeft: 160, source: "warpcore", canConnect: true, inUse: true, ...more });
const NEW = { state: "needs_signin", expiresAt: null, daysLeft: null, source: null };
const gitHub = (more: object = {}) => ({ state: "ready", accounts: [{ login: "ana", kind: null, repos: 4, folder: "~/Projects" }], unmatched: [], code: null, canSignIn: true, failed: false, ...more });

type World = { here: boolean; linear: object; synapse: string | null; gitHub: object; serverGitHub: boolean; asked: string[]; signIn: object; repo?: object; onRepo?: (method: string, path: string) => object | undefined };
async function open(page: Page, more: Partial<World> = {}) {
  const world: World = { here: true, linear: linear(), synapse: "this-computer", gitHub: gitHub(), serverGitHub: false, asked: [], signIn: { state: "none" }, ...more };
  await page.route("https://linear.app/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Linear</title>Allow Warpcore?" }));
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const method = r.request().method();
    // Settings > Sync asks behind every page; what's counted here is what this page asks for.
    if (method !== "GET" && path !== "/sync/choices") world.asked.push(`${method} ${path}`);
    const json = (body: unknown, status = 200) => r.fulfill({ status, json: body });
    if (path === "/health") return json({ ok: true });
    if (path === "/me") return json({ identity: { email: world.here ? "you@this-computer.local" : "viewer@example.com", sub: "local" } });
    if (path === "/aliases") return json({ aliases: [] });
    if (path === "/sessions") return json({ sessions: [] });
    if (path === "/projects") return json({ projects: [] });
    if (path === "/connectors") return json({ connectors: [world.linear], apps: [{ id: "synapse", name: "Synapse", where: world.synapse }], github: world.serverGitHub });
    if (path === "/connectors/linear/sign-in") {
      if (method === "GET") return json(world.signIn);
      world.signIn = { state: "waiting" };
      return "canSignIn" in world.linear ? json({ signIn: "https://linear.app/oauth/authorize?state=linear.x" }) : json({ error: { code: "unavailable", message: "No page." } }, 409);
    }
    if (path === "/connectors/linear/team") {
      world.linear = linear({ canSignIn: true });
      return json({ ok: true });
    }
    if (path === "/connectors/linear") {
      world.linear = linear(method === "DELETE" ? NEW : {});
      return json({ ok: true });
    }
    if (path === "/this-computer/tools/github/sign-in") world.gitHub = gitHub({ state: "waiting", accounts: [], code: "AB12-CD34" });
    if (path.startsWith("/this-computer/tools")) return json({ github: world.gitHub, synapse: "on" });
    const repoPath = /^(?:\/this-computer)?\/workspace-repo(\/sync|\/saves)?$/.exec(path);
    if (repoPath && world.repo) {
      world.repo = world.onRepo?.(method, repoPath[1] ?? "") ?? world.repo;
      return json(world.repo);
    }
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto("/settings/connectors");
  await expect(row(page, "synapse")).toBeVisible();
  return world;
}
const repo = (more: object = {}) => ({ state: "off", busy: false, repo: null, offer: null, publicKey: null, key: null, syncedAt: null, trouble: null, ...more });
const KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExample warpcore";
const copied = (more: object = {}) => repo({ state: "on", repo: "ana/notes", publicKey: KEY, syncedAt: "2026-12-01T12:00:00Z", ...more });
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

  test("Linear connects on its own page, then asks which team, with nothing to type", async ({ page }) => {
    // The desktop app hands Linear's page to the browser and stays here, so this page must too.
    const world = await open(page, { linear: linear({ ...NEW, canSignIn: true }) });
    await page.route("https://linear.app/**", (r) => r.abort("aborted"));
    await page.getByRole("button", { name: "Connect Linear" }).click();
    const wait = page.getByRole("dialog", { name: "Sign in to Linear" });
    await expect(wait).toBeVisible();
    await clean(page);
    world.signIn = { state: "failed" };
    const failed = page.getByRole("dialog", { name: "Linear didn't connect" });
    await clean(page);
    await failed.getByRole("button", { name: "Try again" }).click();
    await expect(wait).toBeVisible();
    world.signIn = { state: "choose", teams: [{ key: "ENG", name: "Engineering" }, { key: "OPS", name: "Operations" }] };
    const team = page.getByRole("dialog", { name: "Which team should get the issues?" });
    await team.getByRole("radio", { name: "Operations" }).click();
    await clean(page);
    await team.getByRole("button", { name: "Connect" }).click();
    await expect(group(page, "Installed").locator('[data-connector="linear"]')).toBeVisible();
    expect(world.asked).toEqual(["POST /connectors/linear/sign-in", "POST /connectors/linear/sign-in", "POST /connectors/linear/team"]);
  });

  test("a server's page comes back from Linear's to pick the team, and the person's own app is in the menu", async ({ page }) => {
    await open(page, { here: false, linear: linear({ ...NEW, canSignIn: true }), signIn: { state: "choose", teams: [{ key: "ENG", name: "Engineering" }, { key: "OPS", name: "Operations" }] } });
    await page.getByRole("dialog", { name: "Which team should get the issues?" }).getByRole("button", { name: "Cancel" }).click();
    await row(page, "linear").hover();
    await row(page, "linear").getByRole("button", { name: /More/ }).click();
    await page.getByRole("menuitem", { name: "Use your own Linear app" }).click();
    const dialog = page.getByRole("dialog", { name: "Connect Linear" });
    await expect(dialog.getByRole("link", { name: "Make an app in Linear" })).toHaveAttribute("href", /^https:\/\/linear\.app\/settings\/api\/applications\/new\?/);
    await clean(page);
  });

  test("the desktop app copies the workspace repo to the server in one press, and stops when asked", async ({ page }) => {
    const world = await open(page, { repo: repo({ offer: "ana/notes" }) });
    await expect(group(page, "Not installed").locator('[data-connector="workspace-repo"]')).toContainText("ana/notes · copied to your server");
    world.onRepo = (method) => (method === "POST" ? repo({ state: "waiting", busy: true, repo: "ana/notes", publicKey: KEY, key: KEY }) : undefined);
    await page.getByRole("button", { name: "Connect Workspace repo" }).click();
    await expect(row(page, "workspace-repo")).toContainText("Copying ana/notes");
    await clean(page);
    world.repo = copied();
    await expect(row(page, "workspace-repo")).toContainText("ana/notes · updated Dec 1");
    await expect(row(page, "workspace-repo").getByRole("button", { name: "Connect Workspace repo" })).toHaveCount(0);

    world.onRepo = (method) => (method === "DELETE" ? repo({ offer: "ana/notes" }) : undefined);
    await row(page, "workspace-repo").hover();
    await row(page, "workspace-repo").getByRole("button", { name: /More/ }).click();
    await page.getByRole("menuitem", { name: "Disconnect" }).click();
    await page.getByRole("alertdialog", { name: "Disconnect your workspace repo?" }).or(page.getByRole("dialog", { name: "Disconnect your workspace repo?" })).getByRole("button", { name: "Disconnect" }).click();
    await expect(group(page, "Not installed").locator('[data-connector="workspace-repo"]')).toBeVisible();
    expect(world.asked).toEqual(["POST /this-computer/workspace-repo", "DELETE /this-computer/workspace-repo"]);
  });

  test("on a server's own page the person adds the key on GitHub, and it closes once GitHub has it", async ({ page }) => {
    const waiting = repo({ state: "waiting", repo: "ana/notes", publicKey: KEY, key: KEY, trouble: "no-access" });
    const world = await open(page, { here: false, repo: repo(), onRepo: (method, path) => (method === "POST" && !path ? waiting : undefined) });
    await page.getByRole("button", { name: "Connect Workspace repo" }).click();
    const pick = page.getByRole("dialog", { name: "Connect your workspace repo" });
    await pick.getByLabel("Repo on GitHub").fill("notes");
    await pick.getByRole("button", { name: "Continue" }).click();
    await expect(pick).toContainText("Use owner/name, like ana/notes.");
    await clean(page);
    await pick.getByLabel("Repo on GitHub").fill("https://github.com/ana/notes");
    await pick.getByRole("button", { name: "Continue" }).click();
    const add = page.getByRole("dialog", { name: "Add this key on GitHub" });
    await expect(add).toContainText(KEY);
    await expect(add.getByRole("link", { name: "Open GitHub" }).or(add.getByRole("button", { name: "Open GitHub" }))).toHaveAttribute("href", "https://github.com/ana/notes/settings/keys/new");
    await clean(page);
    await add.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(row(page, "workspace-repo")).toContainText("ana/notes · GitHub needs the key");
    await page.getByRole("button", { name: "Add key Workspace repo" }).click();
    world.repo = copied();
    await expect(add).toBeHidden({ timeout: 10_000 });
    await expect(group(page, "Installed").locator('[data-connector="workspace-repo"]')).toBeVisible();
  });

  test("a workspace repo that needs something says what, with one way to fix it", async ({ page }) => {
    const world = await open(page, { repo: repo({ offer: "ana/notes" }), onRepo: (method) => (method === "POST" ? repo({ offer: "ana/notes", trouble: "not-saved" }) : undefined) });
    await page.getByRole("button", { name: "Connect Workspace repo" }).click();
    await expect(row(page, "workspace-repo")).toContainText("This computer's integrations aren't on GitHub yet");
    await expect(page.getByRole("button", { name: "Try again Workspace repo" })).toBeVisible();
    for (const [trouble, words, button] of [["no-access", "GitHub no longer has the key", "Reconnect"], ["unreachable", "can't reach GitHub", null], ["failed", "couldn't update", "Try again"]] as const) {
      world.onRepo = undefined;
      world.repo = copied({ trouble, ...(trouble === "no-access" ? { key: KEY } : {}) });
      await page.reload();
      await expect(row(page, "workspace-repo")).toContainText(words);
      await expect(page.getByRole("button", { name: /Workspace repo$/ }).filter({ hasText: /Reconnect|Try again/ })).toHaveCount(button ? 1 : 0);
    }
  });

  test("changes on the server are saved with a key from GitHub, and what needs an OK opens on GitHub", async ({ page }) => {
    const saves = (more: object = {}) => copied({ saves: { busy: false, waiting: [], trouble: null, why: [], ...more } });
    const world = await open(page, { here: false, repo: copied(), onRepo: (method, path) => (path === "/saves" ? (method === "DELETE" ? copied() : saves({ waiting: [{ link: "https://github.com/ana/notes/pull/4" }] })) : undefined) });
    const menu = async (name: string) => {
      await row(page, "workspace-repo").hover();
      await row(page, "workspace-repo").getByRole("button", { name: /More/ }).click();
      await page.getByRole("menuitem", { name }).click();
    };
    await menu("Save changes to GitHub");
    const dialog = page.getByRole("dialog", { name: "Save changes to GitHub" });
    await expect(dialog.getByRole("link", { name: "Get a key on GitHub" })).toHaveAttribute("href", /personal-access-tokens\/new\?name=Warpcore\+server&target_name=ana&expires_in=365&actions=write&pull_requests=read$/);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toContainText("Paste the key.");
    await clean(page);
    await dialog.getByLabel("Key from GitHub", { exact: true }).fill("github_pat_example0000000000");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row(page, "workspace-repo")).toContainText("1 change needs your OK");
    await clean(page);
    await page.context().route("https://github.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Pull</title>" }));
    const opened = page.context().waitForEvent("page");
    await page.getByRole("button", { name: "Review Workspace repo" }).click();
    expect((await opened).url()).toBe("https://github.com/ana/notes/pull/4");

    for (const [more, words, button] of [[{ trouble: "token" }, "GitHub needs a new key to save", "New key"], [{ trouble: "failed" }, "a change wasn't saved", "Try again"], [{ trouble: "refused", why: ["It's too big to save from here."] }, "a change wasn't saved", "See why"]] as const) {
      world.repo = saves(more);
      await page.reload();
      await expect(row(page, "workspace-repo")).toContainText(words);
      await expect(page.getByRole("button", { name: `${button} Workspace repo` })).toBeVisible();
    }
    await page.getByRole("button", { name: "See why Workspace repo" }).click();
    await expect(page.getByRole("dialog", { name: "A change wasn't saved" })).toContainText("It's too big to save from here.");
    await page.getByRole("button", { name: "Done" }).click();
    await menu("Stop saving to GitHub");
    await expect(row(page, "workspace-repo")).toContainText("ana/notes · updated Dec 1");
  });

  test("a sign-in that's ending asks for one thing, and GitHub's sign-in shows its code until it's done", async ({ page }) => {
    const world = await open(page, { linear: linear({ state: "expiring", expiresAt: "2026-12-25T12:00:00Z", daysLeft: 2, source: "synapse" }), gitHub: gitHub({ state: "signed-out", accounts: [] }) });
    await expect(row(page, "linear")).toContainText("Signs out Dec 25");
    await expect(page.getByRole("button", { name: "Reconnect Linear" })).toBeVisible();
    // Never the same thing twice in one row, and there's nothing else to do with a shared sign-in.
    await expect(row(page, "linear").getByRole("button", { name: /More/ })).toHaveCount(0);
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

/** The person's other apps, kept by a fake API that signs in when the test says the browser is done. */
type App = { id: string; name: string; url: string; listed: boolean; enabled: boolean; state: string; rules: Record<string, string>; abilities: object[]; addedAt: string; changedAt: string };
const NOTION = "https://mcp.notion.com/mcp";
const app = (more: Partial<App> = {}): App => ({
  id: "11111111-1111-4111-8111-111111111111", name: "Notion", url: NOTION, listed: true, enabled: true, state: "connected",
  rules: { read: "always", change: "ask", delete: "never" },
  abilities: [{ name: "search", title: "Search", kind: "read" }, { name: "fetch", title: "Open a page", kind: "read" }, { name: "create", title: "Create pages", kind: "change" }],
  addedAt: "2026-12-23T10:00:00Z", changedAt: "2026-12-23T10:00:00Z", ...more,
});
async function withApps(page: Page, apps: App[], more: Partial<World> = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  const kept = { apps, sent, available: true };
  await page.route("https://mcp.notion.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Notion</title>Allow Warpcore?" }));
  const world = await open(page, more);
  await page.route("**/api/connectors/apps**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api/connectors/apps", "");
    const method = r.request().method();
    const body = r.request().postDataJSON() as Record<string, unknown> | null;
    if (method !== "GET") sent.push({ method, path, body });
    const one = kept.apps.find((it) => path.startsWith(`/${it.id}`));
    if (path === "/choices") return r.fulfill({ json: { choices: [] } });
    if (method === "GET") return r.fulfill({ json: { available: kept.available, apps: kept.apps } });
    if (path === "/look") return String(body!.url).includes("nothing") ? r.fulfill({ status: 422, json: { error: { code: "conflict", message: "No app Warpcore can use answers there." } } }) : r.fulfill({ json: { name: "Example Tools", url: body!.url, listed: false, needsSignIn: false, abilities: [{ name: "find", title: "Find things", kind: "read" }] } });
    if (path === "" || path.endsWith("/sign-in")) {
      if (one || body!.url === NOTION) return r.fulfill({ json: { signIn: "https://mcp.notion.com/authorize?state=x" } });
      const added = app({ id: "22222222-2222-4222-8222-222222222222", name: "Example Tools", url: String(body!.url), listed: false, rules: body!.rules as Record<string, string>, abilities: [{ name: "find", title: "Find things", kind: "read" }] });
      kept.apps = [...kept.apps, added];
      return r.fulfill({ json: { app: added } });
    }
    if (method === "PATCH") {
      Object.assign(one!, body);
      return r.fulfill({ json: { app: one } });
    }
    kept.apps = kept.apps.filter((it) => it !== one);
    return r.fulfill({ json: { ok: true } });
  });
  await page.reload();
  await expect(page.getByRole("searchbox", { name: "Search connectors" })).toBeVisible();
  return Object.assign(world, kept, { kept });
}

test.describe("other apps, desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("one from the list: what it may do first, then its own sign-in in this tab", async ({ page }) => {
    const { sent } = await withApps(page, [], { here: false });
    await expect(group(page, "Not installed").locator('[data-connector="notion"]')).toContainText("Pages and databases");
    await clean(page);
    await page.getByRole("button", { name: "Add Notion" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Notion?" });
    await expect(dialog.getByRole("combobox", { name: "Read" })).toContainText("Always");
    await expect(dialog.getByRole("combobox", { name: "Delete" })).toContainText("Never");
    await clean(page);
    await dialog.getByRole("combobox", { name: "Read" }).click();
    await page.getByRole("option", { name: "Ask first" }).click();
    await dialog.getByRole("button", { name: "Sign in to Notion" }).click();
    await expect(page).toHaveURL(/mcp\.notion\.com\/authorize/);
    expect(sent).toEqual([{ method: "POST", path: "", body: { url: NOTION, rules: { read: "ask", change: "ask", delete: "never" } } }]);
  });

  test("the desktop app waits for the browser, and closes itself once it's done", async ({ page }) => {
    const { kept } = await withApps(page, []);
    // The desktop app keeps its page and hands the address to the person's browser.
    await page.route("https://mcp.notion.com/**", (r) => r.abort("aborted"));
    await page.getByRole("button", { name: "Add Notion" }).click();
    await page.getByRole("button", { name: "Sign in to Notion" }).click();
    const waiting = page.getByRole("dialog", { name: "Sign in to Notion" });
    await expect(waiting).toContainText("Waiting for your browser");
    await clean(page);
    kept.apps = [app()];
    await expect(waiting).toBeHidden();
    await expect(group(page, "Installed").locator('[data-connector="notion"]')).toContainText("Notion");
  });

  test("by address: a wrong one says so at the field, and one nobody checked says that", async ({ page }) => {
    const { sent } = await withApps(page, []);
    await page.getByRole("button", { name: "Add by address" }).click();
    const field = page.getByRole("textbox", { name: "Address" });
    await field.fill("http://192.168.1.4/mcp");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Use an https address on the internet")).toBeVisible();
    expect(sent).toEqual([]);
    await field.fill("https://nothing.example.com/mcp");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("No app Warpcore can use answers there.")).toBeVisible();
    await clean(page);
    await field.fill("https://tools.example.com/mcp");
    await page.getByRole("button", { name: "Continue" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Example Tools?" });
    await expect(dialog).toContainText("Nobody has checked this app");
    await expect(dialog).toContainText("Find things");
    await expect(dialog.getByRole("combobox")).toHaveCount(1);
    await clean(page);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(group(page, "Installed")).toContainText("Example Tools");
  });

  test("an installed one turns off, changes its rules, and is removed; one signed out asks for that alone", async ({ page }) => {
    const { sent, kept } = await withApps(page, [app()]);
    const path = `/${app().id}`;
    await row(page, "notion").getByRole("switch", { name: "Notion" }).click();
    await expect(row(page, "notion")).toContainText("off");
    await row(page, "notion").getByRole("button", { name: /^Notion/ }).click();
    await expect(page).toHaveURL(/\/settings\/connectors\/notion$/);
    const its = page.getByRole("region", { name: "Chats may" });
    await expect(its).toContainText("Search, Open a page");
    await clean(page);
    await its.getByRole("combobox", { name: "Add and change" }).click();
    await page.getByRole("option", { name: "Never" }).click();
    await expect.poll(() => sent).toEqual([
      { method: "PATCH", path, body: { enabled: false } },
      { method: "PATCH", path, body: { rules: { read: "always", change: "never", delete: "never" } } },
    ]);
    await page.getByRole("button", { name: "Remove Notion…" }).click();
    const sure = page.getByRole("alertdialog", { name: "Remove Notion?" }).or(page.getByRole("dialog", { name: "Remove Notion?" }));
    await expect(sure).toContainText("Chats stop using it.");
    await clean(page);
    await sure.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(group(page, "Not installed").locator('[data-connector="notion"]')).toBeVisible();
    kept.apps = [app({ state: "needs_signin" })];
    await page.goto("/settings/connectors");
    await expect(row(page, "notion")).toContainText("Signed out");
    await expect(row(page, "notion").getByRole("switch")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reconnect Notion" })).toBeVisible();
  });

  test("search and the filters narrow the list, and nothing is offered where nothing can be kept", async ({ page }) => {
    const { kept } = await withApps(page, [app()]);
    await page.getByRole("radio", { name: "Not installed" }).click();
    await expect(group(page, "Installed")).toHaveCount(0);
    await page.getByRole("radio", { name: "All", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search connectors" }).fill("sen");
    await expect(page.locator("[data-connector]")).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search connectors" }).fill("zzz");
    await expect(page.getByText("Nothing matches")).toBeVisible();
    kept.available = false;
    await page.reload();
    await expect(row(page, "synapse")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add by address" })).toHaveCount(0);
    await expect(row(page, "notion")).toHaveCount(0);
  });
});

test.describe("other apps, phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a row opens its page, with everything it can do there", async ({ page }) => {
    await withApps(page, [app()], { here: false });
    await clean(page);
    await row(page, "notion").getByRole("button", { name: /^Notion/ }).tap();
    await expect(page.getByRole("switch", { name: "On" })).toBeChecked();
    await expect(page.getByRole("button", { name: "Remove Notion…" })).toBeVisible();
    await clean(page);
  });
});
