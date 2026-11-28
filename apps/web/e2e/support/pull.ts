import type { Page } from "@playwright/test";

/**
 * Pulls the list at its top down past the line and lets go, as a finger does (Unicron's AppFrame pull:
 * a touch pointer, down 90 px). A phone's lists check again this way; their heads keep at most two icons
 * (Warpcore page review, 2026-11-28).
 */
export async function pullToRefresh(page: Page) {
  const column = page.locator("[data-pull-ready]").first();
  await column.waitFor();
  await column.evaluate((el) => {
    const fire = (type: string, y: number) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 9, pointerType: "touch", isPrimary: true, button: type === "pointermove" ? -1 : 0, clientX: 100, clientY: y }));
    fire("pointerdown", 200);
    fire("pointermove", 212);
    fire("pointermove", 290);
    fire("pointerup", 290);
  });
}
