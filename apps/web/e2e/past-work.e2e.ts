import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Settings › Past work (canvas approved 2026-12-22), against a fake API: found, picked, coming in, and its history. */
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = new Date().toISOString();
const project = (name: string, kind: "repo" | "folder", chats: number, guess: "personal" | "work" | "unclear", more: object = {}) => ({ sourceId: `${kind}:${name}`, name, description: kind === "repo" ? `me/${name}` : `~/${name}`, kind, skipped: false, chats, newChats: chats, artifacts: 0, files: 0, hasInstructions: false, updatedAt: NOW, work: { guess, why: guess === "unclear" ? "acme isn't one of your accounts." : "" }, match: null, ...more });
const PREVIEW = {
  id: ID(1),
  source: "claude-code",
  projects: [project("warpcore", "repo", 31, "personal", { match: { projectId: ID(9), name: "Warpcore", partition: "personal", imported: false } }), project("unicron", "repo", 14, "personal"), project("portal", "repo", 4, "unclear"), project("billing", "repo", 6, "work"), project("scratch", "folder", 3, "unclear")],
  loose: { chats: 0, newChats: 0, artifacts: 0 },
  skipped: [],
};
const run = (n: number, source: string, more: object = {}) => ({ id: ID(n), source, state: "done", counts: { projects: 0, chats: 3, artifacts: 0, files: 0, failed: 0 }, error: null, createdAt: NOW, finishedAt: NOW, failures: [], into: ["Warpcore"], progress: null, ...more });
const MISSED = [{ kind: "chat", sourceId: "codex:1", title: "Fix the login redirect", error: "the file is damaged" }];

type World = { here: boolean; synapse: boolean; past: object; imports: object[]; sources: object[]; asked: { path: string; body: unknown }[] };
const found = (more: object = {}) => ({ apps: [{ app: "claude-code", chats: 86, projects: 9, fresh: 86 }, { app: "codex", chats: 14, projects: 3, fresh: 14 }], export: { savedAt: NOW, chats: 142, projects: 6, fresh: 142 }, auto: true, ...more });

async function open(page: Page, more: Partial<World> = {}) {
  const world: World = { here: true, synapse: false, past: found(), imports: [], sources: [], asked: [], ...more };
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const method = r.request().method();
    if (method !== "GET") world.asked.push({ path, body: r.request().postDataJSON() as unknown });
    const json = (body: unknown, status = 200) => r.fulfill({ status, json: body });
    if (path === "/health") return json({ ok: true });
    if (path === "/me") return json({ identity: { email: world.here ? "you@this-computer.local" : "viewer@example.com", sub: "local" } });
    if (path === "/aliases") return json({ aliases: [] });
    if (path === "/sessions") return json({ sessions: [] });
    if (path === "/projects") return json({ projects: [] });
    if (path === "/imports") return json({ imports: world.imports, sources: world.sources, synapse: world.synapse });
    if (path === "/this-computer/past-work") return method === "PUT" ? r.fulfill({ status: 204 }) : json(world.past);
    if (path === "/this-computer/past-work/preview" || path === "/imports/agents") return json(PREVIEW, 201);
    if (path.endsWith("/run")) {
      const running = run(1, "claude-code", { state: "running", progress: { done: 20, total: 45 } });
      world.imports = [running];
      world.sources = [{ source: "claude-code", chats: 20, projects: 1, failed: 0, lastAt: NOW }];
      return json({ import: running }, 202);
    }
    if (path.endsWith("/chats")) return json({ chats: [{ id: ID(50), title: "Fix the export" }] });
    if (path.endsWith("/remove")) {
      world.imports = world.imports.filter((v) => !path.includes((v as { id: string }).id));
      return json({ undoUntil: NOW });
    }
    if (path === "/this-computer/past-work/retry" || path.endsWith("/stop")) return r.fulfill({ status: 204 });
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto("/settings/past-work");
  await expect(page.getByRole("heading", { name: "Past work", exact: true })).toBeAttached();
  return world;
}

