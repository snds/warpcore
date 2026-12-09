import { expect, type Page } from "@playwright/test";

/**
 * The fake API behind the chats list (`open`), which remembers what changed. Shared by
 * list-data.e2e.ts and the chats walkthroughs (walk-chats.e2e.ts).
 */

export const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;
export const HOUR = 60 * 60 * 1000;
/**
 * Midday on a fixed day, here and in the browser. The list groups by calendar day, so on the real clock a run that
 * crossed midnight put "an hour ago" under Yesterday (CI, 2026-11-07, just after 00:00 UTC).
 */
export const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime();
export const STARTED = Date.now();
export const now = () => NOW + (Date.now() - STARTED);
export const hoursAgo = (hours: number) => new Date(now() - hours * HOUR).toISOString();

export type Row = Record<string, unknown> & { id: string; title: string | null };

export const make = (n: number, title: string, fields: Record<string, unknown> = {}): Row => ({
  id: id(n),
  title,
  projectTag: null,
  partition: "personal",
  lastSeq: 2,
  createdAt: hoursAgo(1),
  updatedAt: hoursAgo(n),
  pinnedAt: null,
  archivedAt: null,
  replyState: null,
  ...fields,
});

export const ALIASES = [
  { alias: "general", description: "Everyday", model: "ollama_chat/a", fallback: "anthropic/b" },
  { alias: "strongest", description: "Billed", model: "anthropic/c", fallback: "anthropic/c" },
];

/** Opens the app at `path`: every conversation's own screen (/chats) unless a test needs a chat open. */
export async function open(page: Page, rows: Row[], path = "/chats") {
  const state = { rows: [...rows], created: [] as unknown[], searches: [] as string[], failNext: false, canvases: [] as object[] };
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: ALIASES } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => {
    if (r.request().method() === "POST") {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      state.created.push(body);
      const row = make(90, String(body.title), { ...body, updatedAt: new Date(now()).toISOString(), lastSeq: 0 });
      state.rows.push(row);
      return r.fulfill({ status: 201, json: { session: row } });
    }
    const archived = new URL(r.request().url()).searchParams.get("archived") === "true";
    return r.fulfill({ json: { sessions: state.rows.filter((s) => Boolean(s.archivedAt) === archived) } });
  });
  await page.route("**/api/sessions/search*", (r) => {
    const q = new URL(r.request().url()).searchParams.get("q") ?? "";
    state.searches.push(q);
    const hits = state.rows.filter((s) => s.title?.toLowerCase().includes(q.toLowerCase()));
    return r.fulfill({ json: { results: [...hits.map((session) => ({ session, snippet: null })), ...(q === "tides" ? [{ session: state.rows[0], snippet: "how do tides work?" }] : [])] } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => {
    const target = r.request().url().split("/").at(-1)!;
    const row = state.rows.find((s) => s.id === target);
    if (!row) return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "No such session." } } });
    if (state.failNext && r.request().method() !== "GET") {
      state.failNext = false;
      return r.fulfill({ status: 500, json: { error: { code: "internal", message: "The server couldn't do that." } } });
    }
    if (r.request().method() === "DELETE") {
      state.rows = state.rows.filter((s) => s !== row);
      return r.fulfill({ status: 204 });
    }
    if (r.request().method() === "PATCH") {
      const change = r.request().postDataJSON() as Record<string, unknown>;
      if ("title" in change) row.title = change.title as string;
      if ("projectTag" in change) row.projectTag = change.projectTag;
      if ("pinned" in change) row.pinnedAt = change.pinned ? new Date(now()).toISOString() : null;
      if ("archived" in change) row.archivedAt = change.archived ? new Date(now()).toISOString() : null;
      return r.fulfill({ json: { session: { ...row, replyState: null } } });
    }
    return r.fulfill({ json: { session: row } });
  });
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => r.fulfill({ json: { docs: state.canvases } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => {
    if (r.request().method() === "POST") {
      return r.fulfill({
        status: 201,
        json: { message: { id: id(70), sessionId: id(90), seq: 1, role: "user", content: "x", status: "complete", toolCalls: null, toolCallId: null, alias: "general", model: null, routing: null, inputTokens: null, outputTokens: null, costUsd: null, createdAt: hoursAgo(0) } },
      });
    }
    return r.fulfill({ json: { messages: [] } });
  });
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/replies$/, (r) => r.fulfill({ status: 503, json: { error: { code: "gateway_unavailable", message: "No model gateway is connected." } } }));
  await page.clock.setFixedTime(NOW);
  await page.goto(path);
  if (path === "/chats") await expect(list(page)).toBeVisible();
  else await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  return state;
}

/** To the list from the chat that's open, inside the app, so the chat stays behind it for Back. */
export async function toList(page: Page) {
  await page.getByRole("navigation", { name: "Places", exact: true }).getByRole("link", { name: "All chats" }).click();
  await expect(page).toHaveURL(/\/chats$/);
}

export const list = (page: Page) => page.getByRole("navigation", { name: "Chats" });
export const row = (page: Page, name: string | RegExp) => list(page).getByRole("listitem").filter({ hasText: name });
export const act = async (page: Page, name: string | RegExp, action: string) => {
  await row(page, name).hover();
  await row(page, name).getByRole("button", { name: "Conversation actions" }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
};
export const viewMenu = (page: Page) => page.getByRole("button", { name: /^View options/ });
export const groupLabels = (page: Page) => list(page).locator('[role="group"]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
export const titles = (page: Page) => list(page).getByRole("listitem").locator('[data-slot="list-row-main"]').allInnerTexts();

export async function showChatsOnPhone(page: Page) {
  if (new URL(page.url()).pathname === "/chats") return expect(list(page)).toBeVisible();
  await page.getByRole("button", { name: /Chat menu$/ }).click();
  await page.locator("[data-chat-sheet]").getByRole("link", { name: "All chats" }).click();
  await expect(page).toHaveURL("/chats");
  await expect(list(page)).toBeVisible();
}
