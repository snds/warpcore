import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Performance on a mid-range phone, against perf-budgets.json. Chromium only, so CI's Chrome; never on Windows.
 *
 * The phone is Lighthouse's mobile profile: a 412 × 823 screen at 1.75×, touch, the CPU slowed 4×, and a slow 4G
 * link (150 ms round trip, 1.6 Mbps down, 750 kbps up). The app is served gzipped, as Cloudflare serves it (nginx
 * itself doesn't compress), with a cold cache each run. API answers are local mocks, so this measures the front end.
 * Each figure is the median of three runs, written to test-results/perf.json for `perf-budget.mjs tighten`.
 */
const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(web, "dist");
const budgets = JSON.parse(readFileSync(join(web, "perf-budgets.json"), "utf8")) as { phone: Record<string, number | undefined> };
const RUNS = 3;

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date(0).toISOString();
const session = { id: SESSION_ID, title: "A conversation", projectTag: null, partition: "personal", lastSeq: 40, createdAt: NOW, updatedAt: NOW };
const MESSAGES = Array.from({ length: 40 }, (_, i) => ({
  id: `33333333-3333-4333-8333-${String(i + 1).padStart(12, "0")}`,
  sessionId: SESSION_ID,
  seq: i + 1,
  role: i % 2 ? "assistant" : "user",
  content: i % 2 ? `A longer answer, with a list:\n\n- one point\n- another point\n\nAnd **some** \`code\`. `.repeat(4) : `Question number ${i}?`,
  status: "complete",
  toolCalls: null,
  toolCallId: null,
  alias: "draft",
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  createdAt: NOW,
}));

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const COMPRESS = new Set([".html", ".js", ".css", ".json", ".webmanifest", ".svg"]);

/** dist/, gzipped where Cloudflare would, falling back to index.html as nginx does. */
function serveDist(): Promise<Server> {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://x").pathname;
    // Anything the test doesn't mock fails as the API would when it's down, never as a page.
    if (pathname.startsWith("/api/")) {
      response.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ error: { code: "unavailable", message: "Not in this test." } }));
      return;
    }
    const path = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
    let file = join(dist, path);
    if (!file.startsWith(dist) || !statSync(file, { throwIfNoEntry: false })?.isFile()) file = join(dist, "index.html");
    const type = extname(file);
    let body = readFileSync(file);
    const headers: Record<string, string> = { "content-type": TYPES[type] ?? "application/octet-stream", "cache-control": "no-store" };
    if (COMPRESS.has(type) && /\bgzip\b/.test(String(request.headers["accept-encoding"]))) {
      body = gzipSync(body, { level: 6 });
      headers["content-encoding"] = "gzip";
    }
    response.writeHead(200, { ...headers, "content-length": String(body.length) }).end(body);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function phone(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.route("**/api/me", (r) => r.fulfill({ json: { identity: { email: "viewer@example.com", sub: "u1" } } }));
  await page.route("**/api/aliases", (r) => r.fulfill({ json: { aliases: [{ alias: "draft", description: "Everyday questions", model: "ollama_chat/qwen3.6:35b", fallback: null }] } }));
  await page.route("**/api/spend", (r) => r.fulfill({ json: { spend: { todayUsd: 1, capUsd: 10, warning: false } } }));
  await page.route(/\/api\/sessions(\?.*)?$/, (r) => r.fulfill({ json: { sessions: [session] } }));
  await page.route(`**/api/sessions/${SESSION_ID}`, (r) => r.fulfill({ json: { session } }));
  await page.route(`**/api/sessions/${SESSION_ID}/messages*`, (r) => r.fulfill({ json: { messages: MESSAGES } }));
  await page.route(/\/replies\/active$/, (r) => r.fulfill({ json: { reply: null } }));
  await page.route(/\/api\/sessions\/[0-9a-f-]{36}\/(docs|tasks)(\?.*)?$/, (r) => r.fulfill({ json: { docs: [], tasks: [], available: false } }));
  await page.route(/\/api\/(docs|tasks)(\?.*)?$/, (r) => r.fulfill({ json: { items: [], tasks: [], available: false } }));
  await page.addInitScript(() => {
    const w = window as unknown as { __perf: { lcp: number; longTask: number; events: number[] } };
    w.__perf = { lcp: 0, longTask: 0, events: [] };
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => (w.__perf.lcp = entry.startTime))).observe({ type: "largest-contentful-paint", buffered: true });
    // Total blocking time: what each long task spends past 50 ms.
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => (w.__perf.longTask += Math.max(0, entry.duration - 50)))).observe({ type: "longtask", buffered: true });
    // From input to the next paint, as INP counts it.
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => w.__perf.events.push(entry.duration))).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  });
  return { page, close: () => context.close() };
}

