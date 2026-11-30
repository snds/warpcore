import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";

/** The Models section of Settings (Warpcore U-22), against a fake API. apps/provider-admin has its own tests. */
const KEY = "sk-or-a-long-enough-test-key";

type Provider = { id: string; label: string; keysUrl: string; connected: boolean; aliases: { alias: string; model: string }[]; plan?: "free" | "paid"; plans?: ("free" | "paid")[]; trains?: boolean; signIn?: "openrouter" | null };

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

async function open(page: Page, providers = start(), options: { canEdit?: boolean; path?: string } = {}) {
  const hidden: { id: string; label: string }[] = [];
  const answer = () => ({ providers, hidden, canEdit: options.canEdit ?? true });
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route("**/api/sessions", (r) => r.fulfill({ json: { sessions: [] } }));
  await page.route("**/api/aliases", (r) => {
    const hosted = providers.filter((p) => p.connected).flatMap((p) => p.aliases.filter((a) => a.alias === "draft").map((a) => a.model));
    return r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday questions", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5", hosted }] } });
  });
  await page.route("**/api/providers", (r) => r.fulfill({ json: answer() }));
  // Settings also lists download sources, which have their own test.
  await page.route("**/api/sources", (r) => r.fulfill({ json: { sources: [], keysAllowed: true } }));
  await page.route("**/api/providers/restore", (r) => {
    const { id } = r.request().postDataJSON() as { id?: string };
    for (const h of [...hidden])
      if (!id || h.id === id) {
        hidden.splice(hidden.indexOf(h), 1);
        providers.push({ ...start().find((p) => p.id === h.id)! });
      }
    return r.fulfill({ json: answer() });
  });
  // Back from OpenRouter, as its callback would send the browser.
  await page.route("**/api/providers/openrouter/sign-in", (r) => {
    providers.find((p) => p.id === "openrouter")!.connected = true;
    return r.fulfill({ json: { url: `${new URL(r.request().url()).origin}/new?settings=providers&signin=connected` } });
  });
  await page.route(/\/api\/providers\/(openrouter|deepinfra)(\/key)?$/, async (r) => {
    const [, id, key] = /\/providers\/([a-z]+)(\/key)?$/.exec(r.request().url())!;
    const index = providers.findIndex((p) => p.id === id);
    const provider = providers[index]!;
    const method = r.request().method();
    if (method === "PUT") {
      const { apiKey } = r.request().postDataJSON() as { apiKey: string };
      if (apiKey === "refused-key") return r.fulfill({ status: 422, json: { error: { code: "key_rejected", message: "The provider refused that key. Check it and try again." } } });
      provider.connected = true;
    } else if (method === "PATCH") {
      const change = r.request().postDataJSON() as { label?: string; plan?: "free" | "paid" };
      Object.assign(provider, change.label ? { label: change.label } : {}, change.plan ? { plan: change.plan } : {});
    } else if (key) {
      provider.connected = false;
    } else {
      providers.splice(index, 1);
      hidden.push({ id: provider.id, label: provider.label });
    }
    return r.fulfill({ json: answer() });
  });
  await page.goto(options.path ?? "/new");
  if (!options.path) await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return providers;
}

const settings = async (page: Page) => {
  // A phone's new chat is a pushed screen with no Settings button: Settings opens from Home there.
  if ((await page.getByRole("button", { name: /^Settings/ }).count()) === 0) await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  // Models is a section of Settings (Warpcore U-21): beside the list on a desktop, pushed from it on a phone.
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: /^Providers/ }).click();
  await expect(page.locator('[data-slot="settings-frame-head"]').getByRole("heading", { name: "Providers", exact: true })).toBeVisible();
};
const row = (page: Page, id: string) => page.locator(`[data-provider="${id}"]`);
/** A provider's detail: a dialog on a desktop. */
const detail = (page: Page, name: string) => page.getByRole("dialog", { name });
const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("says what connecting means, and lists each provider with the aliases it would back", async ({ page }) => {
  await open(page);
  await settings(page);
  await expect(page.getByText("Your messages go to the provider that answers.")).toBeVisible();
  const openrouter = row(page, "openrouter");
  await expect(openrouter.getByText("Not connected")).toBeVisible();
  await expect(openrouter.getByText("Paid · draft, reason · qwen/qwen3.6-35b-a3b · code-fast · qwen/qwen3-coder-30b-a3b-instruct")).toBeAttached();
  await expect(page.getByRole("button", { name: "Connect OpenRouter" })).toBeVisible();
});

