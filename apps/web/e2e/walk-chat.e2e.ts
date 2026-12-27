import { expect, test, type Page } from "@playwright/test";
import { calls, HARBOUR, PLANS, RUNNING, said, serve } from "./support/home-api";
import { walk } from "./support/walk";

/**
 * The top tasks of a chat (design/screens/SCR-chat), each done from a fresh chat on realistic data
 * and counted against its brief's step target. On a laptop, where what the chat made opens beside it.
 * Runs in CI, never on Windows.
 */
test.use({ viewport: { width: 1440, height: 900 } });

const SOURCE = { itemId: "note-1", projectId: HARBOUR, path: "notes/deploy.md", lines: { from: 2, to: 3 }, text: "Each deploy backs up first.", hash: "h1" };
const TALK = [
  said(PLANS.id, 1, "user", "How do deploys work here?"),
  said(PLANS.id, 2, "assistant", "Each deploy **backs up first**, and a failed backup stops it.", { sources: [SOURCE] }),
];

async function open(page: Page) {
  await serve(page, { messages: { [PLANS.id]: TALK } });
  // The sources' freshness check: nothing changed since.
  await page.route("**/api/brain/stale", (r) => r.fulfill({ json: { stale: [false] } }));
  await page.goto(`/c/${PLANS.id}`);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
}

test("TASK-SCR-chat.1: read the answer and its sources", async ({ page }) => {
  await open(page);
  const w = walk("SCR-chat", "TASK-SCR-chat.1");
  await expect(page.getByText("backs up first")).toBeVisible();
  await expect(page.getByRole("list", { name: "Sources" })).toContainText("deploy.md · lines 2–3");
  w.done();
});

test("TASK-SCR-chat.2: reply or continue a stopped answer", async ({ page }) => {
  await open(page);
  const w = walk("SCR-chat", "TASK-SCR-chat.2");
  await w.submit(page.getByRole("textbox", { name: "Message" }), "And if the backup fails?", page.getByRole("button", { name: "Send" }));
  await expect.poll(() => calls.sent.length).toBe(1);
  expect(calls.sent[0]).toMatchObject({ content: "And if the backup fails?" });
  w.done();
});

test("TASK-SCR-chat.3: open what the chat made beside it", async ({ page }) => {
  await open(page);
  const w = walk("SCR-chat", "TASK-SCR-chat.3");
  // What the chat made is in its panel, open beside it on a laptop: its About tab, then the work.
  await w.click(page.getByRole("complementary", { name: "Chat panel" }).getByRole("tab", { name: "About" }));
  await w.click(page.getByRole("tabpanel").getByRole("button", { name: /Chart the harbour/ }));
  await expect(page).toHaveURL(new RegExp(`/c/${PLANS.id}\\?beside=task:${RUNNING.id}$`));
  await expect(page.getByRole("complementary", { name: "Chart the harbour", exact: true })).toBeVisible();
  w.done();
});
