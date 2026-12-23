import { type Page } from "@playwright/test";

/**
 * The fake API behind the Library and a doc (`open`). Shared by docs.e2e.ts and the walkthroughs
 * (walk-docs.e2e.ts).
 */

export const FIRST = "11111111-1111-4111-8111-111111111111";
export const SECOND = "22222222-2222-4222-8222-222222222222";
export const PLAN = "44444444-4444-4444-8444-444444444444";
export const REMINDER = "55555555-5555-4555-8555-555555555555";
export const NOW = new Date(0).toISOString();
export const session = (id: string, title: string) => ({ id, title, projectTag: null, partition: "personal", lastSeq: 0, createdAt: NOW, updatedAt: NOW });
export const SESSIONS = [session(FIRST, "Newest chat"), session(SECOND, "Where the plan lives")];

export const doc = (id: string, sessionId: string | null, title: string, kind: string) => ({ id, sessionId, title, kind, createdAt: NOW, updatedAt: NOW });
export const ITEMS = [
  { ...doc(PLAN, SECOND, "The plan", "canvas"), sessionTitle: "Where the plan lives", snippet: null },
  { ...doc(REMINDER, FIRST, "A reminder", "note"), sessionTitle: "Newest chat", snippet: null },
];

export const MADE = "99999999-9999-4999-8999-999999999999";
/** What New doc made here, and every change to it since. */
export const made: { chat: string | null; body: unknown }[] = [];
export const changed: Record<string, unknown>[] = [];
export const discarded: string[] = [];
/** The doc New doc made, with the changes to it. */
const madeDoc = () => ({ ...doc(MADE, made[0]!.chat, (made[0]!.body as { title: string }).title, (made[0]!.body as { kind: string }).kind), ...Object.assign({}, ...changed) });

export async function open(page: Page, path = "/docs", items: object[] = ITEMS) {
  const asked: string[] = [];
  made.length = 0;
  changed.length = 0;
  discarded.length = 0;
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  // G6: the Library's pages and changes; none here.
  await page.route(/\/api\/pages(\?.*)?$/, (r) => r.fulfill({ json: { items: [], more: false } }));
  await page.route(/\/api\/tasks(\?.*)?$/, (r) => r.fulfill({ json: { tasks: [], available: true } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 0, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: SESSIONS } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}$/, (r) => r.fulfill({ json: { session: SESSIONS.find((s) => r.request().url().endsWith(s.id)) } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/messages/, (r) => r.fulfill({ json: { messages: [] } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/docs$/, (r) => {
    const id = r.request().url().split("/sessions/")[1]!.slice(0, 36);
    // What New doc made here is in its chat from then on.
    const fresh = made.length > 0 && madeDoc().sessionId === id ? [madeDoc()] : [];
    return r.fulfill({ json: { docs: [...ITEMS.filter((i) => i.sessionId === id).map(({ sessionTitle: _s, snippet: _n, ...d }) => d), ...fresh] } });
  });
  await page.route(/\/api\/docs(\?.*)?$/, (r) => {
    if (r.request().method() === "POST") {
      const { sessionId, ...body } = r.request().postDataJSON() as { sessionId: string | null; title: string; kind: string };
      made.push({ chat: sessionId, body });
      return r.fulfill({ status: 201, json: { doc: madeDoc() } });
    }
    const url = new URL(r.request().url());
    asked.push(url.search);
    const q = url.searchParams.get("q");
    const kind = url.searchParams.get("kind");
    const found = (items as typeof ITEMS)
      .filter((i) => !kind || i.kind === kind)
      .filter((i) => !q || q === "tides" || i.title.toLowerCase().includes(q.toLowerCase()))
      .map((i) => (q === "tides" ? { ...i, snippet: "how do tides work?" } : i));
    return r.fulfill({ json: { items: found } });
  });
  // The one-doc read (Warpcore 13): every doc listed, and what New doc made.
  await page.route(/\/api\/docs\/[0-9a-f-]{36}$/, (r) => {
    if (r.request().method() === "PATCH" && r.request().url().endsWith(MADE)) {
      changed.push(r.request().postDataJSON() as Record<string, unknown>);
      return r.fulfill({ json: { doc: madeDoc() } });
    }
    if (r.request().method() !== "GET") return r.fallback();
    const id = r.request().url().split("/docs/")[1]!.slice(0, 36);
    const listed = (items as typeof ITEMS).find((i) => i.id === id);
    if (listed) return r.fulfill({ json: { doc: listed } });
    if (id === MADE && made.length > 0) return r.fulfill({ json: { doc: { ...madeDoc(), sessionTitle: SESSIONS.find((one) => one.id === madeDoc().sessionId)?.title ?? null, snippet: null } } });
    return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "That isn't here any more." } } });
  });
  // Leaving a new doc with nothing in it.
  await page.route(/\/api\/docs\/[0-9a-f-]{36}\?if=empty$/, (r) => {
    discarded.push(r.request().url().split("/docs/")[1]!.slice(0, 36));
    return r.fulfill({ status: 204 });
  });
  // A doc's Changes tab: The plan's two sittings, newest first. Any other doc has none yet.
  await page.route(/\/api\/docs\/[0-9a-f-]{36}\/changes$/, (r) => {
    const id = r.request().url().split("/docs/")[1]!.slice(0, 36);
    return r.fulfill({ json: { changes: id === PLAN ? PLAN_CHANGES : [] } });
  });
  await page.goto(path);
  return asked;
}

/** What The plan said after each sitting, newest first: one line changed, one added. */
export const PLAN_CHANGES = [
  { savedAt: "2026-12-09T14:40:00.000Z", text: "Ship the docs tab\nTest it on a phone\nWrite the release note" },
  { savedAt: "2026-12-08T09:15:00.000Z", text: "Ship the docs tab\nTest it" },
];

export const docs = (page: Page) => page.getByRole("region", { name: "Library" });
export const places = (page: Page) => page.getByRole("navigation", { name: "Places", exact: true });
export const sections = (page: Page) => page.getByRole("navigation", { name: "Sections" }).or(places(page));
/** A section's way in: a link in the sidebar, a button in a phone's bottom row. */
export const section = (page: Page, name: string) => sections(page).getByRole("link", { name, exact: true }).or(sections(page).getByRole("button", { name, exact: true }));
/** Into Docs: the sidebar's Docs, or on a phone the Projects tab, where Docs stand under the projects. */
export const toDocs = async (page: Page) => {
  if (await places(page).count()) return section(page, "Library").click();
  await section(page, "Projects").click();
  await page.getByRole("list", { name: "Library" }).getByRole("link", { name: /^Library/ }).click();
};
/** Back to a chat: a phone's Chat tab, or a conversation in the sidebar (the rail opens to its full self first). */
export const toChat = async (page: Page) => {
  if (!(await places(page).count())) {
    // A phone's Chats tab lists them; the chat is one press on.
    await section(page, "Chats").click();
    return page.getByRole("link", { name: /^Newest chat/ }).first().click();
  }
  const expand = places(page).getByRole("button", { name: "Expand sidebar" });
  if (await expand.count()) await expand.click();
  await places(page).getByRole("link", { name: "Newest chat" }).click();
};
export const rows = (page: Page) => docs(page).getByRole("listitem");
export const message = (page: Page) => page.getByRole("textbox", { name: "Message" });
