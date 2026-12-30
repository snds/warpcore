import { expectNoBlockingViolations } from "./support/axe";
import { expect, test, type Page } from "@playwright/test";
import { FIRST, NOW, open, proposal, SESSIONS, taskOf } from "./support/panel-api";

// Code mode from a project's own chat: setting it up, what can go wrong, and the ways back. VS Code itself is a
// stand-in page here; apps/api/src/local/editor holds the tests of the real one's door.

const PROJECT = "33333333-3333-4333-8333-333333333333";
const REMOTE = "https://github.com/acme/demo";
const FRAME = "http://127.0.0.1:4999/";
const SIZE = 223_948_752;
type State = "missing" | "absent" | "getting" | "no-space" | "ready";

async function project(page: Page, { state, here = true, copies = ["acme/demo"] }: { state: State; here?: boolean; copies?: readonly string[] }) {
  const world = { state, got: 0, short: 0, opens: true, asked: [] as unknown[], gets: 0 };
  await open(page, { kept: { state: "open" } });
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: here ? "you@this-computer.local" : "viewer@example.com", sub: "u1" } } }));
  const chat = { ...SESSIONS[0], title: "Demo", kind: "project_chat", projectId: PROJECT, projectTag: "Demo" };
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: [chat] } }));
  await page.route(new RegExp(`/api/sessions/${FIRST}$`), (r) => r.fulfill({ json: { session: chat } }));
  await page.route(/\/api\/projects(\?.*)?$/, (r) =>
    r.fulfill({ json: { projects: [{ id: PROJECT, name: "Demo", folder: "demo", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false, repos: [{ remote: REMOTE, baseRef: "main" }], defaultRepo: REMOTE }] } }),
  );
  await page.route("**/api/this-computer/tools/repos", (r) => r.fulfill({ json: { repos: copies.map((repo) => ({ repo, branch: "main", folder: "~/Projects/demo", kind: null })), accounts: [] } }));
  await page.route(/\/api\/this-computer\/editor(\/get|\/open)?$/, (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith("/open")) {
      world.asked.push(r.request().postDataJSON());
      return world.opens ? r.fulfill({ json: { url: FRAME } }) : r.fulfill({ status: 500, json: { error: { code: "internal", message: "No." } } });
    }
    if (path.endsWith("/get")) {
      world.gets++;
      if (world.state === "absent") world.state = "getting";
    }
    return r.fulfill({ json: { state: world.state, got: world.got, size: SIZE, short: world.short } });
  });
  await page.route(`${FRAME}**`, (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<title>VS Code</title><textarea aria-label="Editor" autofocus></textarea><script>
        parent.postMessage({ warpcore: "ready" }, "*");
        addEventListener("keydown", (e) => { if (e.code === "KeyH" && e.ctrlKey && (e.altKey || e.metaKey)) parent.postMessage({ warpcore: "chat-mode" }, "*"); });
      </script>`,
    }),
  );
  await page.goto(`/c/${FIRST}`);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  return { world, button: page.getByRole("button", { name: "Open code mode" }), mode: page.getByRole("region", { name: "Code mode" }) };
}

test("the first time, it asks, shows the download, and opens the project's repo", async ({ page }) => {
  const { world, button, mode } = await project(page, { state: "absent" });
  await button.click();
  const ask = page.getByRole("dialog", { name: "Set up code mode?" });
  await expect(ask).toContainText("about 224 MB");
  await ask.getByRole("button", { name: "Not now" }).click();
  await expect(mode).toBeHidden();
  expect(world.gets).toBe(0);

  await button.click();
  await ask.getByRole("button", { name: "Set up" }).click();
  await expect(mode.getByRole("progressbar", { name: "Getting VS Code" })).toBeVisible();
  world.got = SIZE / 2;
  await expect(mode.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  await expectNoBlockingViolations(page);

  world.state = "ready";
  await expect(page.frameLocator("iframe").getByRole("textbox", { name: "Editor" })).toBeVisible();
  expect(world.asked).toEqual([{ repo: "acme/demo", dark: false }]);
});

test("the keyboard is code mode's, and only its one key and Chat mode go back", async ({ page }) => {
  const { world, button, mode } = await project(page, { state: "ready" });
  await button.click();
  const editor = page.frameLocator("iframe").getByRole("textbox", { name: "Editor" });
  await expect(editor).toBeVisible();
  // The app behind it is out of reach.
  await expect(page.getByRole("button", { name: "Full screen" })).toHaveCount(0);

  // From the bar too, the app's own shortcuts wait.
  await mode.getByRole("button", { name: "Chat mode" }).focus();
  for (const key of ["/", "Control+k", "Meta+k", "Escape"]) await page.keyboard.press(key);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(mode).toBeVisible();

  await editor.fill("half a thought");
  await editor.press("Control+Alt+h");
  await expect(mode).toBeHidden();
  await expect(button).toBeFocused();
  await expect(page.getByRole("button", { name: "Full screen" })).toBeVisible();

  // Opened again, it's as it was left.
  await button.click();
  await expect(editor).toHaveValue("half a thought");
  expect(world.asked).toHaveLength(1);
  await mode.getByRole("button", { name: "Chat mode" }).click();
  await expect(mode).toBeHidden();
});

test("too little space and a failed start each say so, and Try again carries on", async ({ page }) => {
  const { world, button, mode } = await project(page, { state: "ready" });
  world.state = "no-space";
  world.short = 1_240_000_000;
  await button.click();
  await expect(mode.getByText("Free up 1.3 GB to set up code mode")).toBeVisible();
  world.state = "ready";
  world.opens = false;
  await mode.getByRole("button", { name: "Try again" }).click();
  await expect(mode.getByText("Code mode didn't open")).toBeVisible();
  world.opens = true;
  await mode.getByRole("button", { name: "Try again" }).click();
  await expect(page.frameLocator("iframe").getByRole("textbox", { name: "Editor" })).toBeVisible();
});

test("no button where code mode can't open", async ({ page }) => {
  for (const at of [{ state: "ready", here: false }, { state: "ready", copies: [] }, { state: "missing" }] as const) {
    const { button } = await project(page, at);
    await expect(page.getByRole("button", { name: "Full screen" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(button).toHaveCount(0);
  }
});

test("a chat's own copy opens while its changes wait, and stays open while it goes on with them", async ({ page }) => {
  const asked: unknown[] = [];
  const work = taskOf(1, { state: "needs_you", waiting: proposal([{ path: "hello.txt", change: "added" }]) });
  let now = work;
  await open(page, { kept: { state: "open" } });
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "you@this-computer.local", sub: "u1" } } }));
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => r.fulfill({ json: { tasks: [now], available: true } }));
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/diff$/, (r) => r.fulfill({ json: { diff: "", earlier: null } }));
  await page.route(/\/api\/this-computer\/editor(\/open)?$/, (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: { state: "ready", got: 0, size: SIZE, short: 0 } });
    asked.push(r.request().postDataJSON());
    return r.fulfill({ json: { url: FRAME } });
  });
  await page.route(`${FRAME}**`, (r) => r.fulfill({ contentType: "text/html", body: `<title>VS Code</title><textarea aria-label="Editor"></textarea><script>parent.postMessage({ warpcore: "ready" }, "*")</script>` }));
  await page.goto(`/c/${FIRST}`);
  const button = page.getByRole("button", { name: "Open code mode" });
  await button.click();
  const mode = page.getByRole("region", { name: "Code mode" });
  await expect(mode.getByText("On the desktop")).toBeVisible();
  const editor = page.frameLocator("iframe").getByRole("textbox", { name: "Editor" });
  await editor.fill("mine");
  expect(asked).toEqual([{ task: work.id, dark: false }]);

  // It's asked for more: the window stays, with the files as they were.
  now = { ...work, state: "running", waiting: null };
  const read = page.waitForResponse(/\/api\/tasks(\?.*)?$/);
  await mode.getByRole("button", { name: "Chat mode" }).click();
  await read;
  await button.click();
  await expect(editor).toHaveValue("mine");
  expect(asked).toHaveLength(1);

  // Sent: its copy is gone, and code mode with it.
  now = { ...work, state: "done", waiting: null };
  await mode.getByRole("button", { name: "Chat mode" }).click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(button).toHaveCount(0);
});

test("the chat comes along, with its draft, and can be hidden and resized", async ({ page }) => {
  const { button, mode } = await project(page, { state: "ready" });
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Make the");
  await button.click();
  await expect(page.frameLocator("iframe").getByRole("textbox", { name: "Editor" })).toBeVisible();
  await expect(message).toHaveValue("Make the");
  await message.click();
  await message.press("End");
  await page.keyboard.type(" label darker?");
  await expect(message).toHaveValue("Make the label darker?");
  for (const key of ["Control+k", "Meta+k", "Control+,", "Control+."]) await page.keyboard.press(key);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(mode).toBeVisible();
  await expectNoBlockingViolations(page);

  const chat = page.getByRole("region", { name: "Conversation" });
  const before = (await chat.boundingBox())!;
  const line = (await page.getByRole("separator", { name: "Resize the chat" }).boundingBox())!;
  await page.mouse.move(line.x + line.width / 2, 300);
  await page.mouse.down();
  await page.mouse.move(line.x - 120, 300, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await chat.boundingBox())!.width).toBeGreaterThan(before.width + 100);

  await mode.getByRole("button", { name: "Hide chat" }).click();
  await expect(message).toBeHidden();
  await mode.getByRole("button", { name: "Show chat" }).click();
  await message.press("Control+Alt+h");
  await expect(mode).toBeHidden();
  await expect(message).toBeFocused();
  await expect(message).toHaveValue("Make the label darker?");
});

test("your own folder stays open while the chat starts work", async ({ page }) => {
  const { world, button, mode } = await project(page, { state: "ready" });
  let tasks: ReturnType<typeof taskOf>[] = [];
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => r.fulfill({ json: { tasks, available: true } }));
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/diff$/, (r) => r.fulfill({ json: { diff: "", earlier: null } }));
  await button.click();
  const editor = page.frameLocator("iframe").getByRole("textbox", { name: "Editor" });
  await editor.fill("mine");
  tasks = [taskOf(1, { state: "running" })];
  // Back in the chat, the page reads its work again.
  const read = page.waitForResponse(/\/api\/tasks(\?.*)?$/);
  await mode.getByRole("button", { name: "Chat mode" }).click();
  await read;
  await button.click();
  await expect(editor).toHaveValue("mine");
  expect(world.asked).toHaveLength(1);
});

test("a chat's copy has its changes and its comments, and what's said about a line there reaches the chat", async ({ page }) => {
  const work = taskOf(1, { state: "needs_you", asked: true, waiting: proposal([{ path: "hello.txt", change: "added" }]) });
  const place = { kind: "line", taskId: work.id, path: "hello.txt", line: 1, side: "new", code: "hi" };
  const note = { id: "66666666-6666-4666-8666-666666666666", place, body: "Friendlier?", messageId: null, resolved: false, createdAt: NOW };
  const diff = "diff --git a/hello.txt b/hello.txt\nnew file mode 100644\n--- /dev/null\n+++ b/hello.txt\n@@ -0,0 +1 @@\n+hi\n";
  await open(page, { kept: { state: "open" }, has: { me: "you@this-computer.local", tasks: [work], diffs: { [work.id]: diff }, comments: [note, { ...note, id: "66666666-6666-4666-8666-666666666667", place: { ...place, side: "old" } }] } });
  const sent: unknown[] = [];
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages$/, (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    sent.push(r.request().postDataJSON());
    return r.fulfill({ status: 500, json: { error: { code: "internal", message: "No." } } });
  });
  await page.route(/\/api\/this-computer\/editor(\/open)?$/, (r) => r.fulfill({ json: r.request().method() === "POST" ? { url: FRAME } : { state: "ready", got: 0, size: SIZE, short: 0 } }));
  // Stands in for our extension in VS Code: says what it's told, and shows what it hears.
  await page.route(`${FRAME}**`, (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<title>VS Code</title><script>
        window.heard = [];
        addEventListener("message", (e) => heard.push(e.data.said));
        window.say = (said) => parent.postMessage({ warpcore: "code", said }, "*");
        parent.postMessage({ warpcore: "ready" }, "*");
      </script>`,
    }),
  );
  await page.reload();
  await page.getByRole("button", { name: "Open code mode" }).click();
  await expect(page.locator('[data-code-mode="ready"]')).toBeVisible();
  const code = page.frames().find((it) => it.url().startsWith(FRAME))!;
  type Heard = { chat?: { diff: string; canSend: boolean; comments: { body: string; note: boolean }[] }; done?: number; ok?: boolean };
  const say = (said: object) => code.evaluate((it) => (window as unknown as { say: (it: object) => void }).say(it), said);
  const heard = () => code.evaluate(() => (window as unknown as { heard: Heard[] }).heard);
  const chat = async () => [...(await heard())].reverse().find((it) => it.chat)?.chat;
  await say({ to: "chat", did: "started" });
  await expect.poll(chat).toMatchObject({ diff, canSend: true, comments: [{ body: "Friendlier?", note: true }] });

  const line = { path: "hello.txt", line: 1, code: "hi" };
  await say({ do: "add", id: 1, ...line, body: "Keep it short", send: false });
  await expect.poll(async () => (await chat())?.comments.map((it) => it.body)).toEqual(["Friendlier?", "Keep it short"]);
  await say({ do: "resolve", id: 2, comment: note.id });
  await expect.poll(async () => (await chat())?.comments.map((it) => it.body)).toEqual(["Keep it short"]);

  // What didn't reach the chat is said, so its words stay where they were written.
  await say({ do: "add", id: 3, ...line, body: "Say hello", send: true });
  await expect.poll(async () => [...(await heard())].reverse().find((it) => it.done === 3)).toEqual({ done: 3, ok: false });
  expect(sent).toEqual([expect.objectContaining({ content: "Say hello", about: { ...line, side: "new", taskId: work.id } })]);

  // Anything else it asks for goes nowhere.
  const before = (await heard()).length;
  await say({ do: "accept", id: 4 });
  await say({ do: "add", id: 5, ...line, line: -1, body: "x", send: true });
  await say({ do: "resolve", id: 6, comment: "../../projects" });
  await say({ do: "resolve", id: 7, comment: "66666666-6666-4666-8666-666666666667" });
  await expect.poll(async () => (await heard()).some((it) => it.done === 7)).toBe(true);
  expect((await heard()).slice(before).map((it) => it.done).filter(Boolean)).toEqual([7]);
  expect(sent).toHaveLength(1);
});

