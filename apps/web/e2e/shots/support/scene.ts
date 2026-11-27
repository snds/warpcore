import { expect, type Page } from "@playwright/test";
import type { Size, SizeName } from "../../support/sizes";
import type { World } from "../world";

/**
 * One screen to take a picture of. The runner (screens.shots.ts) takes each scene at each of its sizes, in both
 * grounds. The scene files in scenes/ hold them, one file per area, so parallel lanes don't share one.
 */
export type Scene = {
  /** The default run's picture is `<name>-<size>-<light|dark>.png`. Keep it when the screen changes, so before and after pair up. */
  name: string;
  /** Sean's picture is `<kind>/<area>--<screen>__<size>__<graphite|stone>.png` (apps-contract §6). */
  area: "shell" | "chat" | "tasks" | "docs" | "search" | "spend" | "settings" | "projects";
  screen: string;
  /** `drawn` when a Figma frame draws it; `undrawn` when it's built from a brief in app-warpcore-undrawn.md. */
  kind: "drawn" | "undrawn";
  /** Figma node ids of the frames it's drawn from. For an undrawn screen, the nearest ones, if any. */
  frames: string[];
  /** For an undrawn screen, its brief ("U-26"). */
  brief?: string;
  /** The sizes it's taken at: phone and desktop unless it says otherwise. `short` is the one 844 × 390 picture cross-app §14 asks for; `medium` never goes to Sean. */
  sizes?: SizeName[];
  /** `after-merge`: Sean's pictures of it wait for the integrator (`pnpm shots --sean --after-merge`). The default run always takes it. */
  sean?: "now" | "after-merge";
  /** Data of its own, laid over the stand-in's world: `EMPTY` for a first visit. */
  world?: Partial<World>;
  /** Gets the page to the screen and waits for what it shows. */
  draw: (page: Page, at: At) => Promise<void>;
};

/** Where a scene is drawn. */
export type At = {
  size: Size & { name: SizeName };
  /** Narrower than the desktop: the conversation list is a sheet or a screen of its own, and the panel a sheet. */
  narrow: boolean;
  /** Stops something the scene started, such as a sync server, once the picture is taken. */
  after: (stop: () => Promise<unknown>) => void;
};

/** Steps more than one area's scenes take, while the screens still share the conversation. */
export const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });

export async function conversation(page: Page, sessionId: string) {
  await page.goto(`/c/${sessionId}`);
  await expect(composer(page)).toBeVisible();
  await expect(page.getByRole("group", { name: "Messages" })).toBeVisible();
}

/** The list is pinned on a desktop. On a phone it's a sheet, and at medium width a screen of its own. */
export async function conversationList(page: Page, narrow: boolean) {
  if (narrow) await page.getByRole("button", { name: "Show conversations" }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
}

/** Beside the conversation on a desktop, a sheet over it on a phone. */
export async function openPanel(page: Page) {
  await page.getByRole("button", { name: /^Show conversation panel/ }).click();
  await expect(page.getByRole("region", { name: "Board" })).toBeVisible();
}
