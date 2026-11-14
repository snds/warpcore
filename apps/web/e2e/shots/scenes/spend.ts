import { expect } from "@playwright/test";
import type { Scene } from "../support/scene";

/** Spend: a page of its own at `/spend`, holding what the Settings sheet's Spend part held. */
export const scenes: Scene[] = [
  {
    name: "settings-spend",
    area: "spend",
    screen: "overview",
    kind: "drawn",
    frames: ["37:1970", "38:3768"],
    sizes: ["phone", "desktop", "medium"],
    draw: async (page) => {
      await page.goto("/spend");
      const spend = page.getByRole("region", { name: "Spend", exact: true }).first();
      await expect(spend.getByRole("meter", { name: "Today" })).toBeVisible();
      await expect(spend.getByLabel("Daily cap")).toHaveValue("10");
    },
  },
];
