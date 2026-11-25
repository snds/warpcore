import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { expect, test, type Browser } from "@playwright/test";
import { cpuBench } from "../scripts/cpu-bench.mjs";

/**
 * Performance on a mid-range phone, against perf-budgets.json. Chromium only, so CI's Chrome; never on Windows.
 *
 * The phone is Lighthouse's mobile profile: a 412 × 823 screen at 1.75×, touch, the CPU slowed 4×, and a slow 4G
 * link (150 ms round trip, 1.6 Mbps down, 750 kbps up). The app is served gzipped, as Cloudflare serves it (nginx
 * itself doesn't compress), with a cold cache each run. The API is mocked by the same server, so its answers cross
 * the slow link too; it answers at once, so this measures the front end and the network, not the API.
 * Each figure is the median of three runs, written to test-results/perf.json for `perf-budget.mjs tighten`.
 *
 * CI runners differ in speed, and a fixed 4× slowdown made a slower runner a slower "phone": the same build measured
 * 150 ms or 300 ms to respond depending on the machine (2026-11-08), and a runner 2.7× slower failed the load times
 * on its own. So each run first times a fixed piece of work (scripts/cpu-bench.mjs) on the page unthrottled, then
 * sets the slowdown that makes this runner the reference phone: perf-budgets.json's `referenceBenchMs` (a 24 ms
 * desktop slowed 4×) over that time, never under 1 (Warpcore 34). Every runner then emulates the same phone, so
 * every figure is kept as measured against budgets that never move. A runner slower than the reference phone
 * itself can't be sped up: its figures are as measured, and perf.json says so (`rate` 1).
 */
