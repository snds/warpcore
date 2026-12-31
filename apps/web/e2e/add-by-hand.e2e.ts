import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations as clean } from "./support/axe";

/** Add-by-hand canvas, "In a chat or thread", against a fake API. Client site and its things are made up. */
const ID = "11111111-1111-4111-8111-111111111111";
const SITE = "44444444-4444-4444-8444-444444444444";
const OTHER = "77777777-7777-4777-8777-777777777777";
const NOTION = "https://mcp.notion.com/mcp";
const SENTRY = "https://mcp.sentry.dev/mcp";
const LINEAR = "https://mcp.linear.app/mcp";
const NOW = "2026-12-23T10:00:00.000Z";
const message = (seq: number, role: string, content: string) => ({ id: `33333333-3333-4333-8333-00000000000${seq}`, sessionId: ID, seq, role, content, status: "complete", toolCalls: null, toolCallId: null, alias: "draft", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: NOW });
const account = (n: number, name: string, url: string, more: object = {}) => ({ id: `55555555-5555-4555-8555-55555555555${n}`, name, url, account: "ana@example.com", usedBy: "agents", kind: null, onlyProject: null, listed: true, enabled: true, state: "connected", rules: { read: "always", change: "ask", delete: "never" }, abilities: [], addedAt: NOW, changedAt: NOW, ...more });
type Added = { kind: string; id: string; name: string; by: string; out: boolean };
type Choice = { app: string; place: { in: string; id?: string }; account?: string | null };

