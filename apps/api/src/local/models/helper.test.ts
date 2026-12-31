import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHelper, type Helper } from "./helper";

const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

/** Stands in for llama-server: the same flags, health check, key and stream, and it answers with the last message. */
const SERVER = `#!${process.execPath}
const http = require("node:http");
const args = process.argv.slice(2);
const at = (name) => args[args.indexOf(name) + 1];
if (process.env.FAIL_ON_GPU && !args.includes("--device")) process.exit(1);
http.createServer((req, res) => {
  if (req.url === "/health") return res.end("{}");
  if (req.headers.authorization !== "Bearer " + process.env.LLAMA_API_KEY) return res.writeHead(401).end();
  let body = "";
  req.on("data", (it) => (body += it)).on("end", () => {
    const { messages } = JSON.parse(body);
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end("data: " + JSON.stringify({ choices: [{ delta: { content: "Named: " + messages.at(-1).content } }] }) + "\\n\\ndata: [DONE]\\n\\n");
  });
}).listen(Number(at("--port")), at("--host"));
`;

const made: Helper[] = [];
const folders = new Map<Helper, string>();
const helperFolder = (it: Helper) => folders.get(it)!;
afterEach(() => {
  for (const it of made.splice(0)) it.stop();
  vi.restoreAllMocks();
});

function setUp({ free = 1e12, weights = Buffer.from("weights ".repeat(5_000)) } = {}) {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const root = mkdtempSync(join(tmpdir(), "helper-"));
  mkdirSync(join(root, "llama-b13368"));
  writeFileSync(join(root, "llama-b13368", "llama-server"), SERVER);
  chmodSync(join(root, "llama-b13368", "llama-server"), 0o755);
  execFileSync("tar", ["-czf", "engine.tgz", "llama-b13368"], { cwd: root });
  const engine = readFileSync(join(root, "engine.tgz"));
  const files: Record<string, Buffer> = { "https://test/engine": engine, "https://test/model": weights };
  const net = { cut: 0, down: false, wrong: false, ranges: [] as string[], asked: [] as string[] };
  const disk = { free };
  const fetchFn = (async (url: string, init?: RequestInit) => {
    net.asked.push(url);
    if (net.down) throw new TypeError("offline");
    const range = new Headers(init?.headers).get("range");
    if (range) net.ranges.push(range);
    const from = range ? Number(/\d+/.exec(range)![0]) : 0;
    let data = net.wrong ? Buffer.alloc(files[url]!.length, "x") : files[url]!;
    data = data.subarray(from);
    // The connection ends part way, once.
    if (net.cut && url.endsWith("model")) {
      data = data.subarray(0, net.cut);
      net.cut = 0;
    }
    return new Response(new Uint8Array(data), { status: range ? 206 : 200 });
  }) as unknown as typeof fetch;
  const parts = { engine: { name: "engine", url: "https://test/engine", bytes: engine.length, sha256: sha(engine) }, model: { url: "https://test/model", bytes: weights.length, sha256: sha(weights) }, free: async () => disk.free, spawn };
  const helper = createHelper({
    folder: join(root, "helper"),
    fetchFn,
    waits: { retry: [20], full: 20, idle: 100 },
    parts,
  });
  made.push(helper);
  folders.set(helper, join(root, "helper"));
  return { helper, net, disk, parts, folder: join(root, "helper") };
}
const ready = (helper: Helper) => vi.waitFor(() => expect(helper.status().state).toBe("ready"), { timeout: 5_000 });
const say = async (helper: Helper, content: string) => {
  let text = "";
  const { chunks } = await helper.stream([{ role: "user", content }], AbortSignal.timeout(10_000));
  for await (const it of chunks) if ("text" in it) text += it.text;
  return text;
};

// The stand-in is a script with a first line naming its program, which Windows doesn't read.
describe.skipIf(process.platform === "win32")("the helper model", () => {
  it("downloads itself, then answers behind its own key", async () => {
    const { helper } = setUp();
    expect(helper.ready()).toBe(false);
    helper.get();
    await ready(helper);
    expect(helper.status().got).toBe(helper.status().size);
    expect(await say(helper, "hello")).toBe("Named: hello");
  });

  it("stays off once turned off, also after a restart, and comes back", async () => {
    const { helper, folder, parts } = setUp();
    helper.get();
    await ready(helper);
    await helper.turn(false);
    expect([helper.ready(), helper.status().state]).toEqual([false, "off"]);
    const again = createHelper({ folder, parts });
    await again.start();
    expect(again.status().state).toBe("off");
    await helper.turn(true);
    expect(await say(helper, "back")).toBe("Named: back");
  });

  it("clears out the model an older Warpcore brought", async () => {
    const { helper, folder } = setUp();
    mkdirSync(join(folder, "engine-old"), { recursive: true });
    writeFileSync(join(folder, "old.gguf"), "old");
    helper.get();
    await ready(helper);
    expect(readdirSync(folder)).toHaveLength(2);
    expect(await say(helper, "still here")).toBe("Named: still here");
  });

  it("goes on from where a lost connection left it", async () => {
    const { helper, net } = setUp();
    net.cut = 1_000;
    helper.get();
    await ready(helper);
    expect(net.ranges).toEqual(["bytes=1000-"]);
  });

  it("waits with no internet, and goes on by itself once it's back", async () => {
    const { helper, net } = setUp();
    net.down = true;
    helper.get();
    await vi.waitFor(() => expect(helper.status().state).toBe("paused"));
    net.down = false;
    await ready(helper);
  });

  it("never fills the disk: says how much room it needs, and tries again", async () => {
    const { helper, net, disk } = setUp({ free: 1024 });
    helper.get();
    await vi.waitFor(() => expect(helper.status().state).toBe("no-space"));
    expect(helper.status().short).toBeGreaterThan(1024 ** 3 - 2048);
    expect(net.asked).toEqual([]);
    disk.free = 1e12;
    await ready(helper);
  });

  it("runs nothing that isn't what was published", async () => {
    const { helper, net, folder } = setUp();
    net.wrong = true;
    helper.get();
    await vi.waitFor(() => expect(helper.status().state).toBe("paused"));
    expect(readdirSync(folder)).toEqual([]);
  });

  it("falls back to the processor when the graphics chip can't run it", async () => {
    vi.stubEnv("FAIL_ON_GPU", "1");
    const { helper } = setUp();
    helper.get();
    await ready(helper);
    expect(await say(helper, "still here")).toBe("Named: still here");
    vi.unstubAllEnvs();
  });

  it("doesn't outlive the server that started it", async () => {
    const { helper } = setUp();
    helper.get();
    await ready(helper);
    await say(helper, "one");
    const engines = () => execFileSync("ps", ["-A", "-o", "args="]).toString().split("\n").filter((it) => it.includes(helperFolder(helper)) && !it.includes(" -e "));
    expect(engines()).toHaveLength(1);
    helper.stop();
    await vi.waitFor(() => expect(engines()).toEqual([]));
  });

  it("lets go of its memory when there's nothing to do, and comes back when there is", async () => {
    const { helper } = setUp();
    helper.get();
    await ready(helper);
    await say(helper, "one");
    await new Promise((done) => setTimeout(done, 250));
    expect(await say(helper, "two")).toBe("Named: two");
  });
});