const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(web, "dist");
const budgets = JSON.parse(readFileSync(join(web, "perf-budgets.json"), "utf8")) as { phone: Record<string, number | undefined>; calibration: { referenceBenchMs: number } };
const RUNS = 3;

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date(0).toISOString();
const session = { id: SESSION_ID, title: "A conversation", projectTag: null, partition: "personal", lastSeq: 40, createdAt: NOW, updatedAt: NOW };
const MESSAGES = Array.from({ length: 40 }, (_, i) => ({
  id: `33333333-3333-4333-8333-${String(i + 1).padStart(12, "0")}`,
  sessionId: SESSION_ID,
  seq: i + 1,
  role: i % 2 ? "assistant" : "user",
  content: i % 2 ? "A longer answer, with a list:\n\n- one point\n- another point\n\nAnd **some** `code`. ".repeat(4) : `Question number ${i}?`,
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

/** The API, by path. Anything else gets a 503, as when the API is down. */
const API: [RegExp, object][] = [
  [/^\/api\/me$/, { identity: { email: "viewer@example.com", sub: "u1" } }],
  [/^\/api\/aliases$/, { aliases: [{ alias: "draft", description: "Everyday questions", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5" }] }],
  [/^\/api\/spend$/, { spend: { todayUsd: 1, capUsd: 10, warning: false } }],
  [/^\/api\/sessions$/, { sessions: [session] }],
  [new RegExp(`^/api/sessions/${SESSION_ID}$`), { session }],
  [new RegExp(`^/api/sessions/${SESSION_ID}/messages$`), { messages: MESSAGES }],
  [/\/replies\/active$/, { reply: null }],
  [/^\/api\/sessions\/[0-9a-f-]{36}\/docs$/, { docs: [] }],
  [/^\/api\/sessions\/[0-9a-f-]{36}\/tasks$/, { tasks: [], available: false }],
  [/^\/api\/tasks$/, { tasks: [], available: false }],
  [/^\/api\/docs$/, { items: [] }],
];
/** Every API call and what it got, printed when a run fails. */
const apiLog: string[] = [];

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const COMPRESS = new Set([".html", ".js", ".css", ".json", ".webmanifest", ".svg"]);

/** dist/, gzipped where Cloudflare would, falling back to index.html as nginx does, and the mocked API. */
function serve(): Promise<Server> {
  const server = createServer((request, response) => {
    const gzip = /\bgzip\b/.test(String(request.headers["accept-encoding"]));
    const send = (status: number, type: string, raw: Buffer, compress: boolean) => {
      const body = compress && gzip ? gzipSync(raw, { level: 6 }) : raw;
      const headers: Record<string, string> = { "content-type": type, "cache-control": "no-store", "content-length": String(body.length) };
      if (compress && gzip) headers["content-encoding"] = "gzip";
      response.writeHead(status, headers).end(body);
    };
    const pathname = new URL(request.url ?? "/", "http://x").pathname;
    if (pathname.startsWith("/api/")) {
      const answer = API.find(([pattern]) => pattern.test(pathname))?.[1];
      apiLog.push(`${request.method} ${request.url} ${answer ? 200 : 503}`);
      send(answer ? 200 : 503, "application/json", Buffer.from(JSON.stringify(answer ?? { error: { code: "unavailable", message: "Not in this test." } })), true);
      return;
    }
    let file = join(dist, normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, ""));
    if (!file.startsWith(dist) || !statSync(file, { throwIfNoEntry: false })?.isFile()) file = join(dist, "index.html");
    const type = extname(file);
    send(200, TYPES[type] ?? "application/octet-stream", readFileSync(file), COMPRESS.has(type));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function phone(browser: Browser) {
  // Service workers blocked, as in playwright.config.ts: a first visit has none.
  const context = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await page.routeWebSocket("**/api/docs/sync", (ws) => void ws.close().catch(() => {}));
  await page.addInitScript(() => {
    const w = window as unknown as { __perf: { lcp: number; longTask: number; events: number[] } };
    w.__perf = { lcp: 0, longTask: 0, events: [] };
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => (w.__perf.lcp = entry.startTime))).observe({ type: "largest-contentful-paint", buffered: true });
    // Total blocking time: what each long task spends past 50 ms.
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => (w.__perf.longTask += Math.max(0, entry.duration - 50)))).observe({ type: "longtask", buffered: true });
    // From input to the next paint, as INP counts it.
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => w.__perf.events.push(entry.duration))).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  });
  return { page, cdp, close: () => context.close() };
}

async function measure(browser: Browser, origin: string, run: number) {
  const { page, cdp, close } = await phone(browser);
  apiLog.length = 0;
  try {
    // How fast this runner's own CPU is, on the blank page before the app loads, and the slowdown that makes it the reference phone.
    const benchMs = await page.evaluate(cpuBench);
    const rate = Math.max(1, budgets.calibration.referenceBenchMs / benchMs);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    // The same work, slowed: about referenceBenchMs on every runner that can be slowed to it. Logged, not used.
    const phoneBenchMs = await page.evaluate(cpuBench);
    await page.goto(`${origin}/c/${SESSION_ID}`);
    // Ready to type: the composer is there and the conversation has drawn. Read on the page's clock, so it's
    // a little late by however long the check takes, never early.
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Question number 38?")).toBeVisible({ timeout: 60_000 });
    const readyMs = await page.evaluate(() => performance.now());
    const fcpMs = await page.evaluate(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0);
    const loaded = await page.evaluate(() => (window as unknown as { __perf: { lcp: number; longTask: number } }).__perf);

    // In a thread the phone's tab bar folds into the apps button beside the composer (Warpcore canvas, Phone).
    await page.getByRole("button", { name: "Tabs: Home, Board, Projects, Chats" }).tap();
    await page.getByRole("menuitem", { name: /^Board/ }).tap();
    await expect(page.getByRole("region", { name: "Board" })).toBeVisible();
    // Back to the chat, as a phone's back gesture does.
    await page.goBack();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await page.getByRole("textbox", { name: "Message" }).tap();
    await page.keyboard.type("hello", { delay: 50 });
    // Event entries arrive after the paint they wait for.
    await page.waitForTimeout(500);
    const events = await page.evaluate(() => (window as unknown as { __perf: { events: number[] } }).__perf.events);
    // Every figure as measured: the slowdown already made this runner the reference phone.
    return { fcpMs, lcpMs: loaded.lcp, readyMs, longTaskMs: loaded.longTask, interactionMs: Math.max(0, ...events), benchMs, rate, phoneBenchMs };
  } catch (error) {
    // CI uploads test-results/shots, the only way to see what the phone showed.
    mkdirSync(join(web, "test-results", "shots"), { recursive: true });
    await page.screenshot({ path: join(web, "test-results", "shots", `perf-run-${run + 1}.png`) }).catch(() => undefined);
    console.log(`perf run ${run + 1} failed. API calls:\n  ${apiLog.join("\n  ")}`);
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
    server = await serve();
  });
  test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  test("loads and answers within its budgets", async ({ browser }) => {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const runs: Awaited<ReturnType<typeof measure>>[] = [];
    for (let run = 0; run < RUNS; run++) runs.push(await measure(browser, origin, run));
    const result = Object.fromEntries(
      Object.keys(runs[0]!).map((key) => {
        const value = median(runs.map((r) => r[key as keyof typeof r]));
        return [key, key === "rate" ? Math.round(value * 100) / 100 : Math.round(value)];
      }),
    );
    mkdirSync(join(web, "test-results"), { recursive: true });
    writeFileSync(join(web, "test-results", "perf.json"), `${JSON.stringify({ ...result, runs }, null, 2)}\n`);
    console.log(`perf phone (ms, median of ${RUNS}): ${Object.entries(result).map(([key, value]) => `${key} ${value}${budgets.phone[key] ? `/${budgets.phone[key]}` : ""}`).join(", ")}`);

    const over = Object.entries(budgets.phone).filter(([key, limit]) => typeof limit === "number" && (result[key] ?? 0) > limit);
    expect(over.map(([key, limit]) => `${key}: ${result[key]} ms is over its budget of ${limit} ms`)).toEqual([]);
  });
});
