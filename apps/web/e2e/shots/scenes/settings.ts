import { expect, type Page } from "@playwright/test";
import { conversation, type Scene } from "../support/scene";
import { SESSION } from "../world";
import { PROVIDERS_READ_ONLY, PROVIDERS_SIGN_IN, UPDATE_BLOCKED, UPDATE_READY } from "../world/settings";

/**
 * Settings (Warpcore U-21 to U-25): one SettingsFrame. On a desktop the section list stands beside the open
 * section; on a phone the drawn rows come first (Mobile 15), then every section, each pushed.
 */

/** Through the Settings button, as a person gets there, then on to a section's own address. */
export async function openSettings(page: Page, address = "/settings") {
  await conversation(page, SESSION.opaque);
  await page.getByRole("button", { name: /^Settings(, update ready)?$/ }).first().click();
  await expect(page).toHaveURL("/settings");
  if (address !== "/settings") await page.goto(address);
}

/** A section is in once its head is: the frame draws the title and its one line. */
const sectionHead = (page: Page, title: string) => page.locator('[data-slot="settings-frame-head"]').getByRole("heading", { name: title, exact: true });

async function openSection(page: Page, section: "models" | "tasks" | "appearance" | "about", title: string) {
  await openSettings(page, `/settings/${section}`);
  await expect(sectionHead(page, title)).toBeVisible();
}

const providerRow = (page: Page, id: string) => page.locator(`[data-provider="${id}"]`);

/** A provider's detail, at its own address: a dialog, or on a phone a pushed screen. */
async function openProvider(page: Page, id: string, name: string) {
  await openSettings(page, `/settings/models/${id}`);
  await expect(page.locator(`[data-provider-detail="${id}"]`)).toBeVisible();
  await expect(page.getByRole("heading", { name, exact: true }).last()).toBeVisible();
}

/** No task waits on the person here, so no needs-you strip lies over the page: the strip is the shell's, pictured with it. */
const CALM = { tasks: [] };

