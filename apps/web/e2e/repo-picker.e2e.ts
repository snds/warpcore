import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";
import { openRepos } from "./support/pick-repo";
import { makingChats, newFake, open } from "./support/tasks-api";

/** New task's repo list in the desktop app (Sean, 2026-12-24): pick one found here, or make one, without knowing an address. */
const repo = (name: string, kind: string, branch = "main") => ({ repo: name, branch, folder: `~/Projects/${name.split("/")[1]}`, kind });
const HERE = {
  repos: [repo("acme/storefront", "work", "develop"), ...["atlas", "field-notes", "home-automation", "recipes", "site"].map((it) => repo(`ana/${it}`, "personal"))],
  accounts: [{ login: "ana", kind: "personal" }, { login: "ana-acme", kind: "work" }],
};

async function onOneComputer(page: Page) {
  const fake = newFake();
  const made: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem("warpcore.workspaceOffer", "done"));
  // Later routes win, so these stand over the ones `open` sets.
  const mine = async () => {
    await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "you@this-computer.local", sub: "local" } } }));
    await page.route("**/api/this-computer/tools/repos", (r) => {
      if (r.request().method() !== "POST") return r.fulfill({ json: HERE });
      made.push(r.request().postDataJSON());
      return r.fulfill({ status: 201, json: { repo: "ana/tide-tables", branch: "main" } });
    });
  };
  await open(page, "/tasks", fake);
  await makingChats(page, fake);
  await mine();
  await page.goto("/tasks/new");
  return { fake, made };
}

for (const [size, viewport] of [["laptop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`on a ${size}, a repo found here fills in its branch, and a new one is made only on Create`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const { fake, made } = await onOneComputer(page);
    const form = page.getByRole(size === "phone" ? "form" : "dialog", { name: "New task" });
    await form.getByRole("textbox", { name: "Task" }).fill("Add tide times to the README");
    const list = await openRepos(form);
    await expect(list.getByRole("option", { name: "acme/storefront Work" })).toBeVisible();
    await clean(page);
    await list.getByRole("option", { name: "acme/storefront Work" }).click();
    await expect(form.getByRole("textbox", { name: "Branch" })).toHaveValue("develop");

    const again = await openRepos(form);
    await again.getByRole("combobox").fill("tide tables");
    await again.getByRole("option", { name: "New repo “tide tables”" }).click();
    const making = page.getByRole("dialog", { name: "New repo" });
    await expect(making.getByRole("textbox", { name: "Name" })).toHaveValue("tide-tables");
    await expect(making.getByRole("radio", { name: "Private" })).toBeChecked();
    await clean(page);
    expect(made).toEqual([]);
    // Enter makes the repo, and doesn't plan the task behind it.
    await making.getByRole("textbox", { name: "Name" }).press("Enter");
    await expect(form.getByRole("button", { name: "Repo ana/tide-tables" })).toBeVisible();
    await expect(form.getByRole("textbox", { name: "Branch" })).toHaveValue("main");
    expect(made).toEqual([{ login: "ana", name: "tide-tables", private: true }]);
    expect(fake.sent).toEqual([]);
  });
}