test("connects with a key that's masked, and never shows it again", async ({ page }) => {
  const providers = await open(page);
  await settings(page);
  await page.getByRole("button", { name: "Connect OpenRouter" }).click();
  await expect(page).toHaveURL("/settings/models/openrouter");
  const layer = detail(page, "OpenRouter");
  await expect(layer.getByText("Providers · Paid")).toBeVisible();
  await expect(layer.getByRole("link", { name: "Get a key from OpenRouter" })).toHaveAttribute("rel", /noopener/);
  const field = layer.getByLabel("OpenRouter API key", { exact: true });
  await expect(field).toHaveAttribute("type", "password");
  await field.fill(KEY);
  await layer.getByRole("button", { name: "Connect", exact: true }).click();

  await expect(layer).toHaveCount(0);
  await expect(page).toHaveURL("/settings/models");
  await expect(row(page, "openrouter").getByText("Connected", { exact: true })).toBeVisible();
  expect(providers[0]!.connected).toBe(true);
  // Focus is back on the row it was opened from, now named for what it does next.
  await expect(page.getByRole("button", { name: "Manage OpenRouter" })).toBeFocused();
  await page.getByRole("button", { name: "Manage OpenRouter" }).click();
  await expect(detail(page, "OpenRouter").getByText("Saved. Never shown again.")).toBeVisible();
  await expect(detail(page, "OpenRouter").getByRole("button", { name: "Replace key" })).toBeVisible();
  expect(await page.content()).not.toContain(KEY);
});

test("the key is never kept on the device, and closing with one typed asks first", async ({ page }) => {
  await open(page);
  await settings(page);
  await page.getByRole("button", { name: "Connect DeepInfra" }).click();
  const layer = detail(page, "DeepInfra");
  await layer.getByLabel("DeepInfra API key", { exact: true }).fill(KEY);
  await page.keyboard.press("Escape");
  const discard = page.getByRole("alertdialog", { name: "Discard changes?" }).or(page.getByRole("dialog", { name: "Discard changes?" }));
  await expect(discard).toBeVisible();
  await expect(discard.getByRole("button", { name: "Keep editing" })).toBeFocused();
  await discard.getByRole("button", { name: "Keep editing" }).click();
  await expect(layer.getByLabel("DeepInfra API key", { exact: true })).toHaveValue(KEY);
  await layer.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(row(page, "deepinfra").getByText("Connected", { exact: true })).toBeVisible();
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + window.location.href);
  expect(stored).not.toContain(KEY);
  expect(await page.content()).not.toContain(KEY);
});

test("a refused key says so, and stays in the box to fix", async ({ page }) => {
  await open(page);
  await settings(page);
  await page.getByRole("button", { name: "Connect OpenRouter" }).click();
  const layer = detail(page, "OpenRouter");
  await layer.getByLabel("OpenRouter API key", { exact: true }).fill("refused-key");
  await layer.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(layer.getByText("The provider refused that key.")).toBeVisible();
  await expect(layer.getByLabel("OpenRouter API key", { exact: true })).toHaveValue("refused-key");
  // The working button kept its word throughout.
  await expect(layer.getByRole("button", { name: "Connect", exact: true })).toBeVisible();
});

test("Remove asks first, with focus on Cancel, and the provider can be added back", async ({ page }) => {
  const providers = start();
  providers[0]!.connected = true;
  await open(page, providers);
  await settings(page);
  await page.getByRole("button", { name: "Manage OpenRouter" }).click();
  await detail(page, "OpenRouter").getByRole("button", { name: "Remove", exact: true }).click();
  const ask = page.getByRole("alertdialog", { name: "Remove OpenRouter?" }).or(page.getByRole("dialog", { name: "Remove OpenRouter?" }));
  await expect(ask).toBeVisible();
  await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toHaveCount(0);
  expect(providers.some((p) => p.id === "openrouter")).toBe(true);

  await detail(page, "OpenRouter").getByRole("button", { name: "Remove", exact: true }).click();
  await page.locator('[data-slot="confirm-dialog-confirm"]').click();
  await expect(row(page, "openrouter")).toHaveCount(0);
  await expect(page).toHaveURL("/settings/models");
  await page.getByRole("button", { name: "Add back OpenRouter" }).click();
  await expect(row(page, "openrouter")).toBeVisible();
});