test("a chat's work is sent from beside the code, as a pull request or straight to the branch", async ({ page }) => {
  const work = taskOf(1, { state: "needs_you", asked: true, repo: { remote: REMOTE, baseRef: "main" }, waiting: { ...proposal([{ path: "hello.txt", change: "added" }]), applyAs: "push" } });
  await open(page, { kept: { state: "open" }, has: { me: "you@this-computer.local", tasks: [work], diffs: { [work.id]: "" } } });
  await page.route(/\/api\/this-computer\/editor(\/open)?$/, (r) => r.fulfill({ json: r.request().method() === "POST" ? { url: FRAME } : { state: "ready", got: 0, size: SIZE, short: 0 } }));
  await page.route(`${FRAME}**`, (r) => r.fulfill({ contentType: "text/html", body: `<title>VS Code</title><script>parent.postMessage({ warpcore: "ready" }, "*");</script>` }));
  const asked: unknown[] = [];
  await page.route(/\/api\/tasks\/[0-9a-f-]{36}\/approve$/, (r) => {
    asked.push(r.request().postDataJSON());
    if (asked.length === 1) return r.fulfill({ status: 409, json: { error: { code: "conflict", message: "GitHub couldn't be reached." } } });
    return r.fulfill({ json: { task: { ...work, state: "done", waiting: null, resolution: "applied", outcome: "Opened a pull request.", resultUrl: `${REMOTE}/pull/9` } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Open code mode" }).click();
  const mode = page.getByRole("region", { name: "Code mode" });
  await mode.getByRole("button", { name: "Other ways to finish" }).click();
  await expectNoBlockingViolations(page);
  await page.getByRole("menuitem", { name: "Push to main" }).click();
  // Not sent: it says why, and stays.
  await expect(mode.getByRole("alert")).toHaveText("GitHub couldn't be reached.");
  await mode.getByRole("button", { name: "Open pull request" }).click();
  await expect(mode).toBeHidden();
  await expect(page.getByText("Opened a pull request", { exact: true })).toBeVisible();
  expect(asked).toEqual([{ leaveOut: [] }, { leaveOut: [], as: "pull_request" }]);
});

test("work in your own folder is finished your way, asked once, and kept in Settings", async ({ page }) => {
  const { button, mode } = await project(page, { state: "ready" });
  const work = { branch: "main", base: "main", changed: 0, ahead: 0, unsent: 0, pull: null as string | null };
  const asked: { how: string }[] = [];
  let refuse = true;
  await page.route(/\/api\/this-computer\/editor\/work\?/, (r) => r.fulfill({ json: work }));
  await page.route(/\/api\/this-computer\/editor\/finish$/, (r) => {
    asked.push(r.request().postDataJSON());
    if (refuse) return r.fulfill({ status: 409, json: { error: { code: "conflict", message: "Git didn't make the commit. Lint failed" } } });
    Object.assign(work, { branch: "update-a", changed: 0, ahead: 1, pull: `${REMOTE}/pull/4` });
    return r.fulfill({ json: { url: work.pull, work } });
  });
  await button.click();
  const open = mode.getByRole("button", { name: "Open pull request" });
  await expect(open).toBeDisabled();
  work.changed = 1;
  await expect(open).toBeEnabled();

  await open.click();
  const ask = page.getByRole("dialog", { name: "How do you like to finish?" });
  await expect(ask.getByRole("radio", { name: "Open pull request" })).toBeChecked();
  await expectNoBlockingViolations(page);
  await ask.getByRole("radio", { name: "Commit and push" }).click();
  await ask.getByRole("button", { name: "Always do this" }).click();
  await expect(mode.getByRole("alert")).toHaveText("Git didn't make the commit. Lint failed");
  // Their way from now on, and another just once from the arrow.
  await expect(mode.getByRole("button", { name: "Commit and push" })).toBeEnabled();
  refuse = false;
  await mode.getByRole("button", { name: "Other ways to finish" }).click();
  await page.getByRole("menuitem", { name: "Open pull request" }).click();
  await expect(mode.getByRole("link", { name: "View pull request" })).toHaveAttribute("href", `${REMOTE}/pull/4`);
  work.changed = 2;
  await expect(mode.getByRole("button", { name: "Update pull request" })).toBeEnabled();
  expect(asked).toEqual([{ repo: "acme/demo", how: "commit_push" }, { repo: "acme/demo", how: "pull_request" }]);

  await page.goto("/settings/general");
  const kept = page.getByRole("combobox", { name: "Finish with" });
  await expect(kept).toHaveValue("commit_push");
  await kept.selectOption("commit");
  await page.reload();
  await expect(kept).toHaveValue("commit");
});

test("the first time, it offers the setup from another editor, and Settings has it after", async ({ page }) => {
  const { world, button, mode } = await project(page, { state: "ready" });
  const now = {
    setups: [
      { app: "grok", usedAt: NOW, has: { settings: 57, shortcuts: 14, snippets: 0, extensions: 2 } },
      { app: "vscode", usedAt: null, has: { settings: 42, shortcuts: 8, snippets: 3, extensions: 0 } },
    ],
    adding: null as { done: number; of: number } | null,
    missing: [] as string[],
  };
  const asked: unknown[] = [];
  await page.route(/\/api\/this-computer\/editor\/setups$/, (r) => {
    if (r.request().method() === "POST") {
      asked.push(r.request().postDataJSON());
      now.adding = { done: 1, of: 2 };
    }
    return r.fulfill({ json: now });
  });
  await button.click();
  const offer = page.getByRole("dialog", { name: "Bring your setup from" });
  await expect(offer.getByRole("checkbox")).toHaveCount(3);
  await offer.getByText("VS Code").click();
  await expect(offer.getByRole("checkbox", { name: /Snippets/ })).toBeChecked();
  await offer.getByText("Grok Build").click();
  await offer.getByRole("checkbox", { name: /Shortcuts/ }).click();
  await expectNoBlockingViolations(page);
  await offer.getByRole("button", { name: "Bring over" }).click();
  await expect(page.getByRole("progressbar", { name: "Adding extensions" })).toHaveAttribute("aria-valuenow", "50");
  Object.assign(now, { adding: null, missing: ["ms-vscode-remote.remote-ssh"] });
  const left = page.getByRole("dialog", { name: "Not available here" });
  await expect(left).toContainText("ms-vscode-remote.remote-ssh");
  await left.getByRole("button", { name: "Done" }).click();
  // VS Code starts again with it, and isn't offered it twice.
  await expect.poll(() => world.asked.length).toBe(2);
  await expect(mode).toHaveAttribute("data-code-mode", "ready");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(asked).toEqual([{ app: "grok", parts: ["settings", "extensions"] }]);

  await page.goto("/settings/general");
  await page.getByRole("button", { name: "Bring over" }).click();
  await expect(offer).toBeVisible();
});
