import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Agent roles canvas, "Picking one yourself": who's in charge of a thread, and putting another in charge. */
const CHAT = "11111111-1111-4111-8111-111111111111";
const THREAD = "22222222-2222-4222-8222-222222222222";
const GARDEN = "44444444-4444-4444-8444-444444444444";
const NOW = "2026-12-29T10:00:00.000Z";
const base = { projectTag: "Garden", projectId: GARDEN, partition: "personal", lastSeq: 1, createdAt: NOW, updatedAt: NOW };
const message = (sessionId: string, role: string, content: string, threads: object[] | null) => ({ id: `33333333-3333-4333-8333-0000000000${sessionId.slice(0, 2)}`, sessionId, seq: 1, role, content, threads, status: "complete", toolCalls: null, toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW });

async function open(page: Page, at: string) {
  const chat = { ...base, id: CHAT, title: "Garden", kind: "project_chat" };
  const world = { thread: { ...base, id: THREAD, title: "Picking a date on a small phone screen", expert: "design" as string | null }, sent: [] as unknown[] };
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const json = (it: unknown, code = 200) => r.fulfill({ status: code, json: it });
    if (path === "/me") return json({ identity: { email: "viewer@example.com", sub: "u1" } });
    if (path === "/aliases") return json({ aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/sessions") return json({ sessions: [chat, world.thread] });
    if (path === "/projects") return json({ projects: [{ id: GARDEN, name: "Garden", folder: "garden", partition: "personal", archived: false, unsorted: false, createdAt: NOW, updatedAt: NOW }] });
    if (path === `/sessions/${THREAD}` && r.request().method() === "PATCH") {
      const change = r.request().postDataJSON() as { expert: string };
      world.sent.push(change);
      world.thread = { ...world.thread, ...change };
      return json({ session: world.thread });
    }
    if (path === `/sessions/${THREAD}`) return json({ session: world.thread });
    if (path === `/sessions/${CHAT}`) return json({ session: chat });
    if (path === `/sessions/${THREAD}/messages`) return json({ messages: [message(THREAD, "user", "Design a date picker.", null)] });
    if (path === `/sessions/${CHAT}/messages`) return json({ messages: [message(CHAT, "assistant", "Design goes first.", [{ id: THREAD, way: "started", title: "Picking a date" }])] });
    if (path.endsWith("/replies/active")) return json({ reply: null });
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.goto(`/c/${at}`);
  return world;
}
const chip = (page: Page) => page.locator("[data-expert-chip]");
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/expert-${name}.png` });
};

for (const [name, viewport, colorScheme] of [["desktop", { width: 1280, height: 800 }, "light"], ["phone", { width: 390, height: 844 }, "dark"]] as const)
  test.describe(name, () => {
    test.use({ viewport, colorScheme });

    test("a thread names its expert, and another can take over", async ({ page }) => {
      const world = await open(page, THREAD);
      await expect(chip(page)).toHaveAccessibleName("Expert: Design");
      await shot(page, `chip-${name}`);
      await chip(page).click();
      await expect(page.getByRole("menuitemradio", { name: "Design" })).toBeChecked();
      await expect(page.getByRole("menuitemradio")).toHaveText(["Design", "Front end", "Back end", "Checker", "General"]);
      await page.waitForTimeout(300);
      await shot(page, `list-${name}`);
      await clean(page);
      await page.getByRole("menuitemradio", { name: "Front end" }).click();
      await expect(chip(page)).toHaveAccessibleName("Expert: Front end");
      expect(world.sent).toEqual([{ expert: "front_end" }]);
    });

    test("the project's chat shows who has each thread", async ({ page }) => {
      await open(page, CHAT);
      await expect(page.getByRole("link", { name: /Picking a date on a small phone screen Design/ })).toBeVisible();
      await expect(chip(page)).toHaveCount(0);
      await shot(page, `threads-${name}`);
    });
  });
