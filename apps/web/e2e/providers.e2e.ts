import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { KEY, detail, open, row, settings, start, toast } from "./support/providers-api";

/** The Models section of Settings (Warpcore U-22), against a fake API. apps/provider-admin has its own tests. */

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
  await layer.getByRole("button", { name: "Add", exact: true }).click();
  for (const words of ["Enter a name.", "Enter an http or https address.", "Enter a model here or below."]) await expect(layer.getByText(words)).toBeVisible();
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
