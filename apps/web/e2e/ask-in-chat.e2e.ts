import { expect, test, type Page } from "@playwright/test";
import { askingInChats, HELLO } from "./support/ask-api";
import { expectNoBlockingViolations as clean } from "./support/axe";
import { MADE, newFake, open, propose, TASK } from "./support/tasks-api";

/**
 * Work asked for in a chat (Sean, 2026-12-26: there's no New task): pick a repo on the chat box's chip, say what's
 * wanted, and the work, its question and its changes come back in the chat. Runs in CI, never on Windows.
 */
const repo = (name: string, kind: string, branch = "main") => ({ repo: name, branch, folder: `~/Projects/${name.split("/")[1]}`, kind });
const HERE = {
  repos: [repo("acme/storefront", "work", "develop"), ...["atlas", "field-notes", "home-automation", "recipes", "site"].map((it) => repo(`ana/${it}`, "personal"))],
  accounts: [{ login: "ana", kind: "personal" }, { login: "ana-acme", kind: "work" }],
};
const pull = { number: 12, title: "Tides", url: "https://github.com/acme/storefront/pull/12", endedAt: null };
const BRANCHES = {
  repo: "acme/storefront",
  main: "develop",
  asked: true,
  branches: [
    { name: "develop", state: "main", ahead: 0, behind: 0, pull: null },
    { name: "tides", state: "open", ahead: 2, behind: 0, pull },
  ],
};

async function onOneComputer(page: Page) {
  const made: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem("warpcore.workspaceOffer", "done"));
  // Later routes win, so these stand over the ones `open` sets.
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "you@this-computer.local", sub: "local" } } }));
  await page.route(/\/api\/this-computer\/tools\/branches/, (r) => r.fulfill({ json: BRANCHES }));
  await page.route("**/api/this-computer/tools/repos", (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: HERE });
    made.push(r.request().postDataJSON());
    return r.fulfill({ status: 201, json: { repo: "ana/tide-tables", branch: "main" } });
  });
  return made;
}
const ALIASES = [{ alias: "coding", description: "Everyday code", model: "anthropic/a", fallback: "anthropic/z" }];
const chip = (page: Page) => page.getByRole("button", { name: /^Repo: / });
const box = (page: Page) => page.getByRole("textbox", { name: "Message" });
const card = (page: Page) => page.locator("[data-work-card]");

for (const [size, viewport] of [["laptop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  test.describe(`on a ${size}`, () => {
    test.use({ viewport });

    test("the chip picks a repo found here and one of its branches, and makes a new repo only on Create", async ({ page }) => {
      const fake = newFake();
      await open(page, "/tasks", fake, { aliases: ALIASES });
      const made = await onOneComputer(page);
      await askingInChats(page, fake);
      await page.goto("/new");
      await expect(chip(page)).toHaveAccessibleName("Repo: No repo");
      await chip(page).click();
      const list = page.getByRole("dialog", { name: "Repo" });
      await expect(list.getByRole("option", { name: "acme/storefront Work" })).toBeVisible();
      await clean(page);
      await list.getByRole("option", { name: "acme/storefront Work" }).click();
      await expect(chip(page)).toHaveAccessibleName("Repo: acme/storefront, develop");
      await expect(list).toHaveCount(0);

      await chip(page).click();
      await list.getByRole("option", { name: /^acme\/storefront, develop/ }).click();
      await list.getByRole("option", { name: /^tides/ }).click();
      await expect(chip(page)).toHaveAccessibleName("Repo: acme/storefront, tides");
      await expect(list).toHaveCount(0);

      await chip(page).click();
      await list.getByRole("combobox").fill("tide tables");
      await list.getByRole("option", { name: "New repo “tide tables”" }).click();
      const making = page.getByRole("dialog", { name: "New repo" });
      await expect(making.getByRole("textbox", { name: "Name" })).toHaveValue("tide-tables");
      expect(made).toEqual([]);
      await making.getByRole("textbox", { name: "Name" }).press("Enter");
      await expect(chip(page)).toHaveAccessibleName("Repo: ana/tide-tables, main");
      expect(made).toEqual([{ login: "ana", name: "tide-tables", private: true }]);
      expect(fake.sent).toEqual([]);
    });

    test("what's asked starts there, its question is answered there, and its changes are sent from there", async ({ page }) => {
      // A chat looks at its work every few seconds, so three turns of it take a while.
      test.setTimeout(90_000);
      const fake = newFake();
      await open(page, "/new", fake, { aliases: ALIASES });
      const chat = await askingInChats(page, fake);
      await chip(page).click();
      const list = page.getByRole("dialog", { name: "Repo" });
      await list.getByRole("combobox").fill("snds/hello");
      await list.getByRole("option").first().click();
      await box(page).fill("Say hello in the README");
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page).toHaveURL(new RegExp(`/c/${MADE}$`));
      await expect(card(page)).toContainText("Step 1 of 2");
      expect(fake.sent.map((s) => s.path)).toEqual(["session", "ask"]);
      expect(fake.sent[0]!.body).toMatchObject({ repo: HELLO });
      await clean(page);

      fake.task = { ...fake.task!, state: "needs_you", waiting: { kind: "question", question: "Keep the old greeting?", permission: false, expiresInMs: 60_000, choices: [{ label: "Keep it", recommended: true }, { label: "Replace it", recommended: false }] }, updatedAt: new Date().toISOString() };
      await expect(card(page)).toContainText("Waiting for your answer", { timeout: 20_000 });
      await card(page).getByRole("button", { name: "Replace it" }).click();
      await expect(page.getByRole("region", { name: "Conversation" })).toContainText("Replace it");
      await expect.poll(() => fake.sent.filter((s) => s.path === "ask").length).toBe(2);

      chat.say("assistant", "The README says hello now.");
      propose(fake);
      fake.task = { ...fake.task!, waiting: { ...(fake.task!.waiting as object), applyBlocked: null, applyAs: "pull_request" } };
      await expect(card(page)).toContainText("Ready for you · 1 file", { timeout: 20_000 });
      await expect(page.getByText("The README says hello now.")).toBeVisible();
      await expect(card(page).getByRole("button", { name: /hello\.txt/ })).toBeVisible();
      await clean(page);
      await card(page).getByRole("button", { name: "Open pull request" }).click();
      await expect.poll(() => fake.sent.at(-1)?.path).toBe("approve");
      // The server's reason, said on the card, and the changes kept.
      await expect(card(page).getByRole("alert")).toContainText("GitHub token");
      await card(page).getByRole("button", { name: "See the changes" }).click();
      await expect(page.getByRole("tab", { name: /^Changes/ })).toHaveAttribute("aria-selected", "true");
    });
  });
}
