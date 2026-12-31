import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Accounts canvas, "It checks first, and asks for everything missing at once", against a fake API. */
const ID = "11111111-1111-4111-8111-111111111111";
const GARDEN = "44444444-4444-4444-8444-444444444444";
const NOTION = "https://mcp.notion.com/mcp";
const SENTRY = "https://mcp.sentry.dev/mcp";
const NOW = "2026-12-23T10:00:00.000Z";
const LATER = "2026-12-24T10:00:00.000Z";
const message = (seq: number, role: string, content: string, more: object = {}) => ({ id: `33333333-3333-4333-8333-00000000000${seq}`, sessionId: ID, seq, role, content, status: "complete", toolCalls: null, toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW, ...more });
const account = (more: object = {}) => ({ id: "55555555-5555-4555-8555-555555555555", name: "Notion", url: NOTION, account: "ana@example.com", usedBy: "agents", kind: null, onlyProject: null, listed: true, enabled: true, state: "connected", rules: { read: "always", change: "ask", delete: "never" }, abilities: [], addedAt: NOW, changedAt: NOW, ...more });
const extra = account({ id: "66666666-6666-4666-8666-666666666666", account: "acme@example.com", usedBy: "you", addedAt: LATER, changedAt: LATER });
const out = account({ state: "needs_signin" });
const signedOut = { app: NOTION, name: "Notion", why: "The plan is there", account: { id: out.id, name: "ana@example.com" }, had: [out.id] };
const errors = { app: SENTRY, name: "Sentry", why: "The crash is reported there", had: [] };
const another = { app: NOTION, name: "Notion", why: "None of your accounts can open the Acme workspace", had: [out.id] };
type Choice = { app: string; place: { in: string; id?: string }; account?: string | null };

async function open(page: Page, needs: object[], apps: ReturnType<typeof account>[], { project = null as string | null, choices = [] as Choice[], here = true, at = "" } = {}) {
  const call = { id: "c1", name: "ask_to_connect", arguments: JSON.stringify({ needs, project, thread: true }) };
  const said = [message(1, "user", "Fix the menu, and close its issue."), message(2, "assistant", "I know where the menu goes wrong.", { toolCalls: [call] })];
  const session = { id: ID, title: "Shop menu", projectTag: null, projectId: project, partition: "personal", lastSeq: 2, createdAt: NOW, updatedAt: NOW, integrations: null, added: [] as object[] };
  const world = { apps, choices, answers: [] as unknown[], changes: [] as unknown[], sent: [] as { method: string; path: string; body: unknown }[] };
  await page.route(/mcp\.(notion\.com|sentry\.dev)/, (r) => r.abort("aborted"));
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const method = r.request().method();
    const body = r.request().postDataJSON() as Record<string, unknown> | null;
    const json = (it: unknown, code = 200) => r.fulfill({ status: code, json: it });
    if (path === "/me") return json({ identity: { email: here ? "you@this-computer.local" : "viewer@example.com", sub: "u1" } });
    if (path === "/aliases") return json({ aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/sessions") return json({ sessions: [session] });
    if (path === "/projects") return json({ projects: [{ id: GARDEN, name: "Garden", folder: "garden", partition: "personal", archived: false, unsorted: false, createdAt: NOW, updatedAt: NOW }] });
    if (path === `/sessions/${ID}`) {
      if (method === "PATCH") {
        world.changes.push(body);
        session.added = [{ ...(body as { add: object }).add, by: "you", out: false }];
      }
      return json({ session });
    }
    if (path === `/sessions/${ID}/messages`) return json({ messages: said });
    if (path === `/sessions/${ID}/replies/active`) return json({ reply: null });
    if (path === `/sessions/${ID}/answers`) {
      world.answers.push(body);
      const answer = message(3, "user", (body as { choice: string }).choice, { answered: { callId: "c1", question: "Connect?", how: "chose" } });
      said.push(answer);
      return json({ message: answer, reply: null }, 201);
    }
    if (!path.startsWith("/connectors/apps")) return json({ error: { code: "not_found", message: "No such route." } }, 404);
    const rest = path.replace("/connectors/apps", "");
    if (method !== "GET") world.sent.push({ method, path: rest, body });
    if (rest === "/choices") {
      const next = body as Choice | null;
      if (method === "PUT") world.choices = [...world.choices.filter((it) => JSON.stringify(it.place) !== JSON.stringify(next!.place)), ...(next!.account === undefined ? [] : [next!])];
      return json({ choices: world.choices });
    }
    if (method === "GET") return json({ available: true, apps: world.apps });
    if (method === "POST") return json({ signIn: "https://mcp.notion.com/authorize?state=x" });
    return json({ app: Object.assign(world.apps.find((it) => rest === `/${it.id}`)!, body) });
  });
  await page.goto(`/c/${ID}${at}`);
  await expect(page.getByText("I know where the menu goes wrong.")).toBeVisible();
  return world;
}

