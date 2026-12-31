import { expect, test, type Page } from "@playwright/test";
import { expectNoBlockingViolations } from "./support/axe";
import { chat } from "./support/found";

/**
 * A project's factory (agent roles canvas, "Making and running a factory"): the steps to keep, a run with its stop for
 * the person, and the same stop on Home. Against a stand-in for the API. Runs in CI, never on Windows.
 */
const NOW = new Date().toISOString();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PROJECT = { id: uuid(91), name: "Harbour", folder: "harbour", icon: "folder", swatch: 8, unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false };
const FACTORY = uuid(70);
const RUN = uuid(60);
const STEPS = [
  { id: uuid(71), who: "design", title: "Design the screen", words: "Draw it with the project’s own parts. Show two or three ways when there’s a real choice." },
  { id: uuid(72), who: "you", title: "Choose the design", words: "" },
  { id: uuid(73), who: "front_end", title: "Build the screen", words: "Build the design they chose, for a phone and a computer." },
  { id: uuid(74), who: "checker", title: "Check the whole result", words: "Try it on a phone and a computer." },
];

async function serve(page: Page, at: "draft" | "choose" | "not_passed" | "several") {
  const own = chat(1, "Harbour", "", { projectId: PROJECT.id, kind: "project_chat" });
  const { said: _said, ...plain } = own as Record<string, unknown>;
  const factory = { id: FACTORY, projectId: PROJECT.id, name: "New screen", state: at === "draft" ? "draft" : "kept", steps: STEPS };
  const stepAs = (n: number, state: string, more: object = {}) => ({ ...STEPS[n]!, state, asks: false, choices: [], result: null as string | null, threadId: null, ...more });
  const drawn = stepAs(0, "done", { result: "Two ways to show an export.\n\nChoices: List | Cards", threadId: uuid(3) });
  const run = { id: RUN, factoryId: FACTORY, sessionId: own.id, name: "New screen", subject: "Export", state: "working", steps: at === "choose" || at === "several" ? [drawn, stepAs(1, "needs_you", { choices: ["List", "Cards"] }), stepAs(2, "waiting"), stepAs(3, "waiting")] : [drawn, stepAs(1, "done", { result: "List" }), stepAs(2, "done", { result: "Built.", threadId: uuid(4) }), stepAs(3, "not_passed", { result: "The Export button does nothing on a phone." })] };
  const others = [
    { ...run, id: uuid(61), subject: "Shared links", state: "working", steps: [stepAs(0, "working", { threadId: uuid(5) }), stepAs(1, "waiting"), stepAs(2, "waiting"), stepAs(3, "waiting")] },
    { ...run, id: uuid(62), subject: "Trash", state: "waiting", steps: [0, 1, 2, 3].map((n) => stepAs(n, "waiting")) },
  ];
  const presses: [string, unknown][] = [];
  const factoryAsk = () => {
    if (factory.state === "draft") return { id: FACTORY, factory: "New screen", run: null };
    const step = run.steps.find((it) => it.state === "needs_you" || it.state === "not_passed");
    return step ? { id: FACTORY, factory: "New screen", run: { id: RUN, step: step.id, title: step.title, subject: "Export", choices: step.choices, found: step.state === "not_passed" ? step.result : null } } : null;
  };
  const message = (seq: number, role: string, content: string, toolCalls: object[] | null = null) => ({ id: uuid(100 + seq), sessionId: own.id, seq, role, content, status: "complete", toolCalls, toolCallId: null, alias: null, model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, sources: null, createdAt: NOW, threads: null });
  const messages =
    at === "draft"
      ? [message(1, "user", "Make a factory for new screens. I want to pick the design before it’s built."), message(2, "assistant", "Here’s how each one would go.", [{ id: "c1", name: "make_factory", arguments: JSON.stringify({ factory: FACTORY, name: "New screen" }) }])]
      : at === "several"
        ? [message(1, "user", "Make screens for Export, Shared links, and Trash."), message(2, "assistant", "I’m making all three with New screen.", [{ id: "c3", name: "run_factory", arguments: JSON.stringify({ run: [RUN, uuid(61), uuid(62)].join(","), name: "New screen" }) }])]
        : [message(1, "user", "Make a screen for Export."), message(2, "assistant", "I’m making it with New screen.", [{ id: "c2", name: "run_factory", arguments: JSON.stringify({ run: RUN, name: "New screen" }) }]), message(3, "assistant", at === "choose" ? "There are two designs. The list shows more at once, and the cards show a preview." : "The screen is built, but its button does nothing on a phone.")];
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/**", async (r) => {
    const url = new URL(r.request().url());
    const path = url.pathname.replace(/^\/api/, "");
    const json = (body: unknown, status = 200) => r.fulfill({ json: body, status });
    const row = { ...plain, asking: factoryAsk() !== null, factoryAsk: factoryAsk() };
    if (path === "/me") return json({ identity: { email: "dana@example.com", sub: "u1" } });
    if (path === "/sessions") return json({ sessions: url.searchParams.get("archived") === "true" ? [] : [row] });
    if (path === "/projects") return json({ projects: [PROJECT] });
    if (path === "/goals") return json({ goals: [] });
    if (path === "/aliases") return json({ aliases: [{ alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" }] });
    if (path === "/spend") return json({ spend: { todayUsd: 1, capUsd: 10, warning: false, state: "ok", aliases: [] } });
    if (path === "/monitor/attention") return json({ paused: [], flagged: [] });
    if (path === "/tasks") return json({ tasks: [], available: true });
    if (path === `/projects/${PROJECT.id}/factories`) return json({ factories: factory.state === "kept" ? [factory] : [] });
    if (path === `/factories/${FACTORY}` && r.request().method() === "PUT") {
      Object.assign(factory, r.request().postDataJSON());
      presses.push([path, factory.steps.map((it) => it.who)]);
      return json({ factory: { ...factory, steps: factory.steps.map((it, at) => ({ ...it, id: it.id ?? uuid(80 + at) })) } });
    }
    if (path.startsWith("/factories/")) {
      presses.push([path, null]);
      factory.state = path.endsWith("/keep") ? "kept" : "declined";
      return json({ factory });
    }
    const other = others.find((it) => path === `/factory-runs/${it.id}/stop`);
    if (other) {
      presses.push([path, null]);
      return json({ run: Object.assign(other, { state: "stopped" }) });
    }
    if (path.startsWith("/factory-runs/")) {
      presses.push([path.slice(`/factory-runs/${RUN}`.length), r.request().postDataJSON()]);
      const now = run.steps.findIndex((it) => it.state === "needs_you" || it.state === "not_passed");
      if (path.endsWith("/stop")) run.state = "stopped";
      else {
        const { choice } = (r.request().postDataJSON() ?? {}) as { choice?: string };
        Object.assign(run.steps[now]!, choice ? { state: "done", result: choice } : { state: "waiting", result: null });
        Object.assign(run.steps[choice ? now + 1 : now - 1]!, { state: "working", result: null });
      }
      return json({ run });
    }
    if (path.startsWith(`/sessions/${own.id}`)) {
      const rest = path.slice(`/sessions/${own.id}`.length);
      if (!rest) return json({ session: row });
      if (rest === "/factories") return json({ factories: [factory], runs: at === "draft" ? [] : at === "several" ? [run, ...others] : [run] });
      if (rest === "/goals") return json({ goals: [] });
      if (rest === "/asks") return json({ asks: [] });
      if (rest.startsWith("/messages")) return json({ messages });
      if (rest === "/replies/active") return json({ reply: null });
      if (rest === "/docs") return json({ docs: [] });
      if (rest === "/tasks") return json({ tasks: [], available: true });
    }
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
  return { own: own.id, presses };
}

for (const [size, viewport] of [["laptop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`${size}, ${colorScheme}`, () => {
      test.use({ viewport, colorScheme });
      const shooter = (page: Page, info: { outputPath: (name: string) => string }) => (name: string) => page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/factory-${name}-${size}-${colorScheme}.png` : info.outputPath(`${name}.png`) });

      test("keeps the steps with one press", async ({ page }, info) => {
        const served = await serve(page, "draft");
        const shot = shooter(page, info);
        await page.goto(`/c/${served.own}`);
        const card = page.getByRole("group", { name: "New screen" });
        await expect(card.getByText("Choose the design")).toBeVisible();
        await expectNoBlockingViolations(page);
        await shot("1-draft");
        await card.getByRole("button", { name: /Design the screen/ }).click();
        await expect(card.getByText("Draw it with the project’s own parts")).toBeVisible();
        await card.getByRole("button", { name: "Make it" }).click();
        await expect(card.getByText("Ready")).toBeVisible();
        expect(served.presses).toEqual([[`/factories/${FACTORY}/keep`, null]]);
      });

      test("stops for the person at the end of the chat, then goes on", async ({ page }, info) => {
        const served = await serve(page, "choose");
        const shot = shooter(page, info);
        await page.goto(`/c/${served.own}`);
        const card = page.getByRole("group", { name: "New screen: Export" });
        await expect(card.getByText("Needs you")).toBeVisible();
        const ask = page.locator("[data-factory-ask]");
        await expect(ask.getByRole("button", { name: "List" })).toBeInViewport();
        await expectNoBlockingViolations(page);
        await shot("2-choose");
        await ask.getByRole("button", { name: "List" }).click();
        await expect(card.getByText("Working")).toBeVisible();
        await expect(ask).toHaveCount(0);
        expect(served.presses).toEqual([[`/steps/${uuid(72)}/answer`, { choice: "List" }]]);
        await card.getByRole("button", { name: "Stop" }).click();
        await expect(card.getByRole("button", { name: "Go on" })).toBeVisible();
      });

      test("shows several with a line each, and one question at a time", async ({ page }, info) => {
        const served = await serve(page, "several");
        const shot = shooter(page, info);
        await page.goto(`/c/${served.own}`);
        const card = page.getByRole("group", { name: "New screen" });
        await expect(card.getByRole("button", { name: "Export Needs you" })).toBeVisible();
        await expect(card.getByRole("button", { name: "Trash Waiting" })).toBeVisible();
        await expect(page.locator("[data-factory-ask]")).toHaveCount(1);
        await expectNoBlockingViolations(page);
        await shot("7-several");
        await card.getByRole("button", { name: "Shared links Working" }).click();
        await expect(card.getByRole("list", { name: "Steps for Shared links" }).getByRole("listitem")).toHaveCount(4);
        await expectNoBlockingViolations(page);
        await shot("8-several-open");
        await card.getByRole("button", { name: "Stop all" }).click();
        await expect(card.getByRole("button", { name: "Go on" })).toBeVisible();
        expect(served.presses.map(([path]) => path)).toEqual([`/factory-runs/${uuid(62)}/stop`, `/factory-runs/${uuid(61)}/stop`, "/stop"]);
      });

      test("asks on Home too, and what to do when the check keeps failing", async ({ page }, info) => {
        const served = await serve(page, "not_passed");
        const shot = shooter(page, info);
        await page.goto(`/c/${served.own}`);
        const ask = page.locator("[data-factory-ask]");
        await expect(ask.getByText("The Export button does nothing on a phone.")).toBeVisible();
        await expectNoBlockingViolations(page);
        await shot("3-not-passed");
        await page.goto("/");
        const row = page.locator(`[data-asking="${served.own}"]`);
        await expect(row.getByText("Export didn’t pass the check")).toBeVisible();
        await expectNoBlockingViolations(page);
        await shot("4-home");
      });

      test("has its steps changed in the project's settings", async ({ page }, info) => {
        const served = await serve(page, "choose");
        const shot = shooter(page, info);
        await page.goto(`/projects/${PROJECT.id}/settings/factories`);
        await expect(page.getByRole("button", { name: "Run it: New screen" })).toBeVisible();
        await expectNoBlockingViolations(page);
        await shot("5-settings");
        await page.getByRole("button", { name: "More New screen" }).click();
        await page.getByRole("menuitem", { name: "Change the steps" }).click();
        const form = page.getByRole("form", { name: "Change New screen" });
        await expect(form.getByRole("textbox", { name: "What you decide" })).toHaveValue("Choose the design");
        await expectNoBlockingViolations(page);
        await shot("6-change");
        await form.getByLabel("Time limit").selectOption("2 hours");
        await form.getByRole("button", { name: "Save" }).scrollIntoViewIfNeeded();
        await shot("9-limit");
        await form.getByRole("button", { name: "Remove step 2" }).click();
        await form.getByRole("button", { name: "Save" }).click();
        await expect(form).toHaveCount(0);
        expect(served.presses).toEqual([[`/factories/${FACTORY}`, ["design", "front_end", "checker"]]]);
      });

      test("can be what an automation runs", async ({ page }, info) => {
        await serve(page, "choose");
        const shot = shooter(page, info);
        await page.route(/\/api\/automations(\?.*)?$/, (r) => r.fulfill({ json: { automations: [] } }));
        await page.goto(`/projects/${PROJECT.id}/settings/automations`);
        await page.getByRole("button", { name: "New automation" }).click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("radio", { name: "Scheduled work" }).click();
        await dialog.getByLabel("What to do").fill("Refresh the reports screen");
        await dialog.getByLabel("Done by").selectOption("New screen");
        await expect(dialog.getByText(/New screen works on: Refresh/)).toBeVisible();
        await expect(dialog.getByRole("button", { name: /^Repo/ })).toHaveCount(0);
        await expectNoBlockingViolations(page);
        await shot("7-automation");
      });
    });
  }
}