const row = (page: Page, app: string) => page.locator(`[data-app="${app}"]`);
const IMPORTED: Partial<World> = {
  past: found({ apps: [{ app: "claude-code", chats: 86, projects: 9, fresh: 0 }, { app: "codex", chats: 14, projects: 3, fresh: 0 }], export: null }),
  imports: [run(3, "claude-code"), run(2, "claude-code", { counts: { projects: 4, chats: 71, artifacts: 0, files: 0, failed: 0 }, into: ["Warpcore", "Unicron", "Synapse", "Home server"] }), run(4, "codex", { failures: MISSED })],
  sources: [
    { source: "claude-code", chats: 74, projects: 4, failed: 0, lastAt: NOW },
    { source: "codex", chats: 12, projects: 3, failed: 1, lastAt: NOW },
  ],
};

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("what's here has one button each; picking starts with the person's own repos, and the row then says how far it is", async ({ page }) => {
    const world = await open(page);
    await expect(row(page, "claude-code")).toContainText("86 chats in 9 projects");
    await expect(row(page, "codex")).toContainText("14 chats in 3 projects");
    await expect(row(page, "claude")).toContainText("in Downloads · 142 chats in 6 projects");
    await clean(page);

    await page.getByRole("button", { name: "Import from Claude Code" }).click();
    const dialog = page.getByRole("dialog", { name: "Import from Claude Code" });
    await expect(dialog.getByRole("checkbox", { name: "warpcore" })).toBeChecked();
    await expect(dialog.getByRole("checkbox", { name: "unicron" })).toBeChecked();
    // Work goes to its own side, and what isn't plainly the person's waits for them.
    await expect(dialog.locator('[data-project="billing"]')).toContainText("Work space");
    await expect(dialog.getByRole("checkbox", { name: "portal" })).not.toBeChecked();
    await expect(dialog.locator('[data-project="portal"]')).toContainText("acme isn't one of your accounts.");
    await expect(dialog.getByRole("checkbox", { name: "scratch" })).not.toBeChecked();
    await clean(page);
    await dialog.getByRole("checkbox", { name: "Select all" }).click();
    await expect(dialog.getByText("5 of 5 projects")).toBeVisible();
    await dialog.getByRole("checkbox", { name: "Select all" }).click();
    await expect(dialog.getByRole("button", { name: "Import", exact: true })).toBeDisabled();
    await dialog.getByRole("checkbox", { name: "warpcore" }).click();
    await dialog.getByRole("checkbox", { name: "unicron" }).click();
    await dialog.getByRole("button", { name: "Import 45 chats" }).click();
    await expect(dialog).toHaveCount(0);
    expect((world.asked.find((a) => a.path.endsWith("/run"))!.body as { projects: object[] }).projects.slice(0, 3)).toEqual([
      { sourceId: "repo:warpcore", to: { projectId: ID(9) }, partition: "personal" },
      { sourceId: "repo:unicron", to: "new", partition: "personal" },
      { sourceId: "repo:portal", to: "skip", partition: "personal" },
    ]);
    await expect(row(page, "claude-code")).toContainText("Importing 20 of 45 chats");
    await page.getByRole("button", { name: "Stop importing from Claude Code" }).click();
    await expect.poll(() => world.asked.some((a) => a.path.endsWith("/stop"))).toBe(true);
  });

  test("once imported, the row says how it went; History shows each import, its chats, and what was missed", async ({ page }) => {
    const world = await open(page, IMPORTED);
    await expect(row(page, "claude-code")).toContainText("Up to date · 74 chats in 4 projects");
    await expect(row(page, "codex")).toContainText("1 chat didn't come in · 12 did");
    await clean(page);

    await page.getByRole("button", { name: "Claude Code history" }).click();
    const dialog = page.getByRole("dialog", { name: "Claude Code" });
    await expect(dialog.getByText("3 new chats")).toBeVisible();
    await expect(dialog.getByText("71 chats in 4 projects")).toBeVisible();
    await dialog.getByRole("button", { name: "3 new chats", exact: true }).click();
    await expect(dialog.getByRole("link", { name: "Fix the export" })).toHaveAttribute("href", `/c/${ID(50)}`);
    await clean(page);
    await dialog.locator(`[data-import="${ID(3)}"]`).getByRole("button", { name: /More/ }).click();
    await page.getByRole("menuitem", { name: "Remove this import" }).click();
    await expect(dialog.getByText("3 new chats")).toHaveCount(0);
    await expect(page.getByText("Import removed")).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();

    await page.getByRole("button", { name: "Codex history" }).click();
    const codex = page.getByRole("dialog", { name: "Codex" });
    await expect(codex.getByText("Fix the login redirect · the file is damaged")).toBeVisible();
    await codex.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => world.asked.at(-1)).toEqual({ path: "/this-computer/past-work/retry", body: { app: "codex" } });

    await page.getByRole("switch", { name: "Import new chats on their own" }).click();
    await expect.poll(() => world.asked.at(-1)).toEqual({ path: "/this-computer/past-work", body: { auto: false } });
  });

  test("with nothing here it says where it looked, and how to get a Claude export", async ({ page }) => {
    await open(page, { past: found({ apps: [], export: null }) });
    await expect(page.getByText("No past work on this computer")).toBeVisible();
    await page.getByRole("button", { name: "How to get it" }).click();
    await expect(page.getByRole("dialog", { name: "Get your Claude export" }).getByRole("button", { name: "Open Claude" })).toHaveAttribute("href", /^https:\/\/claude\.ai\/settings/);
    await clean(page);
  });

  test("on a server, the Mac's apps are read through Synapse, or not offered", async ({ page }) => {
    const world = await open(page, { here: false, synapse: true });
    await expect(row(page, "codex")).toContainText("Read through Synapse");
    await page.getByRole("button", { name: "Import from Codex" }).click();
    await expect(page.getByRole("dialog", { name: "Import from Codex" }).getByRole("checkbox", { name: "warpcore" })).toBeVisible();
    expect(world.asked.at(-1)).toEqual({ path: "/imports/agents", body: { app: "codex" } });
  });

  test("the old address still opens it", async ({ page }) => {
    await open(page);
    await page.goto("/settings/imports");
    await expect(page).toHaveURL("/settings/past-work");
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a row opens its history as a sheet, and carries no buttons", async ({ page }) => {
    await open(page, IMPORTED);
    await expect(row(page, "claude-code").getByRole("button")).toHaveCount(1);
    await clean(page);
    await row(page, "codex").getByRole("button", { name: "Codex" }).click();
    await expect(page.getByRole("dialog", { name: "Codex" }).getByText("Fix the login redirect · the file is damaged")).toBeVisible();
    await clean(page);
  });
});
