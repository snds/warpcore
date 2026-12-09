import { expect, test, type Page } from "@playwright/test";
import { HARBOUR, serve } from "./support/home-api";
import { walk } from "./support/walk";

/**
 * The top tasks of Notes and Workspace (design/screens/SCR-notes, SCR-workspace), each done from a fresh screen on realistic data
 * and counted against its brief's step target. On a laptop. Runs in CI, never on Windows. Workspace's last
 * steps hand off to Synapse through its own links, which a browser test checks but can't follow.
 */
test.use({ viewport: { width: 1440, height: 900 } });

const NOW = new Date().toISOString();
const DEPLOY = { itemId: "note-1", projectId: HARBOUR, kind: "note", path: "deploy.md", text: "Deploys run from main.\nEach deploy backs up first.\nA failed backup stops it.", version: 2, hash: "h1" };
const PROPOSAL = { id: "p1", itemId: "note-1", projectId: HARBOUR, path: "deploy.md", before: "Deploys run from main.", after: "Deploys run from a tag.", diff: "-Deploys run from main.\n+Deploys run from a tag.", state: "waiting", createdAt: NOW };

/** Home's stand-in API, with one note and one proposed change to it. `applied` is what was accepted. */
async function open(page: Page, path: string) {
  const applied: string[] = [];
  await serve(page);
  await page.route(/\/api\/brain\/notes(\?.*)?$/, (r) => r.fulfill({ json: { notes: [DEPLOY], proposals: applied.length ? [{ ...PROPOSAL, state: "applied" }] : [PROPOSAL], asOf: NOW } }));
  await page.route("**/api/brain/proposals/p1/apply", (r) => {
    applied.push("p1");
    return r.fulfill({ json: { note: { ...DEPLOY, version: 3 } } });
  });
  await page.goto(path);
  return applied;
}

test("TASK-SCR-notes.1: read what a project knows", async ({ page }) => {
  await open(page, `/notes?project=${HARBOUR}`);
  const w = walk("SCR-notes", "TASK-SCR-notes.1");
  await w.click(page.getByRole("list", { name: "Notes" }).getByRole("button", { name: /deploy\.md/ }).or(page.getByRole("list", { name: "Notes" }).getByRole("link", { name: /deploy\.md/ })));
  await expect(page.getByRole("region", { name: "deploy.md", exact: true })).toContainText("Each deploy backs up first.");
  w.done();
});

test("TASK-SCR-notes.2: accept or reject a proposed change", async ({ page }) => {
  const applied = await open(page, `/notes?project=${HARBOUR}`);
  const w = walk("SCR-notes", "TASK-SCR-notes.2");
  const waiting = page.getByRole("region", { name: "Needs you" });
  await expect(waiting).toContainText("deploy.md");
  await w.click(waiting.getByRole("button", { name: "Accept" }));
  await expect.poll(() => applied).toEqual(["p1"]);
  w.done();
});

test("TASK-SCR-notes.3: open a cited stretch", async ({ page }) => {
  // A chat's citation is a link to the note's lines; following it is the one step, so arriving here counts as it.
  await open(page, `/notes?project=${HARBOUR}&item=note-1&lines=2-3`);
  const w = walk("SCR-notes", "TASK-SCR-notes.3");
  const cited = page.getByRole("region", { name: "deploy.md", exact: true });
  await expect(cited).toContainText("Cited · lines 2–3");
  await expect(cited).toContainText("A failed backup stops it.");
  w.done();
});

/* ── Workspace, /workspace ── */

const GLANCE = {
  app: "Synapse",
  workspace: "Personal MBP",
  locked: false,
  state: { dot: "review", words: "2 things for you" },
  forYou: [
    { tone: "review", kind: "signin", title: "Claude sign-in ends soon", detail: "Sign in again on the Mac", endsAt: Math.floor(Date.now() / 1000) + 3 * 86_400 },
    { tone: "urgent", kind: "backup", title: "Backup failed last night", detail: "Check the disk" },
  ],
  handled: 4,
  devices: [{ name: "Personal MBP", phone: false, this: true }],
};

test("TASK-SCR-workspace.1: see the state of my own workspace", async ({ page }) => {
  await serve(page);
  await page.route("**/api/workspace/glance", (r) => r.fulfill({ json: { glance: GLANCE } }));
  await page.goto("/workspace");
  const w = walk("SCR-workspace", "TASK-SCR-workspace.1");
  const state = page.getByRole("list", { name: "State" }).or(page.getByRole("region", { name: "State" }));
  await expect(state.first()).toContainText("2 things for you");
  await expect(state.first()).toContainText("Backup failed last night");
  w.done();
});

test("TASK-SCR-workspace.2: open an item that needs attention", async ({ page }) => {
  await serve(page);
  // Synapse links the backup to its own check. The sign-in has no link, so it opens Synapse's upkeep.
  const glance = { ...GLANCE, forYou: [GLANCE.forYou[0], { ...GLANCE.forYou[1], link: "sy-app://health?check=backup.last" }] };
  await page.route("**/api/workspace/glance", (r) => r.fulfill({ json: { glance } }));
  await page.goto("/workspace");
  const w = walk("SCR-workspace", "TASK-SCR-workspace.2");
  await w.click(page.getByRole("button", { name: /Backup failed last night/ }));
  const layer = page.getByRole("dialog", { name: "Backup failed last night" });
  await expect(layer).toContainText("Do this in Synapse, on Personal MBP.");
  // The last step hands off to Synapse, at the item. A browser test can't follow a link into an app, so it checks where it goes.
  await expect(layer.getByRole("link", { name: "Open Synapse" })).toHaveAttribute("href", "sy-app://health?check=backup.last");
  await w.handOff(layer.getByRole("link", { name: "Open Synapse" }));
  w.done();
});

test("TASK-SCR-workspace.3: go to Synapse for upkeep", async ({ page }) => {
  await serve(page);
  await page.route("**/api/workspace/glance", (r) => r.fulfill({ json: { glance: GLANCE } }));
  await page.goto("/workspace");
  const w = walk("SCR-workspace", "TASK-SCR-workspace.3");
  const open = page.getByRole("link", { name: "Open Synapse" });
  await expect(open).toHaveAttribute("href", "sy-app://health?show=upkeep");
  await w.handOff(open);
  w.done();
});