for (const [name, viewport] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]] as const)
  test.describe(name, () => {
    test.use({ viewport });

    test("asks for everything missing at once, and goes on once it's all there", async ({ page }) => {
      const world = await open(page, [signedOut, errors], [{ ...out }]);
      const card = page.getByRole("group", { name: "Two connections are missing for this" });
      await expect(card.getByRole("button")).toHaveText(["Reconnect", "Connect", "Start with what it can reach", "Not now"]);
      await clean(page);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/connect-${name}.png` });
      await card.getByRole("button", { name: "Reconnect: Notion" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      world.apps = [account({ changedAt: LATER })];
      await expect(card.getByText("Connected", { exact: true })).toBeVisible({ timeout: 10_000 });
      expect(world.answers).toEqual([]);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await card.getByRole("button", { name: "Connect: Sentry" }).click();
      world.apps = [...world.apps, account({ id: extra.id, name: "Sentry", url: SENTRY, addedAt: LATER, changedAt: LATER })];
      await expect.poll(() => world.answers, { timeout: 10_000 }).toEqual([{ callId: "c1", choice: "Connected" }]);
      await expect(page.getByText("Connected", { exact: true })).toBeVisible();
      expect(world.sent).toEqual([
        { method: "POST", path: `/${out.id}/sign-in`, body: { chat: ID } },
        { method: "POST", path: "", body: { url: SENTRY, another: true, chat: ID } },
      ]);
    });
  });

test("one more account: this chat uses it, and its project may", async ({ page }) => {
  const world = await open(page, [another], [account()], { project: GARDEN });
  const card = page.getByRole("group", { name: "Add another Notion account?" });
  await expect(card.getByText("None of your accounts can open the Acme workspace")).toBeVisible();
  await card.getByRole("button", { name: "Add account" }).click();
  world.apps = [account(), { ...extra }];
  const add = page.getByRole("dialog", { name: "Add acme@example.com?" });
  await expect(add).toBeVisible({ timeout: 10_000 });
  expect(world.answers).toEqual([]);
  await clean(page);
  await add.getByRole("button", { name: "Add account" }).click();
  await expect.poll(() => world.answers).toEqual([{ callId: "c1", choice: "Connected" }]);
  expect(world.sent.slice(1)).toEqual([
    { method: "PATCH", path: `/${extra.id}`, body: { usedBy: "agents", onlyProject: GARDEN } },
    { method: "PUT", path: "/choices", body: { app: NOTION, place: { in: "chat", id: ID }, account: extra.id } },
  ]);
});

test("on a server, the sign-in comes back to the chat", async ({ page }) => {
  const world = await open(page, [another], [account(), { ...extra }], { here: false, at: `?account=${extra.id}` });
  const add = page.getByRole("dialog", { name: "Add acme@example.com?" });
  await expect(add).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/c/${ID}$`));
  await add.getByRole("button", { name: "Add account" }).click();
  await expect.poll(() => world.answers).toHaveLength(1);
});

test("one the project leaves out is only used here", async ({ page }) => {
  const world = await open(page, [{ ...another, had: [], why: "The plan is there" }], [account()], { project: GARDEN, choices: [{ app: NOTION, place: { in: "project", id: GARDEN }, account: null }] });
  await page.getByRole("button", { name: "Use it here" }).click();
  await expect.poll(() => world.answers).toEqual([{ callId: "c1", choice: "Connected" }]);
  expect(world.sent).toEqual([{ method: "PUT", path: "/choices", body: { app: NOTION, place: { in: "project", id: GARDEN } } }]);
});

for (const [press, answer] of [["Use it", { sent: [{ method: "PUT", path: "/choices", body: { app: NOTION, place: { in: "project", id: GARDEN } } }], changes: [] }], ["Only in this thread", { sent: [], changes: [{ add: { kind: "app", id: NOTION, name: "Notion" } }] }]] as const)
  test(`asks to use what the project doesn't have: ${press}`, async ({ page }) => {
    const world = await open(page, [{ ...another, had: [], why: "The launch plan is there", outOf: "Garden" }], [account()], { project: GARDEN, choices: [{ app: NOTION, place: { in: "project", id: GARDEN }, account: null }] });
    await expect(page.getByText("Use Notion in Garden?")).toBeVisible();
    await expect(page.locator("[data-question]").getByRole("button")).toHaveText(["Use it", "Only in this thread", "Not now"]);
    await clean(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ask.png` });
    await page.getByRole("button", { name: press, exact: true }).click();
    await expect.poll(() => world.answers).toEqual([{ callId: "c1", choice: press }]);
    expect({ sent: world.sent, changes: world.changes }).toEqual(answer);
  });

test("goes on without them, or not now", async ({ page }) => {
  const world = await open(page, [signedOut, errors], [{ ...out }]);
  await page.getByRole("button", { name: "Start with what it can reach" }).click();
  await expect(page.getByText("You chose Start with what it can reach")).toBeVisible();
  expect(world.answers).toEqual([{ callId: "c1", choice: "Start with what it can reach" }]);
});
