import { expect } from "@playwright/test";
import { composer, type Scene } from "../support/scene";
import { EMPTY } from "../world";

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
];
