import { expect } from "@playwright/test";
import type { Scene } from "../support/scene";

/**
 * The places the coverage canvas added (2026-11-26): Home, the Projects tab, a project's page and its Settings,
 * Automations and the Chats screen. Their phone forms are what the QA pass of 2026-11-27 checks against the canvas.
 */
const WARPCORE = "66666666-6666-4666-8666-000000000001";

/** `ready` is a heading the screen shows once its data is in; `button` waits for a control too, where the heading is there before the data. */
const place = (name: string, path: string, ready: string, button?: RegExp): Scene => ({
  name,
  area: "projects",
  screen: name,
  kind: "drawn",
  frames: [],
  sizes: ["phone", "desktop"],
  draw: async (page) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: ready }).first()).toBeAttached();
    if (button) await expect(page.getByRole("button", { name: button }).first()).toBeVisible();
  },
});

export const scenes: Scene[] = [
  place("home", "/", "Good afternoon, Viewer"),
  place("projects", "/projects", "Projects"),
  place("project-page", `/projects/${WARPCORE}`, "warpcore"),
  place("project-context", `/projects/${WARPCORE}?view=context`, "warpcore"),
  place("project-settings", `/projects/${WARPCORE}/settings`, "warpcore", /^General/),
  place("project-settings-general", `/projects/${WARPCORE}/settings/general`, "General"),
  place("automations", "/automations", "Automations"),
  place("chats", "/chats", "Chats"),
];
