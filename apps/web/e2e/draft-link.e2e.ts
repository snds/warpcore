import { expect, test, type Page } from "@playwright/test";
import { askingInChats } from "./support/ask-api";
import { expectNoBlockingViolations as clean } from "./support/axe";
import { newFake, open, propose } from "./support/tasks-api";

/** A note or a skill asked for from Synapse: the request waits in a new chat, in the workspace's repo, and what's written waits as changes. */
const WORKSPACE = { remote: "https://github.com/ana/workspace", baseRef: "main" };
const ALIASES = [{ alias: "coding", description: "Everyday code", model: "anthropic/a", fallback: "anthropic/z" }];
const chip = (page: Page) => page.getByRole("button", { name: /^Repo: / });
const box = (page: Page) => page.getByRole("textbox", { name: "Message" });

async function start(page: Page, repo: typeof WORKSPACE | null) {
  const fake = newFake();
  await open(page, "/tasks", fake, { aliases: ALIASES });
  const talk = await askingInChats(page, fake);
  await page.route("**/api/skills/repo", (r) => r.fulfill({ json: { repo } }));
  return { fake, talk };
}

for (const [size, viewport] of [["laptop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const)
  test(`on a ${size}, a note asked for from Synapse waits to be sent, then waits as changes`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const { fake } = await start(page, WORKSPACE);
    await page.goto("/ask?make=note&about=Release%20notes&from=Synapse");
    await expect(box(page)).toHaveValue(/^Draft a note about "Release notes" for my workspace\./);
    await expect(chip(page)).toHaveAccessibleName("Repo: ana/workspace, main");
    expect(new URL(page.url()).pathname).toBe("/new");
    // Nothing goes until the person sends it.
    expect(fake.sent).toEqual([]);
    await clean(page);
    await page.getByRole("button", { name: "Send" }).click();
    await expect.poll(() => fake.sent.map((it) => it.path)).toEqual(["session", "ask"]);
    expect(fake.sent[0]!.body).toMatchObject({ repo: WORKSPACE });
    propose(fake);
    await expect(page.getByRole("button", { name: "See the changes" })).toBeVisible({ timeout: 15_000 });
  });

test("a skill comes with what to make it from, and with no repo it's drafted in the chat", async ({ page }) => {
  await start(page, null);
  await page.goto("/ask?make=skill&about=Release%20notes&q=Read%20the%20log&from=Synapse");
  await expect(box(page)).toHaveValue(/^Make a skill for "Release notes"[\s\S]*Show me the whole draft here\.\n\nFrom Synapse:\n\n> Read the log/);
  await expect(chip(page)).toHaveAccessibleName("Repo: No repo");
});

test("words typed and not sent stay, and the same link twice asks once", async ({ page }) => {
  await start(page, null);
  await page.goto("/new");
  await box(page).fill("Half a thought");
  for (let times = 0; times < 2; times += 1) {
    await page.goto("/ask?q=What%20changed%3F&from=Synapse");
    await expect(box(page)).toHaveValue("Half a thought\n\nFrom Synapse:\n\n> What changed?\n\n");
  }
});