async function open(page: Page, { added = [] as Added[], at = `/c/${ID}`, project = SITE as string | null } = {}) {
  const world = {
    session: { id: ID, title: "Spring launch page", projectTag: project && "Client site", projectId: project, partition: "personal", lastSeq: 2, createdAt: NOW, updatedAt: NOW, integrations: null, added },
    project: { id: SITE, name: "Client site", folder: "site", partition: "personal", archived: false, unsorted: false, createdAt: NOW, updatedAt: NOW, skills: ["site-copy"] },
    apps: [account(1, "Linear", LINEAR), account(2, "Notion", NOTION), account(3, "Sentry", SENTRY, { onlyProject: OTHER, state: "needs_signin" })],
    choices: [{ app: NOTION, place: { in: "project", id: SITE }, account: null }] as Choice[],
    sent: [] as { method: string; path: string; body: unknown }[],
  };
  const skills = ["accessibility-check", "design-handoff", "design-review", "site-copy"].map((name) => ({ name, about: `For ${name.replace("-", " ")}` }));
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname.replace("/api", "");
    const method = r.request().method();
    const body = r.request().postDataJSON() as Record<string, never> | null;
    const json = (it: unknown, code = 200) => r.fulfill({ status: code, json: it });
    if (method !== "GET" && !path.startsWith("/sync")) world.sent.push({ method, path, body });
    if (path === "/me") return json({ identity: { email: "you@this-computer.local", sub: "u1" } });
    if (path === "/aliases") return json({ aliases: [{ alias: "draft", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/skills") return json({ skills });
    if (path === "/projects") return json({ projects: [world.project] });
    if (path === `/projects/${SITE}` && method === "PATCH") return json({ project: Object.assign(world.project, body) });
    if (path === "/sessions" && method === "POST") return json({ session: { ...world.session, projectId: null, projectTag: null, added: [] } }, 201);
    if (path === "/sessions") return json({ sessions: [world.session] });
    if (path === `/sessions/${ID}`) {
      const { add, takeOut } = (method === "PATCH" ? body : {}) as { add?: Added; takeOut?: Added };
      const gone = add ?? takeOut;
      if (gone) world.session.added = [...world.session.added.filter((it) => it.kind !== gone.kind || it.id !== gone.id), ...(add ? [{ ...add, by: "you", out: false }] : [])];
      return json({ session: world.session });
    }
    if (path === `/sessions/${ID}/messages`) return method === "POST" ? json({ message: message(1, "user", "Draft it") }, 201) : json({ messages: [message(1, "user", "Draft the spring launch page."), message(2, "assistant", "I'm starting with the headline.")] });
    if (path === `/sessions/${ID}/replies/active`) return json({ reply: null });
    if (path === "/connectors/apps/choices") {
      const next = body as Choice | null;
      if (method === "PUT") world.choices = [...world.choices.filter((it) => it.app !== next!.app || JSON.stringify(it.place) !== JSON.stringify(next!.place)), ...(next!.account === undefined ? [] : [next!])];
      return json({ choices: world.choices });
    }
    if (path === "/connectors/apps") return json({ available: true, apps: world.apps });
    if (path.endsWith("/sign-in")) return json({ signIn: "https://mcp.sentry.dev/authorize?state=x" });
    return json({ error: { code: "not_found", message: "No such route." } }, 404);
  });
  await page.route(/mcp\.(notion\.com|sentry\.dev)/, (r) => r.abort("aborted"));
  await page.goto(at);
  if (at.startsWith("/c/")) await expect(page.getByText("I'm starting with the headline.")).toBeVisible();
  return world;
}
const shot = async (page: Page, name: string) => void (process.env.SHOTS && (await page.waitForTimeout(400), await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })));
async function list(page: Page) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByText("Tool or skill", { exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Tools and skills" })).toBeVisible();
}

for (const [name, viewport, scheme] of [["desktop", { width: 1280, height: 800 }, "light"], ["phone", { width: 390, height: 844 }, "light"], ["dark", { width: 1280, height: 800 }, "dark"]] as const)
  test.describe(name, () => {
    test.use({ viewport, colorScheme: scheme });

    test("puts an app in a chat, then gives it to the whole project", async ({ page }) => {
      const world = await open(page);
      await list(page);
      const here = page.getByRole("group", { name: "In Client site" });
      await expect(here.getByRole("option")).toHaveText(["Linear", "site-copy"]);
      await expect(page.getByRole("group", { name: "Not in this project yet" }).getByRole("option")).toHaveText(["Notion", "SentrySigned out", "accessibility-check", "design-handoff", "design-review"]);
      await clean(page);
      await shot(page, `list-${name}`);
      await page.getByRole("option", { name: "Notion" }).click();
      await expect(page.getByRole("button", { name: "Take out Notion" })).toBeVisible();
      await expect(page.getByText("Notion is in this chat")).toBeVisible();
      await clean(page);
      await shot(page, `added-${name}`);
      await page.getByRole("button", { name: "Add to Client site" }).click();
      await expect(page.getByText("Notion is in this chat")).toHaveCount(0);
      expect(world.sent).toEqual([
        { method: "PATCH", path: `/sessions/${ID}`, body: { add: { kind: "app", id: NOTION, name: "Notion" } } },
        { method: "PUT", path: "/connectors/apps/choices", body: { app: NOTION, place: { in: "project", id: SITE } } },
      ]);
    });

    test("finds a skill by typing, and says when nothing is called that", async ({ page }) => {
      const world = await open(page);
      await list(page);
      const search = page.getByRole("combobox", { name: "Tools and skills" });
      await search.fill("airtable");
      await expect(page.getByText("Nothing here called airtable")).toBeVisible();
      await expect(page.getByRole("option")).toHaveText(["Find airtable in Connectors"]);
      await shot(page, `none-${name}`);
      await search.fill("design rev");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("button", { name: "Take out design-review" })).toBeVisible();
      await page.getByRole("button", { name: "Add to Client site" }).click();
      await expect.poll(() => world.project.skills).toEqual(["site-copy", "design-review"]);
    });

    test("lists several, and takes one out", async ({ page }) => {
      const world = await open(page, { added: [{ kind: "app", id: NOTION, name: "Notion", by: "you", out: false }, { kind: "skill", id: "design-review", name: "design-review", by: "agent", out: false }] });
      await page.getByRole("button", { name: "2 added: Notion, design-review" }).click();
      const items = page.getByRole("list", { name: "In this chat" });
      await expect(items.getByText("You added it")).toBeVisible();
      await expect(items.getByText("The agent found it")).toBeVisible();
      await clean(page);
      await shot(page, `several-${name}`);
      await items.getByRole("button", { name: "Take out Notion" }).click();
      await expect(page.getByRole("button", { name: "Take out design-review" })).toBeVisible();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect.poll(() => world.sent.map((it) => it.body)).toEqual([{ takeOut: { kind: "app", id: NOTION } }, { add: { kind: "app", id: NOTION, name: "Notion" } }]);
    });

    test("signs in to one that's signed out, or leaves it", async ({ page }) => {
      const world = await open(page);
      await list(page);
      await page.getByRole("option", { name: "Sentry" }).click();
      const ask = page.locator("[data-added-note]");
      await expect(ask.getByText("Sentry is signed out")).toBeVisible();
      await expect(ask.getByRole("button")).toHaveText(["Reconnect", "Not now"]);
      await shot(page, `signed-out-${name}`);
      await ask.getByRole("button", { name: "Not now" }).click();
      await expect(ask).toHaveCount(0);
      expect(world.session.added).toEqual([]);
    });
  });

test("a new chat keeps what was added until its first message", async ({ page }) => {
  const world = await open(page, { at: "/new", project: null });
  await list(page);
  await expect(page.getByRole("group", { name: "In all your chats" }).getByRole("option")).toHaveText(["Linear", "Notion"]);
  await page.getByRole("option", { name: "design-review" }).click();
  await expect(page.getByRole("button", { name: "Take out design-review" })).toBeVisible();
  expect(world.sent).toEqual([]);
  await page.getByRole("textbox").fill("Draft it");
  await page.keyboard.press("Enter");
  await expect.poll(() => world.sent.map((it) => it.body)).toContainEqual({ add: { kind: "skill", id: "design-review", name: "design-review" } });
});
