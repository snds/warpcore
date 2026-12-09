import { expect, test, type Page } from "@playwright/test";
import { serve } from "./support/home-api";
import { walk } from "./support/walk";

/**
 * The top tasks of Automations (design/screens/SCR-automations), each done from a fresh screen on
 * realistic data and counted against its brief's step target. On a laptop. Runs in CI, never on
 * Windows.
 */
test.use({ viewport: { width: 1440, height: 900 } });

const NOW = new Date().toISOString();
const ahead = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const automation = (n: number, kind: "reminder" | "checkin", title: string, schedule: Record<string, unknown>) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`,
  kind,
  title,
  instructions: title,
  projectId: null,
  schedule,
  enabled: true,
  repo: null,
  spendCapUsd: null,
  approved: true,
  nextRunAt: ahead(n * 5),
  lastRunAt: null,
  lastOutcome: null,
  createdAt: NOW,
  updatedAt: NOW,
});
const RESIGN = automation(1, "reminder", "Re-sign the Linear app", { repeat: "once", at: ahead(20) });
const MORNING = automation(2, "checkin", "What moved overnight?", { repeat: "weekdays", time: "08:30", timeZone: "UTC" });

/** Home's stand-in API, with two automations, that writes down what the page asked to change. */
async function open(page: Page) {
  const asked: { method: string; path: string; body: unknown }[] = [];
  const list = [RESIGN, MORNING].map((a) => ({ ...a }));
  await serve(page);
  await page.route(/\/api\/automations(\/[^?]*)?(\?.*)?$/, (r) => {
    const path = new URL(r.request().url()).pathname.replace(/^\/api/, "");
    const method = r.request().method();
    if (path === "/automations/runs") return r.fulfill({ json: { runs: [] } });
    if (method === "GET" && path === "/automations") return r.fulfill({ json: { automations: list } });
    const body = method === "DELETE" ? null : r.request().postDataJSON();
    asked.push({ method, path, body });
    if (method === "POST" && path === "/automations") {
      const made = { ...automation(3, "reminder", (body as { title: string }).title, (body as { schedule: Record<string, unknown> }).schedule) };
      list.push(made);
      return r.fulfill({ status: 201, json: { automation: made } });
    }
    const one = list.find((a) => path.endsWith(a.id));
    if (one && method === "PATCH") return r.fulfill({ json: { automation: Object.assign(one, body) } });
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such route." } } });
  });
  await page.goto("/automations");
  return asked;
}

const rows = (page: Page) => page.getByRole("list", { name: "Automations" });

test("TASK-SCR-automations.1: see what runs on a schedule", async ({ page }) => {
  await open(page);
  const w = walk("SCR-automations", "TASK-SCR-automations.1");
  // Each one says what it does and when it runs next, on arrival.
  await expect(rows(page).getByRole("listitem")).toHaveCount(2);
  await expect(rows(page)).toContainText("Re-sign the Linear app");
  await expect(rows(page)).toContainText("What moved overnight?");
  w.done();
});

test("TASK-SCR-automations.2: make a reminder or scheduled task", async ({ page }) => {
  const asked = await open(page);
  const w = walk("SCR-automations", "TASK-SCR-automations.2");
  await w.click(page.getByRole("button", { name: "New automation" }).first());
  const form = page.getByRole("dialog", { name: "New automation" });
  // A reminder, tomorrow at nine, once: the form's own starting point.
  await w.submit(form.getByRole("textbox", { name: "Remind me to" }), "Renew the domain", form.getByRole("button", { name: "Create" }));
  await expect.poll(() => asked.map((a) => `${a.method} ${a.path}`)).toEqual(["POST /automations"]);
  expect(asked[0]!.body).toMatchObject({ kind: "reminder", title: "Renew the domain", enabled: true });
  await expect(rows(page)).toContainText("Renew the domain");
  w.done();
});

test("TASK-SCR-automations.3: pause or delete one", async ({ page }) => {
  const asked = await open(page);
  const w = walk("SCR-automations", "TASK-SCR-automations.3");
  await w.click(page.getByRole("switch", { name: "What moved overnight?: on" }));
  await expect.poll(() => asked).toEqual([{ method: "PATCH", path: `/automations/${MORNING.id}`, body: { enabled: false } }]);
  await expect(page.getByRole("switch", { name: "What moved overnight?: off" })).not.toBeChecked();
  w.done();
});