export const scenes: Scene[] = [
  {
    name: "settings",
    area: "settings",
    screen: "page",
    kind: "drawn",
    world: CALM,
    frames: ["37:2154", "38:4041"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page, at) => {
      await openSettings(page);
      if (at.size.name === "desktop") {
        // Models opens beside the section list (D12's Agents group, U-22).
        await expect(sectionHead(page, "Models")).toBeVisible();
        await expect(providerRow(page, "openrouter")).toBeVisible();
      } else {
        if (at.size.name === "phone") await expect(page.getByRole("button", { name: "Spend", exact: true })).toBeVisible();
        await expect(page.getByText("$10.00", { exact: true })).toBeVisible();
        await expect(page.getByRole("region", { name: "Models" }).getByRole("listitem").first()).toContainText("Connected");
      }
    },
  },
  {
    // The phone's Settings, scrolled to its full section list: every section with its mark, and who is signed in.
    name: "settings-phone-section",
    area: "settings",
    screen: "phone-section",
    kind: "undrawn",
    world: CALM,
    brief: "U-21",
    frames: ["37:2154"],
    sizes: ["phone"],
    draw: async (page) => {
      await openSettings(page);
      const list = page.getByRole("navigation", { name: "Settings sections" });
      await expect(list.getByRole("button", { name: /^About/ })).toBeVisible();
      await expect(page.getByText(/^Signed in \/\/ /)).toBeVisible();
      await list.evaluate((element) => element.scrollIntoView({ block: "end" }));
    },
  },
  {
    name: "settings-providers",
    area: "settings",
    screen: "models",
    kind: "undrawn",
    world: CALM,
    brief: "U-22",
    // Nearest: the Agents rows of Settings (M15, D12).
    frames: ["37:2154", "38:4041"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openSection(page, "models", "Models");
      await expect(providerRow(page, "openrouter")).toBeVisible();
      await expect(page.getByRole("button", { name: "Add back Mistral" })).toBeVisible();
    },
  },
  {
    name: "settings-models-read-only",
    area: "settings",
    screen: "models-read-only",
    kind: "undrawn",
    world: { ...CALM, providers: PROVIDERS_READ_ONLY },
    brief: "U-22",
    frames: [],
    draw: async (page) => {
      await openSection(page, "models", "Models");
      await expect(page.getByText("Only owners can change providers.")).toBeVisible();
      await expect(providerRow(page, "deepinfra")).toBeVisible();
    },
  },
  {
    // Back from OpenRouter's sign-in, which didn't finish.
    name: "settings-openrouter-failed",
    area: "settings",
    screen: "openrouter-failed",
    kind: "undrawn",
    world: { ...CALM, providers: PROVIDERS_SIGN_IN },
    brief: "U-22",
    frames: [],
    draw: async (page) => {
      await openSettings(page, "/settings/models?signin=failed");
      await expect(page.getByText("OpenRouter sign-in didn't finish.")).toBeVisible();
    },
  },
  {
    name: "settings-provider-connect",
    area: "settings",
    screen: "provider-connect",
    kind: "undrawn",
    world: CALM,
    brief: "U-22",
    frames: [],
    draw: async (page) => {
      await openProvider(page, "cloudflare", "Cloudflare Workers AI");
      await page.getByLabel("Account ID").fill("0123456789abcdef0123456789abcdef");
      await page.getByLabel("Cloudflare Workers AI API key", { exact: true }).fill("a-key-that-is-never-shown");
      await page.getByLabel("Account ID").focus();
    },
  },
  {
    name: "settings-provider-connected",
    area: "settings",
    screen: "provider-connected",
    kind: "undrawn",
    world: CALM,
    brief: "U-22",
    frames: [],
    draw: async (page) => {
      await openProvider(page, "openrouter", "OpenRouter");
      await expect(page.getByRole("radio", { name: "Free" })).toBeVisible();
      await expect(page.getByText("Saved. Never shown again.")).toBeVisible();
    },
  },
  {
    name: "settings-provider-openrouter",
    area: "settings",
    screen: "provider-openrouter",
    kind: "undrawn",
    world: { ...CALM, providers: PROVIDERS_SIGN_IN },
    brief: "U-22",
    frames: [],
    draw: async (page) => {
      await openProvider(page, "openrouter", "OpenRouter");
      await expect(page.getByRole("button", { name: "Sign in with OpenRouter" })).toBeVisible();
    },
  },
  {
    name: "settings-provider-disconnect",
    area: "settings",
    screen: "provider-disconnect",
    kind: "undrawn",
    world: CALM,
    brief: "U-22",
    frames: [],
    draw: async (page) => {
      await openProvider(page, "openrouter", "OpenRouter");
      await page.getByRole("button", { name: "Disconnect" }).click();
      await expect(page.getByText("Its key is dropped and can't be shown again.", { exact: false })).toBeVisible();
      await expect(page.getByRole("button", { name: "Cancel" }).last()).toBeFocused();
    },
  },
  {
    name: "settings-add-endpoint",
    area: "settings",
    screen: "add-endpoint",
    kind: "undrawn",
    world: CALM,
    brief: "U-22",
    frames: [],
    draw: async (page) => {
      await openSection(page, "models", "Models");
      await page.getByRole("button", { name: "Add endpoint" }).click();
      const form = page.getByRole("form", { name: "Add endpoint" });
      await form.getByLabel("Name").fill("LAN box");
      await form.getByLabel("Base URL").fill("http://192.168.1.20:8080/v1");
      await form.getByLabel("general").fill("llama-4-scout");
      await form.getByLabel("Name").focus();
    },
  },
  {
    name: "settings-sources",
    area: "settings",
    screen: "tasks",
    kind: "undrawn",
    world: CALM,
    brief: "U-23",
    // Nearest: the Review rows of Settings (M15, D12).
    frames: ["37:2154", "38:4041"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openSection(page, "tasks", "Tasks");
      await expect(page.getByText("Work GitLab")).toBeVisible();
    },
  },
  {
    name: "settings-add-source",
    area: "settings",
    screen: "add-source",
    kind: "undrawn",
    world: CALM,
    brief: "U-23",
    frames: [],
    draw: async (page) => {
      await openSection(page, "tasks", "Tasks");
      await page.getByRole("button", { name: "Add source" }).click();
      const form = page.getByRole("form", { name: "Add source" });
      await form.getByLabel("Name").fill("Company registry");
      await form.getByLabel("Address").fill("https://npm.example.com/");
      await form.getByLabel("Projects").fill("warpcore, unicron");
      await form.getByRole("button", { name: "Add a key" }).click();
      await form.getByLabel("Key", { exact: true }).fill("a-key-that-is-never-shown");
      await expect(form.getByText("Read only // Your key // Whole host // warpcore, unicron")).toBeVisible();
      await form.getByLabel("Name").focus();
    },
  },
  {
    name: "settings-appearance",
    area: "settings",
    screen: "appearance",
    kind: "undrawn",
    world: CALM,
    brief: "U-24",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openSection(page, "appearance", "Appearance");
      await expect(page.getByRole("radiogroup", { name: "Theme" })).toBeVisible();
    },
  },
  {
    name: "settings-about",
    area: "settings",
    screen: "about",
    kind: "undrawn",
    world: CALM,
    brief: "U-25",
    frames: [],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await openSection(page, "about", "About");
      await expect(page.getByText("Up to date")).toBeVisible();
    },
  },
  {
    name: "settings-about-update",
    area: "settings",
    screen: "about-update",
    kind: "undrawn",
    brief: "U-25",
    frames: [],
    world: { ...CALM, updates: UPDATE_READY },
    draw: async (page) => {
      await openSection(page, "about", "About");
      await expect(page.getByRole("button", { name: /^Update to / })).toBeVisible();
      await expect(page.getByRole("list", { name: "Recent updates" })).toBeVisible();
    },
  },
  {
    name: "settings-about-blocked",
    area: "settings",
    screen: "about-blocked",
    kind: "undrawn",
    brief: "U-25",
    frames: [],
    world: { ...CALM, updates: UPDATE_BLOCKED },
    draw: async (page) => {
      await openSection(page, "about", "About");
      await expect(page.getByText("Waits for Migrate vault login, Add drift check")).toBeVisible();
    },
  },
];
