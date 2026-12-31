import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commandsHold, createCommandDoor, type Place, type Run, runIn } from "./commands";

/** Some Linux systems have the sandbox's programs and don't let them work. On a Mac it's always there. */
const works = (file: string, args: string[]) => spawnSync(file, args, { stdio: "ignore" }).status === 0;
const held = process.platform === "darwin" || (process.platform === "linux" && works("which", ["socat", "rg"]) && works("bwrap", ["--unshare-user", "--unshare-net", "--ro-bind", "/", "/", "true"]));
const never = new AbortController().signal;

function place(): Place & { dir: string; secret: string } {
  const dir = mkdtempSync(join(tmpdir(), "commands-"));
  const home = join(dir, "home");
  const [work, scratch, tools] = [join(dir, "task", "work"), join(dir, "task", "scratch"), join(home, ".tools")];
  for (const it of [work, scratch, tools, join(home, "grok")]) mkdirSync(it, { recursive: true });
  writeFileSync(join(home, "mine.txt"), "mine");
  writeFileSync(join(tools, "tool.txt"), "tool");
  writeFileSync(join(dir, "task", "note.md"), "note");
  return { dir, home, work, scratch, secrets: [join(home, "grok"), dir], secret: join(home, "grok", "auth.json"), toolchains: [".tools", ".not-here"], env: { PATH: process.env.PATH, HOME: home } };
}

