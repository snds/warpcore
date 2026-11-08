import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The model providers setting, against a fake API. apps/provider-admin has its own tests. */
const KEY = "sk-or-a-long-enough-test-key";

type Provider = { id: string; label: string; keysUrl: string; connected: boolean; aliases: { alias: string; model: string }[] };

const start = (): Provider[] => [
  {
    id: "openrouter",
    label: "OpenRouter",
    keysUrl: "https://openrouter.ai/keys",
    connected: false,
    aliases: [
      { alias: "draft", model: "openrouter/qwen/qwen3.6-35b-a3b" },
      { alias: "reason", model: "openrouter/qwen/qwen3.6-35b-a3b" },
      { alias: "code-fast", model: "openrouter/qwen/qwen3-coder-30b-a3b-instruct" },
    ],
  },
  { id: "deepinfra", label: "DeepInfra", keysUrl: "https://deepinfra.com/dash/api_keys", connected: false, aliases: [{ alias: "draft", model: "deepinfra/Qwen/Qwen3.6-35B-A3B" }] },
];

async function open(page: Page, providers = start()) {
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
  await page.route("**/api/aliases", (r) => {
    const hosted = providers.filter((p) => p.connected).flatMap((p) => p.aliases.filter((a) => a.alias === "draft").map((a) => a.model));
    return r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday questions", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5", hosted }] } });
  });
  await page.route("**/api/providers", (r) => r.fulfill({ json: { providers } }));
  // Settings also lists download sources, which have their own test.
  await page.route("**/api/sources", (r) => r.fulfill({ json: { sources: [], keysAllowed: true } }));
  await page.route("**/api/providers/*", async (r) => {
    const id = r.request().url().split("/").pop();
    const provider = providers.find((p) => p.id === id)!;
    if (r.request().method() === "PUT") {
      const { apiKey } = r.request().postDataJSON() as { apiKey: string };
      if (apiKey === "refused-key") return r.fulfill({ status: 422, json: { error: { code: "key_rejected", message: "The provider refused that key. Check it and try again." } } });
      provider.connected = true;
    } else {
      provider.connected = false;
    }
    return r.fulfill({ json: { providers } });
  });
  await page.goto("/new");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return providers;
}

const settings = async (page: Page) => {
  await page.getByRole("button", { name: "Settings" }).first().click();
  await expect(page.getByRole("heading", { name: "Model providers" })).toBeVisible();
};
const row = (page: Page, id: string) => page.locator(`[data-provider="${id}"]`);

test("says what connecting means, and which aliases each provider would back", async ({ page }) => {
  await open(page);
  await settings(page);
  await expect(page.getByText("Your messages go to that company")).toBeVisible();
  const openrouter = row(page, "openrouter");
  await expect(openrouter.getByText("Not connected")).toBeVisible();
  await expect(openrouter.getByText("draft, reason")).toBeVisible();
  await expect(openrouter.getByText("qwen/qwen3-coder-30b-a3b-instruct")).toBeVisible();
  await expect(openrouter.getByRole("link", { name: "Get a key from OpenRouter" })).toHaveCount(0);
});

test("connects with a key that's masked, and never shows it again", async ({ page }) => {
  const providers = await open(page);
  await settings(page);
  const openrouter = row(page, "openrouter");
  await openrouter.getByRole("button", { name: "Connect OpenRouter" }).click();
  await expect(openrouter.getByRole("link", { name: "Get a key from OpenRouter" })).toHaveAttribute("rel", /noopener/);
  const field = openrouter.getByLabel("OpenRouter API key", { exact: true });
  await expect(field).toHaveAttribute("type", "password");
  await field.fill(KEY);
  await openrouter.getByRole("button", { name: "Connect", exact: true }).click();

  await expect(openrouter.getByText("Connected", { exact: true })).toBeVisible();
  expect(providers[0]!.connected).toBe(true);
  await expect(openrouter.getByRole("button", { name: "Replace OpenRouter key" })).toBeVisible();
  expect(await page.content()).not.toContain(KEY);
});

