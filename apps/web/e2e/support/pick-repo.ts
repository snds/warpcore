import { type Locator } from "@playwright/test";

/** Opens New task's repo list: a popover, or a sheet on a phone. */
export async function openRepos(form: Locator, click = (target: Locator) => target.click()) {
  await click(form.getByRole("button", { name: /^Repo / }));
  return form.page().getByRole("dialog", { name: "Repo" });
}

/** Pastes a repo's address in the list and picks it, listed or not. `click` counts the steps in a walkthrough. */
export async function pickRepo(form: Locator, address: string, click = (target: Locator) => target.click()) {
  const list = await openRepos(form, click);
  await list.getByRole("combobox").fill(address);
  await click(list.getByRole("option").first());
}