test("Disconnect asks first; after it the row says Not connected, with no toast", async ({ page }) => {
  const providers = start();
  providers[0]!.connected = true;
  await open(page, providers);
  await settings(page);
  await page.getByRole("button", { name: "Manage OpenRouter" }).click();
  await detail(page, "OpenRouter").getByRole("button", { name: "Disconnect" }).click();
  const ask = page.getByRole("alertdialog", { name: "Disconnect OpenRouter?" }).or(page.getByRole("dialog", { name: "Disconnect OpenRouter?" }));
  await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
  expect(providers[0]!.connected).toBe(true);
  await ask.getByRole("button", { name: "Disconnect" }).click();
  await expect(row(page, "openrouter").getByText("Not connected")).toBeVisible();
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
});

test("Save with nothing changed just closes, and a change is saved", async ({ page }) => {
  const providers = start();
  providers[1]!.connected = true;
  await open(page, providers);
  await settings(page);
  await page.getByRole("button", { name: "Manage DeepInfra" }).click();
  await detail(page, "DeepInfra").getByRole("button", { name: "Save" }).click();
  await expect(detail(page, "DeepInfra")).toHaveCount(0);
  await page.getByRole("button", { name: "Manage DeepInfra" }).click();
  await detail(page, "DeepInfra").getByLabel("Name").fill("DeepInfra (work)");
  await detail(page, "DeepInfra").getByRole("button", { name: "Save" }).click();
  await expect(row(page, "deepinfra").getByText("DeepInfra (work)")).toBeVisible();
});

test("Sign in with OpenRouter comes back to /settings/models, connected, with a toast and nothing left in the address", async ({ page }) => {
  const providers = start();
  Object.assign(providers[0]!, { signIn: "openrouter", plan: "free", plans: ["free", "paid"], trains: true });
  await open(page, providers);
  await settings(page);
  await expect(row(page, "openrouter").getByText("May train on prompts. Tasks never use it.")).toBeVisible();
  await page.getByRole("button", { name: "Connect OpenRouter" }).click();
  const layer = detail(page, "OpenRouter");
  await expect(layer.getByText("You approve on OpenRouter's site and come straight back.")).toBeVisible();
  await expect(layer.getByLabel("OpenRouter API key", { exact: true })).toHaveCount(0);
  await layer.getByRole("button", { name: "Sign in with OpenRouter" }).click();
  await expect(toast(page, "Connected OpenRouter")).toBeVisible();
  await expect(row(page, "openrouter").getByText("Connected", { exact: true })).toBeVisible();
  // The server still sends the browser back to `?settings=providers&signin=…`, which opens the models section.
  expect(new URL(page.url()).pathname).toBe("/settings/models");
  expect(new URL(page.url()).search).toBe("");
});

test("Paste a key shows the field and makes Connect the primary", async ({ page }) => {
  const providers = start();
  Object.assign(providers[0]!, { signIn: "openrouter" });
  await open(page, providers);
  await settings(page);
  await page.getByRole("button", { name: "Connect OpenRouter" }).click();
  const layer = detail(page, "OpenRouter");
  await layer.getByRole("button", { name: "Paste a key" }).click();
  await expect(layer.getByLabel("OpenRouter API key", { exact: true })).toBeVisible();
  await expect(layer.getByRole("button", { name: "Connect", exact: true })).toBeVisible();
  await expect(layer.getByRole("button", { name: "Sign in with OpenRouter" })).toHaveCount(0);
});

test("a sign-in that didn't finish says so, with Try again", async ({ page }) => {
  const providers = start();
  Object.assign(providers[0]!, { signIn: "openrouter" });
  await open(page, providers, { path: "/settings/models?signin=failed" });
  await expect(page.getByText("OpenRouter sign-in didn't finish.")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "OpenRouter sign-in didn't finish." }).getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page).toHaveURL("/settings/models");
});

