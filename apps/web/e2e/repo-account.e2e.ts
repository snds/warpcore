import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Accounts canvas, "In a chat": whose GitHub account a chat's changes go in as, against a fake API. */
const ID = "11111111-1111-4111-8111-111111111111";
const GARDEN = "44444444-4444-4444-8444-444444444444";
const GITHUB = "https://github.com";
const NOW = "2026-12-23T10:00:00.000Z";
const account = (more: object) => ({ id: "55555555-5555-4555-8555-555555555555", name: "GitHub", url: GITHUB, account: "ana", usedBy: "you", kind: null, onlyProject: null, listed: true, enabled: true, state: "connected", rules: { read: "always", change: "ask", delete: "never" }, abilities: [], addedAt: NOW, changedAt: NOW, ...more });
const ana = account({});
const bots = account({ id: "66666666-6666-4666-8666-666666666666", account: "ana-bots", usedBy: "agents" });

async function open(page: Page, { apps = [ana, bots], can = { [ana.id]: true, [bots.id]: true } as Record<string, boolean>, by = bots.id, here = true, grant = null as string | null } = {}) {
  const session = { id: ID, title: "Shop menu", projectTag: null, projectId: GARDEN, partition: "personal", lastSeq: 1, createdAt: NOW, updatedAt: NOW, integrations: null, repo: { remote: "https://github.com/ana/site.git", baseRef: "main" } };
  const world = { chat: null as string | null, project: null as string | null, can, sent: [] as unknown[] };
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const method = r.request().method();
    const body = r.request().postDataJSON() as { place?: { in: "chat" | "project" }; account?: string } | null;
    const json = (it: unknown, code = 200) => r.fulfill({ status: code, json: it });
    if (path === "/me") return json({ identity: { email: here ? "you@this-computer.local" : "viewer@example.com", sub: "u1" } });
    if (path === "/aliases") return json({ aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/sessions") return json({ sessions: [session] });
    if (path === "/projects") return json({ projects: [{ id: GARDEN, name: "Garden", folder: "garden", partition: "personal", archived: false, unsorted: false, createdAt: NOW, updatedAt: NOW }] });
    if (path === `/sessions/${ID}`) return json({ session });
    if (path === `/sessions/${ID}/messages`) return json({ messages: [{ id: "33333333-3333-4333-8333-000000000001", sessionId: ID, seq: 1, role: "user", content: "Fix the menu.", status: "complete", toolCalls: null, toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW }] });
    if (path === `/sessions/${ID}/replies/active`) return json({ reply: null });
    if (path === "/connectors/apps/works-as") return json({ account: world.chat ?? world.project ?? by, picked: world.chat !== null, off: false, can: world.can, owner: here ? ana.id : null, grant });
    if (path === "/connectors/apps/choices" && method === "PUT") {
      world.sent.push(body);
      world[body!.place!.in] = body!.account ?? null;
      return json({ choices: [] });
    }
    if (path === "/connectors/apps/choices") return json({ choices: [] });
    if (path === `/connectors/apps/${bots.id}/share`) {
      world.sent.push(body);
      world.can = { ...world.can, [bots.id]: true };
      return json({ ok: true });
    }
    if (path === "/connectors/apps") return json({ available: true, apps });
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto(`/c/${ID}`);
  await expect(page.getByText("Fix the menu.")).toBeVisible();
  return world;
}
const chip = (page: Page) => page.locator("[data-repo-chip]");
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/repo-${name}.png` });
};

for (const [name, viewport, colorScheme] of [["desktop", { width: 1280, height: 800 }, "light"], ["phone", { width: 390, height: 844 }, "dark"]] as const)
  test.describe(name, () => {
    test.use({ viewport, colorScheme });

    test("the chip shows the account, and the chat can work as another", async ({ page }) => {
      const world = await open(page);
      await expect(chip(page)).toHaveAccessibleName("Repo: ana/site, main, works as ana-bots");
      await shot(page, `chip-${name}`);
      await chip(page).click();
      await page.getByRole("option", { name: "Works as ana-bots" }).click();
      await expect(page.getByRole("option", { name: "Agent picks" })).toHaveAttribute("aria-current", "true");
      await shot(page, `list-${name}`);
      await clean(page);
      await page.getByRole("option", { name: /^A?\s*ana\s*You/ }).click();
      await expect(page.getByText("This chat works as ana from here on")).toBeVisible();
      await expect(chip(page)).toHaveAccessibleName("Repo: ana/site, main, works as ana");
      await page.getByRole("button", { name: "Use in the whole project" }).click();
      await expect.poll(() => world.sent).toEqual([
        { app: GITHUB, place: { in: "chat", id: ID }, account: ana.id },
        { app: GITHUB, place: { in: "project", id: GARDEN }, account: ana.id },
      ]);
    });

    test("an account that can't change the repo: share it, on the person's press", async ({ page }) => {
      const world = await open(page, { can: { [ana.id]: true, [bots.id]: false } });
      await expect(page.getByText("ana-bots can't change ana/site")).toBeVisible();
      await expect(chip(page)).toHaveAccessibleName(/can't change it/);
      await shot(page, `ask-${name}`);
      await clean(page);
      expect(world.sent).toEqual([]);
      await page.getByRole("button", { name: "Share it with ana-bots" }).click();
      await expect(page.getByText("ana-bots can't change ana/site")).toHaveCount(0);
      expect(world.sent).toEqual([{ repo: "ana/site" }]);
    });
  });

test("or the chat works as the account that can", async ({ page }) => {
  const world = await open(page, { can: { [ana.id]: true, [bots.id]: false } });
  await page.getByRole("button", { name: "Work as ana in this chat" }).click();
  await expect(page.getByText("ana-bots can't change ana/site")).toHaveCount(0);
  expect(world.sent).toEqual([{ app: GITHUB, place: { in: "chat", id: ID }, account: ana.id }]);
});

test("not now puts the card away, and the chip still says so", async ({ page }) => {
  await open(page, { can: { [ana.id]: true, [bots.id]: false } });
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByText("ana-bots can't change ana/site")).toHaveCount(0);
  await expect(chip(page)).toHaveAccessibleName(/can't change it/);
});

test("with one account the chip says nothing about it", async ({ page }) => {
  await open(page, { apps: [ana] });
  await expect(chip(page)).toHaveAccessibleName("Repo: ana/site, main");
});

test("on a server, access is given on GitHub, and the card goes once it's there", async ({ page, context }) => {
  await context.route("https://github.com/**", (r) => r.fulfill({ contentType: "text/html", body: "GitHub" }));
  const at = "https://github.com/ana/site/settings/access";
  const world = await open(page, { can: { [ana.id]: true, [bots.id]: false }, here: false, grant: at });
  await shot(page, "ask-server");
  await expect(page.getByRole("button", { name: "Share it with ana-bots" })).toHaveCount(0);
  const [tab] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "Give it access on GitHub" }).click()]);
  expect(tab.url()).toBe(at);
  await tab.close();
  world.can = { [ana.id]: true, [bots.id]: true };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("ana-bots can't change ana/site")).toHaveCount(0);
  await chip(page).click();
  await expect(page.getByRole("option", { name: "Works as ana-bots" })).toBeVisible();
});
