import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOCAL_COOKIE } from "../door";
import { mayHoldCopy } from "./door";
import { createEditor, type Editor } from "./editor";
import { createLook } from "./look";
import { VERSION } from "./program";

/** Stands in for code-server: the same flags and health check. It says back what it was sent, and echoes a live connection. */
const SERVER = `#!${process.execPath}
const http = require("node:http");
const args = process.argv.slice(2);
http.createServer((req, res) => {
  if (req.url === "/healthz") return res.end("{}");
  if (req.url.startsWith("/?page")) return res.end('<head><meta id="vscode-workbench-web-configuration" data-settings="{&quot;folder&quot;:&quot;/a &amp; b&quot;}"></head>');
  res.writeHead(200, { "content-security-policy": "object-src 'none'" });
  res.end(JSON.stringify({ url: req.url, cookie: req.headers.cookie, args, env: Object.keys(process.env) }));
}).on("upgrade", (req, socket) => {
  socket.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\n\\r\\n");
  socket.pipe(socket);
}).listen(args[args.indexOf("--socket") + 1]);
`;
const APP = "http://127.0.0.1:4000";
const KEY = "k".repeat(43);
const made: Editor[] = [];
afterEach(() => {
  for (const it of made.splice(0)) it.stop();
  vi.restoreAllMocks();
});

function setUp({ free = 1e12, wrong = false } = {}) {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const root = mkdtempSync(join(tmpdir(), "editor-"));
  mkdirSync(join(root, "code-server", "bin"), { recursive: true });
  writeFileSync(join(root, "code-server", "bin", "code-server"), SERVER);
  chmodSync(join(root, "code-server", "bin", "code-server"), 0o755);
  execFileSync("tar", ["-czf", "it.tgz", "code-server"], { cwd: root });
  const packed = readFileSync(join(root, "it.tgz"));
  const part = { url: "https://test/it", bytes: packed.length, sha256: createHash("sha256").update(packed).digest("hex") };
  const fetchFn = vi.fn(async () => new Response(new Uint8Array(wrong ? Buffer.alloc(packed.length, "x") : packed)));
  const folder = join(root, "kept");
  mkdirSync(folder);
  const web = join(root, "web");
  mkdirSync(join(web, "editor", "extension"), { recursive: true });
  mkdirSync(join(web, "assets"));
  writeFileSync(join(web, "editor", "extension", "package.json"), "{}");
  writeFileSync(join(web, "editor", "workbench.css"), "a{}");
  writeFileSync(join(web, "editor", "defaults.json"), '{"chat.disableAIFeatures":true}');
  writeFileSync(join(web, "assets", "geist-latin-wght-normal-x1.woff2"), "font");
  const editor = createEditor({ folder, copies: join(root, "tasks"), look: createLook(web), key: KEY, appOrigin: APP, fetchFn: fetchFn as typeof fetch, parts: { part, free: async () => free } });
  made.push(editor);
  return { editor, folder, fetchFn };
}
const whole = async (editor: Editor) => {
  await editor.get();
  await vi.waitFor(async () => expect((await editor.status()).state).toBe("ready"));
};

