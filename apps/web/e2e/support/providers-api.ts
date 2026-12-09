import { expect, type Page } from "@playwright/test";

/**
 * The fake API behind Settings › Providers (`open`). Shared by providers.e2e.ts and the walkthroughs
 * (walk-settings.e2e.ts).
 */

export const KEY = "sk-or-a-long-enough-test-key";

export type Provider = { id: string; label: string; keysUrl: string; connected: boolean; aliases: { alias: string; model: string }[]; plan?: "free" | "paid"; plans?: ("free" | "paid")[]; trains?: boolean; signIn?: "openrouter" | null };

export const start = (): Provider[] => [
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

export async function open(page: Page, providers = start(), options: { canEdit?: boolean; path?: string } = {}) {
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

export const settings = async (page: Page) => {
  // A phone's new chat is a pushed screen with no Settings button: Settings opens from Home there.
  if ((await page.getByRole("button", { name: /^Settings/ }).count()) === 0) await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  // Models is a section of Settings (Warpcore U-21): beside the list on a desktop, pushed from it on a phone.
  await page.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { name: /^Providers/ }).click();
  await expect(page.locator('[data-slot="settings-frame-head"]').getByRole("heading", { name: "Providers", exact: true })).toBeVisible();
};
export const row = (page: Page, id: string) => page.locator(`[data-provider="${id}"]`);
/** A provider's detail: a dialog on a desktop. */
export const detail = (page: Page, name: string) => page.getByRole("dialog", { name });
export const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
