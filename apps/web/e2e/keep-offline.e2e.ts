import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { HARBOUR, SEEDS, serve } from "./support/home-api";

/** Keep offline: with no connection, chats, notes and screens never opened on this phone still open. */
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" });

const NOW = new Date().toISOString();
const NOTES = [{ itemId: "n-tidetide", projectId: HARBOUR, kind: "note", path: "notes/tides.md", text: "High water at six.", version: 1, hash: "t" }];
const said = { id: "33333333-3333-4333-8333-000000000001", sessionId: SEEDS.id, seq: 1, role: "assistant", content: "Order the beans by March.", status: "complete", toolCalls: null, toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW };

test("turned on, what was never opened here opens with no connection", async ({ page, context }) => {
  let down = false;
  await serve(context as unknown as Page, { messages: { [SEEDS.id]: [said] } });
  await context.route(/\/api\/brain\/notes(\?.*)?$/, (r) => r.fulfill({ json: { notes: NOTES, proposals: [], renames: true, asOf: NOW } }));
  await context.route("**/api/**", (r) => (down ? r.abort("internetdisconnected") : r.fallback()));

  await page.goto("/settings/general");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));
  });
  const toggle = page.getByRole("switch", { name: "Keep offline" });
  await expect(toggle).not.toBeChecked();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-offline-off.png` });
  await toggle.click();
  await expect(page.getByText(/Chats and notes saved/)).toBeVisible({ timeout: 30_000 });
  await expectNoBlockingViolations(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-offline-on.png` });

  down = true;
  await context.setOffline(true);
  await page.goto(`/c/${SEEDS.id}`);
  await expect(page.getByText("Order the beans by March.")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-offline-chat.png` });
  await page.goto("/projects");
  await expect(page.getByText("Harbour", { exact: true }).first()).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-offline-projects.png` });
  await page.getByText("Harbour", { exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Harbour" }).first()).toBeVisible();
  if (process.env.SHOTS) {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${process.env.SHOTS}/keep-offline-project.png` });
  }
  await page.goto(`/notes?project=${HARBOUR}`);
  await page.getByRole("button", { name: /tides/ }).click();
  await expect(page.getByText("High water at six.")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/keep-offline-note.png` });
});
