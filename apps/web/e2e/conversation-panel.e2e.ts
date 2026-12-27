import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { DOC, FIRST, LATER, NOW, open, plan, proposal, question, SECOND, SESSIONS, startSync, stopSync, taskOf } from "./support/panel-api";

/**
 * The panel beside a chat: Changes once something changed, Files, Artifacts, and About; open or hidden, kept on the
 * device; a sheet narrower than that. What its work changed is in changes-panel.e2e.ts, a task's own screens in
 * tasks.e2e.ts, the editor's in canvas.e2e.ts, and the panel's widths and drag in panes.e2e.ts.
 */
test.beforeAll(startSync);
test.afterAll(stopSync);

/** The panel beside the chat, in whatever state it is: `data-state` says which. */
const panel = (page: Page) => page.locator('[data-slot="context-panel"]');
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const body = (page: Page) => page.getByRole("tabpanel");
const sheet = (page: Page) => page.locator("[data-context-sheet]");
const showPanel = (page: Page) => page.getByRole("button", { name: /^Show panel/ });
/** The phone's chat head: the whole head is one button. */
const chatMenu = (page: Page) => page.getByRole("button", { name: /Chat menu$/ });
const chatSheet = (page: Page) => page.locator("[data-chat-sheet]");
/** A row of the Chat sheet's "This chat": who-answers, then the panel's tabs. */
const chatRow = (page: Page, row: string) => chatSheet(page).locator(`[data-row="${row}"]`).getByRole("button");
const strip = (page: Page) => page.locator("[data-context-strip]");
/** The pane beside the chat (U-10): a complementary region named by its title. */
const besidePane = (page: Page, title: string) => page.getByRole("complementary", { name: title, exact: true });
const besidePaneGone = (page: Page) => expect(page.locator("[data-beside]")).toHaveCount(0);

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("starts hidden, opens from the title row, collapses and comes back, remembering each on the device", async ({ page }) => {
    await open(page);
    // TH.5: no rail. The chat alone, and the title row's toggle the one way to the panel.
    await expect(panel(page)).toHaveCount(0);
    await expect(showPanel(page)).toHaveCount(1);

    await showPanel(page).click();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await expect(page.getByRole("tablist", { name: "Chat panel" }).getByRole("tab")).toHaveCount(3);
    // A toggle: focus stays on it, now Hide panel.
    await expect(page.getByRole("button", { name: /^Hide panel/ })).toBeFocused();
    const conversation = (await page.getByRole("region", { name: "Conversation" }).boundingBox())!;
    const box = (await panel(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(conversation.x + conversation.width);
    // Edge to edge: the panel's ground and its rule run the columns' full height, not 24 in from each end.
    const columns = (await page.locator('[data-slot="app-frame-columns"]').boundingBox())!;
    const pane = (await panel(page).locator("..").boundingBox())!;
    expect(Math.abs(pane.y - columns.y)).toBeLessThan(1);
    expect(Math.abs(pane.y + pane.height - (columns.y + columns.height))).toBeLessThan(1);
    await page.reload();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await expect(page.getByRole("button", { name: /^Hide panel/ })).toHaveAttribute("aria-pressed", "true");

    // One way to the panel: the title row's toggle. The panel draws no collapse button of its own.
    await expect(page.getByRole("button", { name: "Collapse context" })).toHaveCount(0);
    await page.getByRole("button", { name: /^Hide panel/ }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(showPanel(page)).toBeFocused();
    await page.reload();
    await expect(panel(page)).toHaveCount(0);
  });

  test("the chat has even gutters on both sides with the panel open", async ({ page }) => {
    await open(page, { kept: { state: "open" } });
    const gaps = await page.evaluate(() => {
      const conversation = document.querySelector('[aria-label="Conversation"]')!;
      const column = conversation.closest('[data-slot="app-frame-column"]')!.getBoundingClientRect();
      const divider = document.querySelector('[data-slot="context-panel"]')!.parentElement!.getBoundingClientRect();
      const reading = conversation.getBoundingClientRect();
      return { left: reading.left - column.left, right: divider.left - reading.right };
    });
    // Sean, 2026-11-25: the chat sat 16 from its left edge and 37 from the panel's rule. Within 4: the column keeps a few px for its focus ring.
    expect(Math.abs(gaps.left - gaps.right), JSON.stringify(gaps)).toBeLessThanOrEqual(4);
  });

  test("Cmd or Ctrl + period opens it and puts it back, and each project keeps its own", async ({ page }) => {
    const A = "aaaaaaaa-0000-4000-8000-00000000000a";
    const B = "bbbbbbbb-0000-4000-8000-00000000000b";
    await open(page);
    // The two chats in two projects.
    const inProjects = SESSIONS.map((s) => ({ ...s, projectId: s.id === FIRST ? A : B }));
    await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: inProjects } }));
    await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session: inProjects.find((s) => r.request().url().endsWith(s.id)) } }));
    await page.reload();
    // A project not seen yet opens with its panel, which holds its threads (TH.5).
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await page.getByRole("textbox", { name: "Message" }).focus();
    await page.keyboard.press("ControlOrMeta+Period");
    await expect(panel(page)).toHaveCount(0);

    // The other project, not seen yet, opens with it too; then it keeps its own.
    await page.goto(`/c/${SECOND}`);
    await expect(panel(page)).toHaveAttribute("data-state", "open");
    await page.keyboard.press("ControlOrMeta+Period");
    await expect(panel(page)).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+Period");
    await expect(panel(page)).toHaveAttribute("data-state", "open");

    await page.goto(`/c/${FIRST}`);
    await expect(panel(page)).toHaveCount(0);
    await page.goto(`/c/${SECOND}`);
    await expect(panel(page)).toHaveAttribute("data-state", "open");
  });

  test("the tabs are a tablist: the arrow keys move, and the panel follows", async ({ page }) => {
    await open(page, { kept: { state: "open" } });
    await tab(page, "Files").focus();
    await page.keyboard.press("ArrowRight");
    await expect(tab(page, "Artifacts")).toBeFocused();
    await expect(tab(page, "Artifacts")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    await expect(tab(page, "About")).toHaveAttribute("aria-selected", "true");
    // The tab is kept on the device too.
    await page.reload();
    await expect(tab(page, "About")).toHaveAttribute("aria-selected", "true");
  });

  test("changing state doesn't rebuild the conversation", async ({ page }) => {
    await open(page);
    await page.getByRole("textbox", { name: "Message" }).fill("half a thought");
    await page.getByRole("region", { name: "Conversation" }).evaluate((el) => el.setAttribute("data-kept", "yes"));
    await showPanel(page).click();
    await page.getByRole("button", { name: /^Hide panel/ }).click();
    await showPanel(page).click();
    await expect(page.getByRole("region", { name: "Conversation" })).toHaveAttribute("data-kept", "yes");
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
  });

  test("each tab says when it has nothing, and Changes isn't there", async ({ page }) => {
    await open(page, { path: `/c/${SECOND}`, kept: { state: "open" } });
    for (const name of ["Files", "Artifacts", "About"]) await expect(tab(page, name)).toHaveText(name);
    await expect(tab(page, "Changes")).toHaveCount(0);
    await expect(body(page)).toContainText("No repo in this chat");
    await tab(page, "Artifacts").click();
    // The page in the other chat's reply is that chat's: here, nothing.
    await expect(body(page)).toContainText("Nothing made yet");
    await tab(page, "About").click();
    await expect(body(page).getByRole("region", { name: "This chat" })).toContainText("ProjectNone");
    for (const name of ["Work", "Automations", "What it read"]) await expect(body(page).getByRole("region", { name })).toHaveCount(0);
  });

  test("About says where the chat is, what it's doing, and what it read; its work opens beside the chat", async ({ page }) => {
    const context = { state: "attached", skills: [], files: [{ path: "docs/a.md", tokens: 2400 }], tokens: 2400, left: [] };
    await open(page, { kept: { state: "open", tab: "envs" }, has: { repo: { remote: "https://github.com/snds/lockdown.git", baseRef: "main" }, tasks: [taskOf(1, { state: "done", context, updatedAt: NOW }), taskOf(2, { state: "working", plan: ["one", "two"], progress: { step: 1, of: 2 }, updatedAt: LATER })] } });
    // A tab from before opens as what took its place.
    await expect(tab(page, "About")).toHaveAttribute("aria-selected", "true");
    const here = body(page).getByRole("region", { name: "This chat" });
    await expect(here).toContainText("warpcore");
    await expect(here).toContainText("lockdown");
    const doing = body(page).getByRole("region", { name: "Work" });
    await expect(doing.getByRole("listitem")).toHaveCount(2);
    await expect(doing.getByRole("listitem").first()).toContainText("Task 2");
    await expect(doing.getByRole("listitem").first()).toContainText("Step 1 of 2");
    await expect(body(page).getByRole("region", { name: "What it read" })).toContainText("a.md");
    await doing.getByRole("button", { name: /Task 1/ }).click();
    await expect(page).toHaveURL(/\?beside=task:aaaaaaaa-aaaa-4aaa-8aaa-000000000001$/);
    // The pane takes the panel's place; Close gives it back.
    await expect(panel(page)).toHaveCount(0);
    await besidePane(page, "Task 1").getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
  });

  test("About's Change opens the Project dialog for this chat", async ({ page }) => {
    let patched: unknown = null;
    await open(page, { kept: { state: "open", tab: "about" } });
    await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => {
      if (r.request().method() !== "PATCH") return r.fallback();
      patched = r.request().postDataJSON();
      return r.fulfill({ json: { session: { ...SESSIONS[0], projectTag: "lockdown" } } });
    });
    await body(page).getByRole("region", { name: "This chat" }).getByRole("button", { name: "Change" }).click();
    const dialog = page.getByRole("dialog", { name: "Project" });
    await dialog.getByRole("textbox", { name: "Project" }).fill("lockdown");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);
    expect(patched).toEqual({ projectTag: "lockdown" });
  });

  test("isn't there for a chat that doesn't exist yet", async ({ page }) => {
    await open(page, { path: "/new", kept: { state: "open" } });
    await expect(panel(page)).toHaveCount(0);
    await expect(showPanel(page)).toHaveCount(0);
    await page.getByRole("navigation", { name: "Places", exact: true }).getByRole("link", { name: /On the desktop/ }).click();
    await expect(panel(page)).toHaveAttribute("data-state", "open");
  });

  test("one place stays marked whatever's beside the messages: the open chat", async ({ page }) => {
    await open(page, { kept: { state: "open" } });
    await expect(page.getByRole("navigation", { name: "Places", exact: true }).locator('[aria-current="page"]')).toHaveCount(1);
  });
});