test("the key is never kept on the device", async ({ page }) => {
  await open(page);
  await settings(page);
  const openrouter = row(page, "openrouter");
  await openrouter.getByRole("button", { name: "Connect OpenRouter" }).click();
  await openrouter.getByLabel("OpenRouter API key", { exact: true }).fill(KEY);
  await openrouter.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(openrouter.getByText("Connected", { exact: true })).toBeVisible();
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + window.location.href);
  expect(stored).not.toContain(KEY);
});

test("a refused key says so, and stays in the box to fix", async ({ page }) => {
  await open(page);
  await settings(page);
  const openrouter = row(page, "openrouter");
  await openrouter.getByRole("button", { name: "Connect OpenRouter" }).click();
  await openrouter.getByLabel("OpenRouter API key", { exact: true }).fill("refused-key");
  await openrouter.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(openrouter.getByText("The provider refused that key.")).toBeVisible();
  await expect(openrouter.getByText("Not connected")).toBeVisible();
  await expect(openrouter.getByLabel("OpenRouter API key", { exact: true })).toHaveValue("refused-key");
});

test("removing asks first, and says what happens", async ({ page }) => {
  const providers = start();
  providers[0]!.connected = true;
  await open(page, providers);
  await settings(page);
  const openrouter = row(page, "openrouter");
  await openrouter.getByRole("button", { name: "Remove" }).click();
  await expect(openrouter.getByText("these aliases go straight to Claude")).toBeVisible();
  expect(providers[0]!.connected).toBe(true);

  await openrouter.getByRole("button", { name: "Keep it" }).click();
  expect(providers[0]!.connected).toBe(true);

  await openrouter.getByRole("button", { name: "Remove" }).click();
  await openrouter.getByRole("button", { name: "Remove" }).click();
  await expect(openrouter.getByText("Not connected")).toBeVisible();
  expect(providers[0]!.connected).toBe(false);
});

test("the alias picker tells the truth about where a fallback goes", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /^Alias:/ }).click();
  await expect(page.getByText("Fallback: claude-haiku-5-5")).toBeVisible();
  await page.keyboard.press("Escape");

  await settings(page);
  const openrouter = row(page, "openrouter");
  await openrouter.getByRole("button", { name: "Connect OpenRouter" }).click();
  await openrouter.getByLabel("OpenRouter API key", { exact: true }).fill(KEY);
  await openrouter.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(openrouter.getByText("Connected", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^Alias:/ }).click();
  await expect(page.getByText("Fallback: qwen/qwen3.6-35b-a3b, then claude-haiku-5-5")).toBeVisible();
});

test("when the setting can't load, it says so and offers another go", async ({ page }) => {
  await open(page);
  await page.route("**/api/providers", (r) => r.fulfill({ status: 503, json: { error: { code: "gateway_unavailable", message: "Providers can't be changed right now. Try again in a moment." } } }));
  await settings(page);
  await expect(page.getByRole("alert")).toHaveText("Providers can't be changed right now. Try again in a moment.");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

for (const [name, width, height] of [
  ["iPhone", 390, 844],
  ["iPhone sideways", 844, 390],
  ["folded Duo sideways", 594, 368],
  ["laptop", 1440, 900],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("it can be reached, and read to the end", async ({ page }) => {
      await open(page);
      await settings(page);
      const last = row(page, "deepinfra").getByRole("button", { name: "Connect DeepInfra" });
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));
      expect(blocking).toEqual([]);
    });
  });
}

test("with no models, the composer's note opens Settings at Model providers", async ({ page }) => {
  await open(page);
  // Registered after `open`, so it wins over its aliases.
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.reload();
  await expect(page.getByText("No models are connected yet.")).toBeVisible();
  await page.getByRole("button", { name: "Connect one" }).click();
  const heading = page.getByRole("heading", { name: "Model providers" });
  await expect(heading).toBeInViewport();
  await expect(heading).toBeFocused();
});