async function measure(browser: Browser, origin: string, run: number) {
  const { page, close } = await phone(browser);
  try {
    await page.goto(`${origin}/c/${SESSION_ID}`);
    // Ready to type: the composer is there and the conversation has drawn. Read on the page's clock, so it's
    // a little late by however long the check takes, never early.
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Question number 38?")).toBeVisible({ timeout: 60_000 });
    const readyMs = await page.evaluate(() => performance.now());
    const fcpMs = await page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0);
    const loaded = await page.evaluate(() => (window as unknown as { __perf: { lcp: number; longTask: number } }).__perf);

    const places = page.getByRole("navigation", { name: "Places" });
    await places.getByRole("button", { name: "Library" }).tap();
    await expect(page.getByRole("region", { name: "Library" })).toBeVisible();
    await places.getByRole("button", { name: "Conversations" }).tap();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await page.getByRole("textbox", { name: "Message" }).tap();
    await page.keyboard.type("hello", { delay: 50 });
    // Event entries arrive after the paint they wait for.
    await page.waitForTimeout(500);
    const events = await page.evaluate(() => (window as unknown as { __perf: { events: number[] } }).__perf.events);
    return { fcpMs, lcpMs: loaded.lcp, longTaskMs: loaded.longTask, readyMs, interactionMs: Math.max(0, ...events) };
  } catch (error) {
    // CI uploads test-results/shots, the only way to see what the phone showed.
    mkdirSync(join(web, "test-results", "shots"), { recursive: true });
    await page.screenshot({ path: join(web, "test-results", "shots", `perf-run-${run + 1}.png`) }).catch(() => undefined);
    throw error;
  } finally {
    await close();
  }
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

test.describe("on a mid-range phone", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Throttling needs Chromium");
  test.setTimeout(240_000);
  let server: Server;
  test.beforeAll(async () => {
    server = await serveDist();
  });
  test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  test("loads and answers within its budgets", async ({ browser }) => {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const runs: Awaited<ReturnType<typeof measure>>[] = [];
    for (let run = 0; run < RUNS; run++) runs.push(await measure(browser, origin, run));
    const result = Object.fromEntries(Object.keys(runs[0]!).map((key) => [key, Math.round(median(runs.map((r) => r[key as keyof typeof r])))]));
    mkdirSync(join(web, "test-results"), { recursive: true });
    writeFileSync(join(web, "test-results", "perf.json"), `${JSON.stringify({ ...result, runs }, null, 2)}\n`);
    console.log(`perf phone (ms, median of ${RUNS}): ${Object.entries(result).map(([key, value]) => `${key} ${value}${budgets.phone[key] ? `/${budgets.phone[key]}` : ""}`).join(", ")}`);

    const over = Object.entries(budgets.phone).filter(([key, limit]) => typeof limit === "number" && (result[key] ?? 0) > limit);
    expect(over.map(([key, limit]) => `${key}: ${result[key]} ms is over its budget of ${limit} ms`)).toEqual([]);
  });
});
