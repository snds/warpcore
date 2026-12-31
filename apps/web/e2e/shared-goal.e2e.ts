import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat } from "./support/found";

/**
 * A goal several projects share (agent roles canvas, "A goal that spans projects"): the list, its one press, and the
 * checklist. Against a stand-in for the API. Runs in CI, never on Windows.
 */
const NOW = new Date().toISOString();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const project = (id: string, name: string, icon: string, swatch: number) => ({ id, name, folder: name.toLowerCase(), icon, swatch, unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false });
const PROJECTS = [project(uuid(91), "Harbour", "folder", 8), project(uuid(92), "Parts", "book", 4), project(uuid(93), "Signals", "chat", 2), project(uuid(94), "Vault", "locked", 6)];
const named = (at: number) => ({ id: PROJECTS[at]!.id, name: PROJECTS[at]!.name });
const GOAL = uuid(70);
const TITLE = "The same date picker in every app";

async function serve(page: Page, start: { state?: string; goalAsk?: boolean } = {}) {
  const own = chat(1, "Harbour", "", { projectId: PROJECTS[0]!.id, kind: "project_chat" });
  const part = (n: number, at: number, title: string, words: string, waitsFor: string[]) => ({ id: uuid(n), project: named(at), title, words, state: "waiting", needsYou: false, waitsFor, result: null as string | null, chatId: null as string | null });
  const goal = {
    id: GOAL,
    sessionId: own.id,
    lead: named(0),
    title: TITLE,
    state: "draft",
    parts: [part(71, 1, "Design and build the date picker", "Build one date picker for a phone and a computer. Hand back its name and how to use it.", []), part(72, 0, "Use it in Automations", "Swap in the new date picker.", ["Parts"]), part(73, 2, "Use it in the weekly report that goes out on Mondays", "Swap in the new date picker.", ["Parts"])],
  };
  if (start.state) goal.state = start.state;
  const vale = { ...part(74, 3, "Use it in the vault", "Swap in the new date picker.", []), state: "offered" };
  const adding = { goalId: GOAL, title: TITLE, part: { id: vale.id, project: "Vault", words: vale.words } };
  if (start.goalAsk) goal.parts.push(vale);
  const parts = chat(3, "Parts", "", { projectId: PROJECTS[1]!.id, kind: "project_chat" });
  const presses: string[] = [];
  const message = (seq: number, role: string, content: string, toolCalls: object[] | null = null) => ({ id: uuid(100 + seq), sessionId: own.id, seq, role, content, status: "complete", toolCalls, toolCallId: null, alias: null, model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, sources: null, createdAt: NOW, threads: null });
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown, status = 200) => r.fulfill({ json: body, status });
    const { said: _said, ...plain } = own as Record<string, unknown>;
    const goalAsk = goal.state === "draft" ? { goalId: GOAL, title: TITLE, part: null } : vale.state === "offered" && start.goalAsk ? adding : null;
    const row = { ...plain, asking: goalAsk !== null, goalAsk };
    const { said: _theirs, ...other } = parts as Record<string, unknown>;
    if (path === "/goals") return json({ goals: goal.state === "working" ? [goal] : [] });
    if (path === `/sessions/${parts.id}`) return json({ session: other });
    if (path === `/sessions/${parts.id}/replies/active`) return json({ reply: null });
    if (path === `/sessions/${parts.id}/docs`) return json({ docs: [] });
    if (path === `/sessions/${parts.id}/tasks`) return json({ tasks: [], available: true });
    if (path === `/sessions/${parts.id}/messages`) return json({ messages: [{ ...message(1, "user", goal.parts[0]!.words), id: uuid(300), sessionId: parts.id, threads: [{ id: own.id, title: "Harbour", way: "from", project: "Harbour", ask: uuid(80), goal: TITLE }] }] });
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : [row, other] });
    if (path === "/projects") return json({ projects: PROJECTS });
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/tasks") return json({ tasks: [], available: true });
    if (path.startsWith(`/goals/${GOAL}/`)) {
      const press = path.slice(`/goals/${GOAL}/`.length);
      presses.push(press);
      if (press === "start") Object.assign(goal, { state: "working" }), Object.assign(goal.parts[0]!, { state: "working" });
      else if (press === "stop") goal.state = "stopped";
      else if (press.endsWith("/add")) vale.state = "working";
      else if (press.endsWith("/leave-out")) vale.state = "left_out";
      else if (press === "decline") goal.state = "declined";
      else Object.assign(goal.parts[0]!, { state: "working", result: null });
      return json({ goal });
    }
    if (path.startsWith(`/sessions/${own.id}`)) {
      const rest = path.slice(`/sessions/${own.id}`.length);
      if (!rest) return json({ session: row });
      if (rest === "/goals") return json({ goals: [goal] });
      if (rest === "/asks") return json({ asks: [] });
      if (rest.startsWith("/messages")) return json({ messages: [message(1, "user", "Harbour and Signals should use the same date picker, and it should live in Parts."), message(2, "assistant", "Three projects are part of this. I’d lead it from here.", [{ id: "c1", name: "propose_goal", arguments: JSON.stringify({ goal: GOAL, title: TITLE }) }]), ...(start.goalAsk ? [message(3, "assistant", "Vault has a date picker of its own too. It isn’t part of this goal.", [{ id: "c2", name: "add_to_goal", arguments: JSON.stringify({ goal: GOAL, part: vale.id, project: "Vault" }) }])] : [])] });
      if (rest === "/replies/active") return json({ reply: null });
      if (rest === "/docs") return json({ docs: [] });
      if (rest === "/tasks") return json({ tasks: [], available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
  return { own: own.id, parts: parts.id, goal, presses };
}

for (const [size, viewport] of [["laptop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`${size}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });

      test("starts with one press, and keeps its list up to date", async ({ page }, info) => {
        const served = await serve(page);
        const shot = (name: string) => page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/goal-${name}-${size}-${colorScheme}.png` : info.outputPath(`${name}.png`) });
        await page.goto(`/c/${served.own}`);
        const card = page.getByRole("group", { name: TITLE });
        await expect(card.getByText("Harbour leads")).toBeVisible();
        await expectNoBlockingViolations(page);
        await shot("1-draft");
        await card.getByRole("button", { name: /Design and build/ }).click();
        await expect(card.getByText("Hand back its name")).toBeVisible();
        await shot("2-open");
        await card.getByRole("button", { name: /Design and build/ }).click();

        await card.getByRole("button", { name: "Change it" }).click();
        const box = page.locator('[data-slot="composer-field"]');
        await expect(box).toHaveValue("Change the plan: ");
        await expect(box).toBeFocused();
        await box.fill("");

        await card.getByRole("button", { name: "Start it" }).click();
        await expect(card.getByText("Waiting for Parts")).toHaveCount(2);
        await expect(card.getByText("Working")).toBeVisible();
        await expectNoBlockingViolations(page);
        await shot("3-started");

        Object.assign(served.goal.parts[0]!, { state: "failed", result: "Parts has no room for it before March.", chatId: uuid(3) });
        await expect(card.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 9_000 });
        await expectNoBlockingViolations(page);
        await shot("4-failed");
        await card.getByRole("button", { name: "Try again" }).click();
        await expect(card.getByText("Working")).toBeVisible();

        served.goal.state = "working";
        Object.assign(served.goal.parts[0]!, { state: "done", result: "It’s called **DatePicker**." });
        for (const it of served.goal.parts.slice(1)) Object.assign(it, { state: "working", waitsFor: [] });
        served.goal.parts[1]!.needsYou = true;
        await expect(card.getByText("Needs you")).toBeVisible({ timeout: 9_000 });
        await shot("5-later");
        await card.getByRole("button", { name: "Stop" }).click();
        await expect(card.getByText("Stopped")).toBeVisible();
        expect(served.presses).toEqual(["start", `parts/${uuid(71)}/again`, "stop"]);
      });

      test("asks before one more project joins, shows once on Home, and says so in the other project", async ({ page }, info) => {
        const served = await serve(page, { state: "working", goalAsk: true });
        const shot = (name: string) => page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/goal-${name}-${size}-${colorScheme}.png` : info.outputPath(`${name}.png`) });
        Object.assign(served.goal.parts[0]!, { state: "done" });
        for (const it of served.goal.parts.slice(1, 3)) Object.assign(it, { state: "working", waitsFor: [] });
        await page.goto("/");
        await expect(page.getByText("Add Vault to this goal?")).toBeVisible();
        const goals = page.getByRole("region", { name: "Shared goals" });
        await expect(goals.getByText("Harbour leads")).toBeVisible();
        await expect(goals.getByText("Parts: done")).toBeAttached();
        await expectNoBlockingViolations(page);
        await shot("6-home");
        await page.goto(`/c/${served.parts}`);
        await expect(page.getByText(`Part of a shared goal: ${TITLE}`)).toBeVisible();
        await expectNoBlockingViolations(page);
        await shot("7-other-project");
        await page.goto(`/c/${served.own}`);
        const add = page.locator("[data-add-to-goal]");
        await expect(add.getByText("Add Vault to this goal?")).toBeVisible();
        await expect(page.getByRole("group", { name: TITLE }).getByText("Use it in the vault")).toHaveCount(0);
        await expectNoBlockingViolations(page);
        // It loads after its message, and the chat keeps it in view.
        await expect(add.getByRole("button", { name: "Leave it out" })).toBeInViewport({ ratio: 1 });
        await shot("8-add");
        await add.getByRole("button", { name: /^Add Vault/ }).click();
        await expect(page.getByText("Vault joined the goal")).toBeVisible();
        await expect(page.getByRole("group", { name: TITLE }).getByText("Use it in the vault")).toBeVisible({ timeout: 9_000 });
        expect(served.presses).toEqual([`parts/${uuid(74)}/add`]);
      });
    });
  }
}

test("starts from Home, once a slip could have been undone", async ({ page }) => {
  const served = await serve(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Start it" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect.poll(() => served.presses, { timeout: 9_000 }).toEqual(["decline"]);
});