for (const [name, width, height] of [
  ["iPhone", 390, 844],
  ["iPhone sideways", 844, 390],
  ["folded Duo", 382, 580],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("covers the screen, with the same tabs, and a way back to where you were", async ({ page }) => {
      await open(page);
      await page.getByRole("textbox", { name: "Message" }).fill("half a thought");
      await chatMenu(page).click();
      await chatRow(page, "files").click();
      await expect(sheet(page)).toBeVisible();
      const box = (await sheet(page).boundingBox())!;
      expect(box.width).toBe(width);
      await expect(sheet(page).getByRole("tablist", { name: "Chat panel" }).getByRole("tab")).toHaveCount(3);
      await sheet(page).getByRole("tab", { name: "About" }).click();
      await expect(sheet(page)).toContainText("This chat");
      await sheet(page).getByRole("button", { name: "Close" }).click();
      await expect(sheet(page)).toHaveCount(0);
      await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("half a thought");
    });
  });
}

test.describe("an iPad in portrait", () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test("is a side sheet from the focus head, and doesn't come back open by itself", async ({ page }) => {
    await open(page);
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    await showPanel(page).click();
    // From the right edge, once it has slid in.
    await expect.poll(async () => Math.round((await sheet(page).boundingBox())!.x + (await sheet(page).boundingBox())!.width)).toBe(820);
    expect((await sheet(page).boundingBox())!.width).toBeLessThan(820);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });

  test("turned sideways, the sheet goes and the panel stands beside the chat as it was kept", async ({ page }) => {
    await open(page);
    await showPanel(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(sheet(page)).toHaveCount(0);
    // Kept hidden beside the chat (TH.5: no rail), with the title row's toggle to bring it back.
    await expect(panel(page)).toHaveCount(0);
    await expect(showPanel(page)).toBeVisible();
  });
});