describe.runIf(held)("a command Warpcore runs in a task's copy", () => {
  it("runs there, writes there, and gives back what it said", async () => {
    const it = place();
    writeFileSync(join(it.work, "sum.test.mjs"), `import test from "node:test"; test("adds", () => { if (1 + 1 !== 2) throw new Error("no"); });`);
    const ran = await runIn(it, "node --test && echo made > new.txt && echo x > $TMPDIR/scratch.txt", never);
    expect(ran).toMatchObject({ code: 0, text: expect.stringContaining("pass 1") });
    expect(readFileSync(join(it.work, "new.txt"), "utf8")).toBe("made\n");
    expect(existsSync(join(it.scratch, "scratch.txt"))).toBe(true);
    expect(await runIn(it, "echo it\\'s broken >&2; exit 3", never)).toEqual({ code: 3, text: "it's broken\n", out: "" });
    expect(await runIn(it, "cat; pwd", never, "given")).toMatchObject({ code: 0, out: `given${it.work}\n` });
  }, 20_000);

  it("reads the tools a repo needs, and nothing else of the person's", async () => {
    const it = place();
    writeFileSync(it.secret, "sign-in");
    symlinkSync(it.secret, join(it.work, "link"));
    expect((await runIn(it, "cat $HOME/.tools/tool.txt", never)).out).toBe("tool");
    for (const file of ["$HOME/mine.txt", "$HOME/grok/auth.json", "link", "../note.md"]) expect(await runIn(it, `cat ${file} 2>/dev/null`, never), file).toMatchObject({ code: 1, text: "" });
  }, 20_000);

  it("can't write beside the copy, or reach this computer or a site that isn't npm's", async () => {
    const it = place();
    const server = createServer((_, res) => res.end("reached"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await runIn(it, "echo x > ../beside.txt; echo x > $HOME/mine.txt; echo x > $HOME/.tools/tool.txt", never);
    expect([existsSync(join(it.dir, "task", "beside.txt")), readFileSync(join(it.home!, "mine.txt"), "utf8"), readFileSync(join(it.home!, ".tools", "tool.txt"), "utf8")]).toEqual([false, "mine", "tool"]);
    const reach = (url: string) => runIn(it, `node -e 'fetch("${url}").then(async (it) => console.log(await it.text()), () => console.log("refused"))'`, never);
    expect((await reach(`http://127.0.0.1:${port}/`)).out).toBe("refused\n");
    const proxied = await runIn(it, `node -e 'const p = new URL(process.env.HTTP_PROXY); require("http").request({ host: p.hostname, port: p.port, path: "http://example.com/", headers: { "proxy-authorization": "Basic " + Buffer.from(decodeURIComponent(p.username) + ":" + p.password).toString("base64") } }, (r) => console.log(r.statusCode)).end()'`, never);
    expect(proxied.out).toBe("403\n");
    server.close();
  }, 20_000);

  it("ends when it's told to, with what it started", async () => {
    const it = place();
    const stop = new AbortController();
    const running = runIn(it, "(sleep 4; echo late > late.txt) & echo on > on.txt; sleep 30", stop.signal);
    await vi.waitFor(() => expect(existsSync(join(it.work, "on.txt"))).toBe(true), 10_000);
    stop.abort();
    await running;
    // One that leaves something running doesn't wait for it.
    const began = Date.now();
    expect((await runIn(it, "sleep 30 & echo done", never)).out).toBe("done\n");
    expect(Date.now() - began).toBeLessThan(10_000);
    await new Promise((resolve) => setTimeout(resolve, 4_500));
    expect(existsSync(join(it.work, "late.txt"))).toBe(false);
  }, 40_000);

  it("knows that the limits hold, and when one doesn't", async () => {
    const it = place();
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const asked = { place: it, secret: join(it.home!, "grok", "try"), outside: join(it.dir, "task", "outside"), port: (server.address() as AddressInfo).port };
    expect(await commandsHold({ ...asked, run: (command, signal) => runIn(it, command, signal) })).toBe(true);
    expect(await commandsHold({ ...asked, run: (command, signal) => runIn({ ...it, secrets: [], home: join(it.dir, "else"), scratch: join(it.home!, "grok") }, command, signal) })).toBe(false);
    expect(await commandsHold({ ...asked, run: async () => ({ code: 0, text: "held", out: "held" }) })).toBe(true);
    expect(existsSync(asked.secret)).toBe(false);
    server.close();
  }, 30_000);
});

const doors: { stop: () => void }[] = [];
afterEach(() => doors.splice(0).forEach((it) => it.stop()));
const open = async (run: Run) => {
  const door = createCommandDoor();
  doors.push(door);
  const { pass, end } = door.let(run);
  const url = `http://127.0.0.1:${await door.port()}/`;
  const ask = async (method: string, params?: object, bearer = pass) => {
    const answer = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${bearer}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return { status: answer.status, body: answer.status === 200 ? ((await answer.json()) as { result?: { content?: { text: string }[]; isError?: boolean; tools?: { name: string }[] }; error?: object }) : null };
  };
  const call = async (given: object, name = "run_command") => (await ask("tools/call", { name, arguments: given })).body!.result!;
  const said = async (given: object, name?: string) => (await call(given, name)).content![0]!.text;
  return { ask, call, said, end };
};

describe.runIf(held)("reading and changing a file where commands run", () => {
  it("writes, reads, and changes it", async () => {
    const it = place();
    const { said, call } = await open((command, signal, input) => runIn(it, command, signal, input));
    const text = "it's \"one\"\ntwo $HOME `x`\n\nthrée\n";
    expect(await said({ file_path: "src/new file's.txt", content: text }, "write_file")).toBe("Done.");
    expect(readFileSync(join(it.work, "src", "new file's.txt"), "utf8")).toBe(text);
    expect(await said({ file_path: join(it.work, "src/new file's.txt") }, "read_file")).toBe("1\tit's \"one\"\n2\ttwo $HOME `x`\n3\t\n4\tthrée");
    expect(await said({ file_path: "src/new file's.txt", offset: 2, limit: 1 }, "read_file")).toBe("2\ttwo $HOME `x`\n\n[4 lines in all. The next is 3.]");
    // Two at once both count.
    await Promise.all([["one", "$& 1"], ["two", "2"]].map(([old_string, new_string]) => call({ file_path: "src/new file's.txt", old_string, new_string }, "edit_file")));
    expect(readFileSync(join(it.work, "src", "new file's.txt"), "utf8")).toBe("it's \"$& 1\"\n2 $HOME `x`\n\nthrée\n");
  }, 20_000);

  it("says why it can't, and never follows a link out", async () => {
    const it = place();
    writeFileSync(it.secret, "sign-in");
    symlinkSync(it.secret, join(it.work, "link"));
    writeFileSync(join(it.work, "twice.txt"), "a b a");
    writeFileSync(join(it.work, "large.txt"), "x".repeat(1_000_001));
    writeFileSync(join(it.work, "picture.png"), Buffer.from([0x89, 0x50, 0xff, 0x61]));
    const { call, said } = await open((command, signal, input) => runIn(it, command, signal, input));
    expect(await said({ file_path: "gone.txt" }, "read_file")).toContain("No such file");
    expect(await said({ file_path: "large.txt" }, "read_file")).toContain("too large");
    expect(await said({ file_path: "twice.txt", old_string: "a", new_string: "c" }, "edit_file")).toContain("2 times");
    expect(await said({ file_path: "twice.txt", old_string: "z", new_string: "c" }, "edit_file")).toContain("isn't in the file");
    expect(await said({ file_path: "picture.png", old_string: "a", new_string: "c" }, "edit_file")).toContain("isn't plain text");
    for (const [name, more] of [["read_file", {}], ["write_file", { content: "x" }], ["edit_file", { old_string: "sign", new_string: "x" }]] as const) {
      const { isError, content } = await call({ file_path: "link", ...more }, name);
      expect([name, isError, content![0]!.text.includes("sign-in")]).toEqual([name, true, false]);
    }
    expect(readFileSync(it.secret, "utf8")).toBe("sign-in");
  }, 30_000);
});

describe("the door an agent asks at", () => {
  it("opens only what a pass was given, until it ends", async () => {
    const door = createCommandDoor();
    doors.push(door);
    const kit = { note: "", tools: [{ name: "use_tool", description: "Uses it.", inputSchema: { type: "object" }, use: async (given: unknown) => ({ text: JSON.stringify(given) }) }] };
    const { pass, end, give } = door.let(null, kit);
    const ask = async (method: string, params?: object) => (await fetch(`http://127.0.0.1:${await door.port()}/`, { method: "POST", headers: { authorization: `Bearer ${pass}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((it) => (it.ok ? it.json() : it.status))) as { result?: { tools?: { name: string }[]; content?: { text: string }[] }; error?: object };
    expect((await ask("tools/list")).result!.tools!.map((it) => it.name)).toEqual(["use_tool"]);
    expect((await ask("tools/call", { name: "use_tool", arguments: { a: 1 } })).result!.content![0]!.text).toBe('{"a":1}');
    // Its own commands run in its own sandbox, never here.
    expect((await ask("tools/call", { name: "run_command", arguments: { command: "true" } })).error).toBeDefined();
    give(null);
    expect((await ask("tools/call", { name: "use_tool" })).error).toBeDefined();
    end();
    expect(await ask("tools/list")).toBe(403);
  });

  it("offers its tools, and says how a command went", async () => {
    const run = vi.fn<Run>(async (command) => (command === "npm test" ? { code: 0, text: "3 passed\n", out: "" } : { code: 2, text: "1 failed\n", out: "" }));
    const { ask, call } = await open(run);
    expect((await ask("tools/list")).body!.result!.tools!.map((it) => it.name)).toEqual(["run_command", "read_file", "write_file", "edit_file"]);
    expect(await call({ command: "npm test" })).toEqual({ isError: false, content: [{ type: "text", text: "3 passed" }] });
    expect(await call({ command: "npm run lint" })).toEqual({ isError: true, content: [{ type: "text", text: "1 failed\n\nExit code 2" }] });
    expect((await ask("server/discover")).body!.error).toBeDefined();
    expect((await call({ command: "x", timeout_seconds: 99_999 })).isError).toBe(true);
    // What it was given isn't said back: it may have come from a file.
    expect(JSON.stringify(await call({ secret: "sign-in" }))).not.toContain("sign-in");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("shortens what's long, keeping how it ended", async () => {
    const { said } = await open(async () => ({ code: 0, text: `first\n${"x\n".repeat(20_000)}the end\n`, out: "" }));
    const text = await said({ command: "x" });
    expect(text.length).toBeLessThan(17_000);
    expect(text).toMatch(/^first\nx\n[^]*characters left out[^]*the end$/);
  });

  it("stops a command that takes too long", async () => {
    const { call } = await open((_, signal) => new Promise((resolve) => signal.addEventListener("abort", () => resolve({ code: -1, text: "half", out: "" }))));
    expect(await call({ command: "sleep 9", timeout_seconds: 0.05 })).toEqual({ isError: true, content: [{ type: "text", text: "half\n\nStopped after 0.05 seconds." }] });
  });

  it("answers no one without a pass, and none once its work has ended", async () => {
    const run = vi.fn<Run>(async () => ({ code: 0, text: "", out: "" }));
    const { ask, end } = await open(run);
    const call = ["tools/call", { name: "run_command", arguments: { command: "x" } }] as const;
    expect((await ask(...call, "guess")).status).toBe(403);
    end();
    expect((await ask(...call)).status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });
});
