import { expect, type Page } from "@playwright/test";
import { conversation, type Scene } from "../support/scene";
import { SESSION } from "../world";

/** Settings: a page of its own, still one long column, so each part of it gets a picture, with its heading at the top. */

const settings = (page: Page) => page.getByRole("region", { name: "Settings", exact: true });

/** Through the Settings button, as a person gets there, then on to the part's own address. */
export async function openSettings(page: Page, heading: string, address = "/settings") {
  await conversation(page, SESSION.opaque);
  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  await expect(page).toHaveURL("/settings");
  // Each part loads on its own, and the ones above push the rest down as they arrive.
  for (const part of ["Model providers", "Download sources"]) await expect(settings(page).getByRole("heading", { name: part, exact: true })).toBeVisible();
  await expect(settings(page).getByText("Up to date")).toBeVisible();
  await expect(settings(page).getByText("Work GitLab")).toBeVisible();
  if (address !== "/settings") await page.goto(address);
  await expect(settings(page).getByText("Work GitLab")).toBeVisible();
  await settings(page).getByRole("heading", { name: heading, exact: true }).evaluate((element) => element.scrollIntoView({ block: "start" }));
}

export const scenes: Scene[] = [
  {
    name: "settings",
    area: "settings",
    screen: "overview",
    kind: "drawn",
    frames: ["37:2154", "38:4041"],
    sizes: ["phone", "desktop", "medium"],
    draw: (page) => openSettings(page, "Settings"),
  },
  {
    name: "settings-providers",
    area: "settings",
    screen: "models",
    kind: "undrawn",
    brief: "U-22",
    // Nearest: the Agents rows of Settings (M15, D12).
    frames: ["37:2154", "38:4041"],
    draw: (page) => openSettings(page, "Model providers", "/settings/models"),
  },
  {
    name: "settings-sources",
    area: "settings",
    screen: "sources",
    kind: "undrawn",
    brief: "U-23",
    frames: [],
    draw: (page) => openSettings(page, "Download sources", "/settings/tasks"),
  },
];