for (const theme of ["light", "dark"] as const) {
  test.describe(`axe, ${theme}`, () => {
    test.describe("laptop", () => {
      test.use({ viewport: { width: 1440, height: 900 } });
      const tasks = [taskOf(1, { state: "needs_you", waiting: question("Can I install vitest?"), updatedAt: NOW }), taskOf(2, { state: "needs_you", waiting: question("And jsdom?"), updatedAt: LATER }), taskOf(3, { state: "working", progress: { step: 1, of: 2 } }), taskOf(4, { state: "done" })];
      for (const name of ["Files", "Artifacts", "About"]) {
        test(`open on ${name}`, async ({ page }) => {
          await open(page, { path: `/c/${FIRST}`, theme, kept: { state: "open", tab: name.toLowerCase() }, has: { tasks, docs: [plan] } });
          await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
          await expectNoBlockingViolations(page);
        });
      }
      test("hidden, with the title row's toggle", async ({ page }) => {
        await open(page, { theme, kept: { state: "hidden" } });
        await expect(showPanel(page)).toBeVisible();
        await expectNoBlockingViolations(page);
      });
    });

    test.describe("phone", () => {
      test.use({ viewport: { width: 390, height: 844 } });
      for (const name of ["Files", "Artifacts", "About"]) {
        test(`the sheet on ${name}`, async ({ page }) => {
          await open(page, { theme, has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 } }), taskOf(4, { state: "done", resolution: "applied" })], docs: [plan] } });
          await chatMenu(page).click();
          await chatRow(page, name.toLowerCase()).click();
          await expect(sheet(page).getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
          // The Chat sheet fades out as the panel comes in: axe reads its half-faded words as low contrast.
          await expect(page.locator("[data-chat-sheet]")).toHaveCount(0);
          await expectNoBlockingViolations(page);
        });
      }
      test("the Chat sheet", async ({ page }) => {
        await open(page, { path: `/c/${SECOND}`, theme });
        await chatMenu(page).click();
        await expect(chatSheet(page)).toBeVisible();
        await expectNoBlockingViolations(page);
      });
      test("a thread's rows and its tab bar", async ({ page }) => {
        await open(page, { theme, has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 } })] } });
        await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline instanceof DocumentTimeline).map((a) => a.finished.catch(() => {}))));
        await expectNoBlockingViolations(page);
      });
    });
  });
}

