import { expect } from "@playwright/test";
import { composer, type Scene } from "../support/scene";
import { EMPTY } from "../world";
import { UPDATE_OFFERED } from "../world/settings";
import { PAUSED } from "../world/spend";

/** The shell: what holds every place, and the whole-app states (first run, signed out, can't reach). */
export const scenes: Scene[] = [
  {
    name: "first-run",
    area: "shell",
    screen: "first-run",
    kind: "undrawn",
    brief: "U-26",
    // Nearest: Chat, new (M02, D08).
    frames: ["37:110", "38:3108"],
    world: EMPTY,
    draw: async (page) => {
      await page.goto("/");
      await expect(composer(page)).toBeVisible();
    },
  },
  {
    // The top bar with everything it can carry: spend paused, an update on offer, tasks that need you.
    name: "shell-top-bar-paused",
    area: "shell",
    screen: "top-bar-paused",
    kind: "undrawn",
    brief: "U-01",
    // Nearest: the bar of Desktop 01 and Desktop 11.
    frames: ["38:756", "38:3768"],
    // A phone has no top bar: its stand-in rows carry the same three facts until the phone chrome is built.
    sizes: ["desktop", "medium", "phone"],
    // What sits under the bar is still today's, so this waits for the screens that fill it.
    sean: "after-merge",
    world: { spend: PAUSED, updates: UPDATE_OFFERED },
    draw: async (page, at) => {
      await page.goto("/spend");
      const sections = page.getByRole("navigation", { name: "Sections" });
      await expect(page.getByRole("link", { name: /^Spend \/\/ paused/ })).toBeVisible();
      await expect(page.getByRole("button", { name: "Settings, update ready" })).toBeVisible();
      await expect(sections.getByRole(at.size.name === "phone" ? "button" : "link", { name: "Tasks, 2 need you" })).toBeVisible();
      await expect(page.getByRole("region", { name: "Spend", exact: true }).first().getByLabel("Daily cap")).toHaveValue("10");
    },
  },
];