test("someone who isn't an owner opens each provider read only, and has nothing to change", async ({ page }) => {
  await open(page, start(), { canEdit: false });
  await settings(page);
  await expect(page.getByText("Only owners can change providers.")).toBeVisible();
  await expect(row(page, "openrouter").getByText("Not connected")).toBeVisible();
  await expect(page.getByRole("button", { name: /\b(Connect(?!ors)|Remove|Restore defaults|Add provider)/ })).toHaveCount(0);
  await page.getByRole("button", { name: "OpenRouter", exact: true }).click();
  const layer = detail(page, "OpenRouter");
  await expect(layer.getByText("Only owners can change providers.")).toBeVisible();
  await expect(layer.getByRole("button", { name: /^(Connect|Remove|Save|Disconnect|Sign in with OpenRouter|Paste a key)$/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(layer).toHaveCount(0);
});

test("when the list can't load, it says so in the server's words and offers another go", async ({ page }) => {
  await open(page);
  await page.route("**/api/providers", (r) => r.fulfill({ status: 503, json: { error: { code: "gateway_unavailable", message: "Providers can't be changed right now. Try again in a moment." } } }));
  await settings(page);
  await expect(page.getByText("Couldn't load the providers")).toBeVisible();
  await expect(page.getByText("Providers can't be changed right now. Try again in a moment.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("a provider's address opens its detail, and closing it goes back to the list", async ({ page }) => {
  await open(page, start(), { path: "/settings/models/deepinfra" });
  const layer = detail(page, "DeepInfra");
  await expect(layer).toBeVisible();
  await expect(layer.getByLabel("DeepInfra API key", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(layer).toHaveCount(0);
  await expect(page).toHaveURL("/settings/models");
  await expect(page.getByRole("button", { name: "Connect DeepInfra" })).toBeFocused();
});

/** Add provider, then the picker's "Any OpenAI-compatible address". */
async function addEndpoint(page: Page) {
  await page.getByRole("button", { name: "Add provider" }).click();
  await page.getByRole("dialog", { name: "Add a provider" }).getByRole("button", { name: /^Any OpenAI-compatible address/ }).click();
}

test("Add endpoint says what it needs, and starts as may-train and public-only", async ({ page }) => {
  await open(page);
  await settings(page);
  await addEndpoint(page);
  const layer = page.getByRole("dialog", { name: "Add endpoint" });
  await expect(layer.getByText("Needs a name, an http or https address, and one model.")).toBeVisible();
  await expect(layer.getByRole("switch", { name: "May train on prompts" })).toBeChecked();
  await expect(layer.getByRole("switch", { name: "Allow local network" })).not.toBeChecked();
  await expect(layer.getByLabel("Base URL")).toHaveValue("https://");
  await layer.getByLabel("API key (optional)", { exact: true }).fill(KEY);
  await layer.getByRole("button", { name: "Close" }).click();
  await page.getByRole("alertdialog", { name: "Discard changes?" }).or(page.getByRole("dialog", { name: "Discard changes?" })).getByRole("button", { name: "Discard" }).click();
  await expect(layer).toHaveCount(0);
  await addEndpoint(page);
  await expect(layer.getByLabel("API key (optional)", { exact: true })).toHaveValue("");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a provider's detail is a pushed screen: Connect in the body, Save at the top right, and Back to the list", async ({ page }) => {
    const providers = start();
    providers[1]!.connected = true;
    await open(page, providers);
    await settings(page);
    await page.getByRole("button", { name: "Connect OpenRouter" }).click();
    await expect(page).toHaveURL("/settings/models/openrouter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "OpenRouter", exact: true })).toBeVisible();
    const connect = page.getByRole("button", { name: "Connect", exact: true });
    await expect(connect).toBeVisible();
    expect((await connect.boundingBox())!.width).toBeGreaterThan(300);
    await expectNoBlockingViolations(page);
    await page.getByRole("button", { name: "Back to Providers" }).click();
    await expect(page).toHaveURL("/settings/models");
    await page.getByRole("button", { name: "Manage DeepInfra" }).click();
    await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL("/settings/models");
  });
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
      const last = page.getByRole("button", { name: "Restore defaults" });
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      await expectNoBlockingViolations(page);
    });
  });
}