/**
 * What a chat has made, in its panel: its tasks and its canvases. Moved in by F4 and kept, for the
 * tabs that now hold them.
 */
test.describe("this chat's tasks and canvases", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const editor = (page: Page) => page.locator(".bn-editor");
  const inline = (page: Page) => page.getByRole("group", { name: "Messages" }).getByRole("list", { name: "Tasks in this chat" });

  test("each task sits among the messages where it was made, live while it runs", async ({ page }) => {
    await open(page, { has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 }, elapsedMs: 12_000, createdAt: new Date(30_000).toISOString() })] } });
    const messages = page.getByRole("group", { name: "Messages" });
    await expect(inline(page).locator('[data-task][data-state="working"]')).toContainText("Running");
    // After the person's message (at 0) and before the reply (at 60 s).
    const y = async (text: string) => (await messages.getByText(text).first().boundingBox())!.y;
    const row = (await inline(page).boundingBox())!.y;
    expect(row).toBeGreaterThan(await y("user text"));
    expect(row).toBeLessThan(await y("Here's a page."));
    // It opens beside the chat (U-10).
    await inline(page).getByRole("link", { name: "Task 2" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=task:aaaaaaaa-aaaa-4aaa-8aaa-000000000002$`));
  });

  test("a task opened beside the chat: focus on its title, Close and Back are the chat, and the sidebar still folds", async ({ page }) => {
    await open(page, { kept: { state: "open" }, has: { tasks: [taskOf(1, { state: "done", stepsDone: 1, elapsedMs: 65_000, outcome: "Changes rejected.", resolution: "rejected" })] } });
    const row = inline(page).getByRole("link", { name: "Task 1" });
    await row.focus();
    await row.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=task:aaaaaaaa-aaaa-4aaa-8aaa-000000000001$`));
    const pane = besidePane(page, "Task 1");
    await expect(pane).toContainText("Task · Done");
    await expect(pane.getByRole("heading", { name: "Task 1" }).first()).toBeFocused();
    await expect(panel(page)).toHaveCount(0);
    // Folding the sidebar never loses what's open (Warpcore 12).
    const places = page.getByRole("navigation", { name: "Places", exact: true });
    await page.keyboard.press("ControlOrMeta+Backslash");
    await expect(places).toHaveAttribute("data-state", "rail");
    await expect(pane).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Backslash");
    await pane.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await expect(panel(page)).toHaveAttribute("data-state", "open");

    await inline(page).getByRole("link", { name: "Task 1" }).click();
    await expect(pane).toBeVisible();
    await page.goBack();
    await besidePaneGone(page);
    await inline(page).getByRole("link", { name: "Task 1" }).click();
    await pane.getByRole("button", { name: "Open in Tasks" }).click();
    await expect(page).toHaveURL(/\/tasks\/aaaaaaaa-aaaa-4aaa-8aaa-000000000001$/);
  });

  test("New canvas and New note make one in this chat at once and open it", async ({ page }) => {
    const state = await open(page, { kept: { state: "open", tab: "artifacts" } });
    await body(page).getByRole("button", { name: "New canvas" }).click();
    // Beside the chat (U-10).
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=canvas:55555555-5555-4555-8555-555555555555$`));
    await expect(besidePane(page, "Untitled canvas")).toContainText("Canvas · edited");
    await expect(editor(page)).toBeVisible();
    await page.goBack();
    await expect(tab(page, "Artifacts")).toHaveText("Artifacts");
    await expect(body(page).getByRole("list", { name: "Artifacts" })).toContainText("Untitled canvas");
    await body(page).getByRole("button", { name: "New note" }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=note:55555555-5555-4555-8555-555555555555$`));
    expect(state.madeDocs).toEqual([
      { sessionId: FIRST, title: "Untitled canvas", kind: "canvas" },
      { sessionId: FIRST, title: "Untitled note", kind: "note" },
    ]);
  });

  test("a row opens what it names beside the chat, newest first: a canvas, a page; Close gives focus back to it", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "artifacts" }, has: { docs: [plan] } });
    await expect(body(page).getByRole("list", { name: "Artifacts" }).getByRole("listitem")).toHaveText([/^Flow/, /^The plan/]);
    await body(page).getByRole("link", { name: /The plan/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=canvas:${DOC}$`));
    const doc = besidePane(page, "The plan");
    await expect(doc.getByRole("heading", { name: "The plan" }).first()).toBeFocused();
    await expect(editor(page)).toBeVisible();
    await doc.getByRole("button", { name: "Close" }).first().click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
    await expect(body(page).getByRole("link", { name: /The plan/ })).toBeFocused();

    await body(page).getByRole("button", { name: /Flow/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}\\?beside=page:2\\.1$`));
    await expect(besidePane(page, "Flow").getByRole("radio", { name: "Page" })).toBeChecked();
  });

  test("a canvas beside one chat closes when the chat changes, and a reload keeps it open", async ({ page }) => {
    await open(page, { path: `/c/${FIRST}?beside=canvas:${DOC}`, has: { docs: [plan] } });
    await expect(besidePane(page, "The plan")).toBeVisible();
    await expect(editor(page)).toBeVisible();
    await page.reload();
    await expect(besidePane(page, "The plan")).toBeVisible();
    // Another chat: the pane belonged to the first.
    await page.evaluate((id) => {
      history.pushState({ pushed: 1 }, "", `/c/${id}`);
      dispatchEvent(new PopStateEvent("popstate"));
    }, SECOND);
    await expect(page).toHaveURL(new RegExp(`/c/${SECOND}$`));
    await besidePaneGone(page);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  });

  test("what isn't there any more says so, with Close", async ({ page }) => {
    await open(page, { path: `/c/${FIRST}?beside=note:66666666-6666-4666-8666-666666666666` });
    const gone = besidePane(page, "Doc");
    await expect(gone).toContainText("This isn't here any more.");
    await gone.getByRole("button", { name: "Close" }).last().click();
    await expect(page).toHaveURL(new RegExp(`/c/${FIRST}$`));
  });

  test("axe: a task and a doc beside the chat", async ({ page }) => {
    await open(page, { path: `/c/${FIRST}?beside=task:aaaaaaaa-aaaa-4aaa-8aaa-000000000004`, has: { docs: [plan], tasks: [taskOf(4, { state: "done", resolution: "applied" })] } });
    await expect(besidePane(page, "Task 4")).toContainText("Task · Done");
    await expectNoBlockingViolations(page);
    await page.goto(`/c/${FIRST}?beside=canvas:${DOC}`);
    await expect(editor(page)).toBeVisible();
    await expectNoBlockingViolations(page);
  });

  test("a note opened from the tab adds its text to this chat's message box, unsent", async ({ page }) => {
    await open(page, { kept: { state: "open", tab: "artifacts" }, has: { docs: [{ ...plan, id: "66666666-6666-4666-8666-666666666666", title: "A reminder", kind: "note" }] } });
    await body(page).getByRole("link", { name: /A reminder/ }).click();
    await expect(editor(page)).toBeVisible();
    await editor(page).click();
    await page.keyboard.type("Remember the fold");
    // Add to message is in the note's own menu (lane C, C3), and says so in a toast.
    await page.getByRole("button", { name: "Note actions" }).click();
    await page.getByRole("menuitem", { name: "Add to message" }).click();
    await expect(page.getByText("Added to your message, not sent")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue(/Remember the fold/);
  });
});