describe.skipIf(process.platform === "win32")("the editor for code mode", () => {
  it("counts a window as one on an agent's copy unless it's a plain folder apart from them", async () => {
    const root = mkdtempSync(join(tmpdir(), "copies-"));
    const copies = join(root, "tasks");
    mkdirSync(join(copies, "kept-1", "work"), { recursive: true });
    mkdirSync(join(root, "mine"));
    mkdirSync(join(root, "tasks-of-mine"));
    symlinkSync(join(copies, "kept-1"), join(root, "link"));
    const holds = (asked: Record<string, string>) => mayHoldCopy(copies, new URLSearchParams(asked));
    for (const mine of ["mine", "tasks-of-mine"]) expect(await holds({ folder: join(root, mine) })).toBe(false);
    for (const at of [join(copies, "kept-1", "work"), copies, root, "/", join(root, "link", "work"), join(root, "mine", "..", "tasks")]) expect(await holds({ folder: at }), at).toBe(true);
    expect(await holds({})).toBe(true);
    expect(await holds({ folder: join(root, "mine"), workspace: "/x" })).toBe(true);
  });

  it("is downloaded only when asked for, and only as it was published", async () => {
    const { editor, folder, fetchFn } = setUp();
    expect(await editor.status()).toMatchObject({ state: "absent" });
    expect(await editor.open("/repo")).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
    await whole(editor);
    expect(existsSync(join(folder, "program", VERSION, "bin", "code-server"))).toBe(true);
    expect(existsSync(join(folder, "program", "download.tgz"))).toBe(false);

    const bad = setUp({ wrong: true });
    await bad.editor.get();
    await vi.waitFor(async () => expect((await bad.editor.status()).state).toBe("paused"));
    expect(existsSync(join(bad.folder, "program", VERSION))).toBe(false);
  });

  it("says how much room it needs instead of filling the disk", async () => {
    const { editor, fetchFn } = setUp({ free: 1e9 });
    expect(await editor.get()).toMatchObject({ state: "no-space", short: expect.any(Number) });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("opens a folder at an address of its own, for the app's window alone, and never shows the editor the app's key", async () => {
    const { editor } = setUp();
    await whole(editor);
    vi.stubEnv("PASSWORD", "secret");
    const opened = new URL((await editor.open("/my repo"))!);
    vi.unstubAllEnvs();
    expect(opened.searchParams.get("folder")).toBe("/my repo");
    const url = new URL("/said", opened);
    const get = (headers: Record<string, string>) => fetch(url, { headers });
    expect((await get({})).status).toBe(403);
    expect((await get({ cookie: `${LOCAL_COOKIE}=${"x".repeat(43)}` })).status).toBe(403);
    // Another page on this computer, with the window's cookie: a browser sends it to every port.
    expect((await get({ cookie: `${LOCAL_COOKIE}=${KEY}`, origin: "http://127.0.0.1:9999" })).status).toBe(403);
    const answer = await get({ cookie: `theme=dark; ${LOCAL_COOKIE}=${KEY}` });
    expect(answer.headers.get("content-security-policy")).toBe(`object-src 'none', frame-ancestors 'self' ${APP}`);
    const heard = (await answer.json()) as { cookie: string; args: string[]; env: string[] };
    expect(heard.cookie).toBe("theme=dark");
    expect(heard.args).toEqual(expect.arrayContaining(["--auth", "none", "--socket-mode", "600", "--disable-proxy", "--disable-telemetry"]));
    expect(heard.env).not.toContain("PASSWORD");

    const live = (cookie: string) =>
      new Promise<string>((done) => {
        let said = "";
        const socket = connect(Number(url.port), "127.0.0.1", () => socket.write(`GET / HTTP/1.1\r\nHost: ${url.host}\r\nOrigin: ${url.origin}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nCookie: ${cookie}\r\n\r\n`));
        socket.on("data", (it) => {
          said += String(it);
          if (said.endsWith("\r\n\r\n") && said.includes("101")) socket.write("hello");
          if (said.endsWith("hello")) socket.destroy();
        });
        socket.on("close", () => done(said));
      });
    expect(await live(`${LOCAL_COOKIE}=nope`)).toContain("403");
    expect(await live(`${LOCAL_COOKIE}=${KEY}`)).toMatch(/101[^]*hello$/);
  });

  it("puts Unicron's themes in its copy, and its styles and settings in the page", async () => {
    const { editor, folder } = setUp();
    await whole(editor);
    const { origin } = new URL((await editor.open("/a", true))!);
    expect(existsSync(join(folder, "program", VERSION, "lib", "vscode", "extensions", "warpcore", "package.json"))).toBe(true);
    const get = (path: string) => fetch(origin + path, { headers: { cookie: `${LOCAL_COOKIE}=${KEY}` } });
    const page = await (await get("/?page&look=dark&folder=/mine")).text();
    expect(page).toContain('<link rel="stylesheet" href="/_warpcore/workbench.css"><script src="/_warpcore/code.js" data-app="http://127.0.0.1:4000"></script></head>');
    const settings = /data-settings="([^"]*)"/.exec(page)![1]!.replaceAll("&quot;", '"').replaceAll("&amp;", "&");
    expect(JSON.parse(settings)).toMatchObject({ folder: "/a & b", configurationDefaults: { "chat.disableAIFeatures": true, "workbench.colorTheme": "Unicron Dark", "security.workspace.trust.enabled": false } });
    // A folder an agent works in: nothing there runs by itself.
    expect(await (await get(`/?page&folder=${join(folder, "..", "tasks", "kept-1", "work")}`)).text()).toContain("&quot;security.workspace.trust.enabled&quot;:true");
    expect(await (await get("/_warpcore/workbench.css")).text()).toBe("a{}");
    expect(await (await get("/_warpcore/geist-latin.woff2")).text()).toBe("font");
    // Any other name is VS Code's to answer, never a file of ours.
    expect(await (await get("/_warpcore/defaults.json")).json()).toMatchObject({ url: "/_warpcore/defaults.json" });
    expect((await fetch(`${origin}/_warpcore/workbench.css`)).status).toBe(403);
  });

  it("starts once for windows opened together, and is gone after it's stopped", async () => {
    const { editor } = setUp();
    await whole(editor);
    const [a, b] = await Promise.all([editor.open("/a"), editor.open("/b")]);
    expect(new URL(a!).origin).toBe(new URL(b!).origin);
    editor.stop();
    await vi.waitFor(async () => expect(await fetch(a!).then(() => true, () => false)).toBe(false));
  });
});
