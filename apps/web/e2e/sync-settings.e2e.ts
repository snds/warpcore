import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";

/** Settings › Sync: what follows the person to their other devices, and going back to how it was. */
const NOW = Date.now();
const at = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

async function open(page: Page, { here = false } = {}) {
  const world = {
    choices: { "app/theme": "light" } as Record<string, string>,
    sent: [] as { device: { id: string }; base: object; mine: Record<string, string> }[],
    back: [] as string[],
  };
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: here ? { email: "you@this-computer.local", sub: "local" } : { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
  await page.route("**/api/providers", (r) => r.fulfill({ json: { providers: [] } }));
  await page.route("**/api/sync/choices", (r) => {
    if (r.request().method() === "PUT") {
      const body = r.request().postDataJSON() as (typeof world.sent)[number];
      world.sent.push(body);
      world.choices = { ...world.choices, ...Object.fromEntries(Object.entries(body.mine).filter(([name, value]) => (body.base as Record<string, string>)[name] !== value)) };
      return r.fulfill({ json: { choices: world.choices } });
    }
    return r.fulfill({
      json: {
        devices: [
          { id: world.sent.at(-1)?.device.id ?? "this-device", name: "Mac", kind: "computer", at: at(0) },
          { id: "phone-0001", name: "iPhone", kind: "phone", at: at(60 * 26) },
        ],
        changes: [
          { id: "c2", at: at(5), device: "iPhone", changes: { "app/theme": ["dark", "light"] } },
          { id: "c1", at: at(60 * 26), device: "Mac", changes: { "app/theme": ["light", "dark"], "app/text-size": [null, "large"] } },
        ],
      },
    });
  });
  await page.route("**/api/sync/choices/back", (r) => {
    world.back.push((r.request().postDataJSON() as { to: string }).to);
    world.choices = { "app/theme": "dark", "app/text-size": "large" };
    return r.fulfill({ json: { choices: world.choices } });
  });
  return world;
}

for (const viewport of [{ name: "desktop", width: 1280, height: 800 }, { name: "phone", width: 390, height: 844 }]) {
  test(`shows what follows you and your devices, and goes back to an earlier setup, on a ${viewport.name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const world = await open(page);
    await page.goto("/settings/sync");
    const devices = page.getByRole("list", { name: "Devices" });
    await expect(devices.getByRole("listitem")).toHaveCount(2);
    await expect(devices.getByRole("listitem").first()).toContainText("This device");
    await expectNoBlockingViolations(page);
    await page.getByRole("button", { name: "View", exact: true }).click();
    const earlier = page.getByRole("dialog", { name: "Earlier setups" });
    await expect(earlier.getByRole("button", { name: /^Go back/ })).toHaveCount(1);
    await expect(earlier).toContainText("Theme, Dark to Light");
    await expectNoBlockingViolations(page);
    await earlier.getByRole("button", { name: /^Go back/ }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("html")).toHaveAttribute("data-text-size", "large");
    expect(world.back).toEqual(["c1"]);
  });
}

test("a choice made elsewhere shows here, and one made here is sent, unless it's turned off", async ({ page }) => {
  const world = await open(page);
  world.choices = { "app/theme": "dark" };
  await page.goto("/settings/general");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  await page.getByRole("radio", { name: "Light" }).click();
  await expect.poll(() => world.choices["app/theme"], { timeout: 10_000 }).toBe("light");

  await page.goto("/settings/sync");
  const follows = page.getByRole("switch", { name: "Warpcore" });
  await expect(follows).toBeChecked();
  await follows.click();
  await page.goto("/settings/general");
  const sent = world.sent.length;
  await page.getByRole("radio", { name: "Dark" }).click();
  await page.waitForTimeout(4_000);
  expect(world.sent).toHaveLength(sent);
});

test("on a computer, code mode's setup has a switch of its own", async ({ page }) => {
  await open(page, { here: true });
  const saved: unknown[] = [];
  await page.route("**/api/this-computer/server", (r) => r.fulfill({ json: { state: "on", url: "https://warpcore.example.com", email: "ana@example.com", code: null, signInUrl: null, reached: true, synced: true, failed: null } }));
  await page.route("**/api/this-computer/editor/follows", (r) => {
    if (r.request().method() === "PUT") saved.push(r.request().postDataJSON());
    return r.fulfill({ json: { on: r.request().method() !== "PUT" } });
  });
  await page.goto("/settings/sync");
  const code = page.getByRole("switch", { name: "Code mode" });
  await expect(code).toBeChecked();
  await code.click();
  await expect(code).not.toBeChecked();
  await expect.poll(() => saved).toEqual([{ on: false }]);
  await expectNoBlockingViolations(page);
});

test("with no server, it saves the setup to a file, opens one, and offers to connect one", async ({ page }) => {
  const world = await open(page, { here: true });
  await page.route("**/api/this-computer/server", (r) => r.fulfill({ json: { state: "off", url: null, email: null, code: null, signInUrl: null, reached: true, synced: true, failed: null } }));
  await page.goto("/settings/sync");
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save" }).click();
  const saved = await saving;
  expect(saved.suggestedFilename()).toBe("warpcore-setup.json");
  const text = await readFile((await saved.path())!, "utf8");
  expect(JSON.parse(text)).toMatchObject({ app: "warpcore", kind: "setup", choices: { "app/theme": "light" } });
  const pick = (body: string) => page.getByLabel("Setup file").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from(body) });
  await pick('{"some":"thing"}');
  await expect(page.getByText("That file isn't a Warpcore setup.")).toBeVisible();
  await pick(text.replace('"light"', '"dark"').replace('"choices": {', '"choices": { "code/extension/a.b": "yes",'));
  const offer = page.getByRole("dialog", { name: "Use this setup?" });
  await expect(offer.getByRole("listitem")).toHaveText(["Theme", "Added a.b"]);
  await expectNoBlockingViolations(page);
  await offer.getByRole("button", { name: "Use setup" }).click();
  await expect(offer).toHaveCount(0);
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(world.choices).toMatchObject({ "app/theme": "dark", "code/extension/a.b": "yes" });
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/profile/);
});