/**
 * The phone's way into a chat's context and to other chats (Warpcore U-07, chat workspace M1 and M2):
 * the head opens the Chat sheet, whose rows open the panel on each tab; the context strip opens it too.
 */
test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the head is the Chat menu: who answers, this chat's tabs with no counts, then the other chats", async ({ page }) => {
    await open(page, { has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 } }), taskOf(3, { state: "planned" })], docs: [plan] } });
    // One top row: the title is the menu, and the sheet says who answers.
    // The title, then the project tag after it (page review, a chat on a phone).
    await expect(page.locator("[data-chat-head] [data-slot=page-head-switcher]")).toHaveText("On the desktop");
    await expect(chatMenu(page)).toHaveAccessibleName("On the desktop, Chat menu");
    await chatMenu(page).click();
    const menu = chatSheet(page);
    await expect(menu).toHaveAccessibleName("On the desktop");
    const here = menu.getByRole("list", { name: "This chat" });
    await expect(here.getByRole("listitem")).toHaveCount(4);
    await expect(here.locator('[data-row="who-answers"]')).toContainText("Auto");
    for (const row of ["files", "artifacts", "about"]) await expect(here.locator(`[data-row="${row}"]`)).not.toContainText(/\d/);
    const chats = menu.getByRole("list", { name: "Chats" });
    await expect(chats.getByRole("link", { name: /In the cloud/ })).toBeVisible();
    await expect(chats.getByRole("link", { name: /On the desktop/ })).toHaveCount(0);
    // Model is the picker, in its sheet.
    await chatRow(page, "who-answers").click();
    const picker = page.getByRole("dialog", { name: "Model" });
    await picker.getByRole("button", { name: /Coding/ }).click();
    await expect(picker).toHaveCount(0);
    await expect(chatMenu(page)).toBeFocused();
    // Another chat, from the sheet.
    await chatMenu(page).click();
    await chats.getByRole("link", { name: /In the cloud/ }).click();
    await expect(page).toHaveURL(new RegExp(`/c/${SECOND}$`));
    await expect(chatSheet(page)).toHaveCount(0);
    // All chats: the list.
    await chatMenu(page).click();
    await chatSheet(page).getByRole("link", { name: "All chats" }).click();
    // All chats: the list, as the pushed /chats screen (Warpcore U-06).
    await expect(page).toHaveURL("/chats");
    await expect(page.getByRole("region", { name: "Chats" }).getByRole("navigation", { name: "Chats" })).toBeVisible();
  });

  test("the Chat sheet reaches every tab of the panel, whatever strip shows", async ({ page }) => {
    // A task waiting on the person: no yellow strip (page review, shared fix 10); the Home tab carries its mark.
    // A proposal, not a question: lane A's question opens its own sheet on a phone, over the panel, at a
    // time of its own, which made this test flaky (B5's hand-off).
    await open(page, { has: { tasks: [taskOf(3, { state: "needs_you", waiting: proposal([{ path: "a.ts", change: "added" }]) })] } });
    await expect(page.locator('[data-slot="accessory"][data-tone="needs-you"]')).toHaveCount(0);
    for (const name of ["Files", "Artifacts", "About"]) {
      await chatMenu(page).click();
      await chatRow(page, name.toLowerCase()).click();
      await expect(chatSheet(page)).toHaveCount(0);
      await expect(sheet(page).getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
      await expect(sheet(page).getByRole("heading", { name, exact: true })).toBeVisible();
      await sheet(page).getByRole("button", { name: "Close" }).click();
      await expect(sheet(page)).toHaveCount(0);
    }
  });

  test("a thread: Back and Chat details on top, the composer over the tab bar at the foot", async ({ page }) => {
    await open(page, { has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 }, title: "Full test suite" }), taskOf(1, { state: "done" })] } });
    const top = page.locator('[data-slot="app-frame-top-row"]');
    await expect(top.getByRole("button", { name: /^Back to (Chats|the project)$/ })).toBeVisible();
    // As Claude's phone app (Sean, 2026-11-27): the composer stands just above the tab bar.
    await expect(strip(page)).toHaveCount(0);
    const tabs = (await page.getByRole("navigation", { name: "Sections" }).boundingBox())!;
    const composer = (await page.getByRole("textbox", { name: "Message" }).boundingBox())!;
    expect(composer.y + composer.height).toBeLessThanOrEqual(tabs.y);
    // Decision 4: the info button lists the panes; one opens full screen.
    await top.getByRole("button", { name: "Chat details" }).click();
    const panes = page.getByRole("list", { name: "Panes" });
    await expect(panes.getByRole("listitem").first()).toBeVisible();
    await panes.getByRole("button", { name: /^About/ }).click();
    await expect(sheet(page).getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
    const box = (await sheet(page).boundingBox())!;
    expect(box.height).toBeGreaterThan(page.viewportSize()!.height * 0.9);
  });

  test("the tab bar under the composer goes to a section", async ({ page }) => {
    await open(page);
    await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: /^Home/ }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe("on a phone on its side", () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test("the context strip still says what's running, and opens the panel", async ({ page }) => {
    await open(page, { has: { tasks: [taskOf(2, { state: "working", progress: { step: 1, of: 2 }, title: "Full test suite" })] } });
    await expect(strip(page)).toContainText("1 working");
    await strip(page).getByRole("button").first().click();
    await expect(sheet(page).getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
  });
});
