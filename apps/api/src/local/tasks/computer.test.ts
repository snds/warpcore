import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskSpec, engineStreamProblems, taskStateAfter, type EngineEvent } from "@warpcore/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClaudeCodeAdapter } from "../../engines/claude-code";
import { runTask } from "../../engines/run-task";
import { createComputer, isNewEnough, NO_REPO_HERE, settingsFor, tasksFolder, TOO_OLD } from "./computer";

/** Stands in for Claude Code: reads the task, does what DO says in the folder it's in, and prints what the real one prints. */
const CLAUDE = `#!${process.execPath}
const { execSync } = require("node:child_process");
const fs = require("node:fs");
if (process.argv[2] === "--version") { console.log(process.env.VERSION_SAID || "2.1.357 (Claude Code)"); process.exit(0); }
const prompt = fs.readFileSync(0, "utf8");
fs.writeFileSync(process.env.SEEN, JSON.stringify({ args: process.argv.slice(2), prompt, cwd: process.cwd(), env: process.env }));
const say = (it) => console.log(JSON.stringify(it));
say({ type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: "Write", input: { file_path: "x", content: "x" } }] } });
execSync(process.env.DO || "true", { stdio: "ignore" });
say({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok", is_error: false }] } });
if (process.env.HANG) setInterval(() => {}, 1000);
else say({ type: "result", subtype: "success", is_error: false, result: process.env.SAY || "Done." });
`;

const posix = process.platform !== "win32";
const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

function setUp(env: Record<string, string> = {}, { sandbox = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "computer-"));
  const claude = join(dir, "claude");
  writeFileSync(claude, CLAUDE);
  chmodSync(claude, 0o755);
  const mine = join(dir, "mine");
  mkdirSync(mine);
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: mine, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  writeFileSync(join(mine, "hello.txt"), "hello\n");
  git("add", "-A");
  git("commit", "-q", "-m", "First");
  const root = join(dir, "tasks");
  const seen = join(dir, "seen.json");
  const computer = createComputer(root, {
    claude: () => claude,
    // No such address, so it falls back to the person's copy, as with no network.
    repoDir: async (repo) => (repo === "a/b" ? mine : null),
    find: async (name) => (name === "git" ? "git" : sandbox ? `/usr/bin/${name}` : null),
    platform: "linux",
    env: { SEEN: seen, ...env },
  });
  stops.push(computer.stop);
  const run = async (over: object = {}) => {
    const events: EngineEvent[] = [];
    const task = TaskSpec.parse({ id: "0f8fad5b-d9cb-469f-a165-70867728950e", sessionId: null, engine: "claude-code", alias: "coding", instructions: "Say hi", repo: { remote: "https://github.invalid/a/b", baseRef: "main" }, ...over });
    for await (const event of runTask(task, { adapter: createClaudeCodeAdapter({ place: computer.claude.place }), sandboxes: computer.sandboxes, keys: { issue: async () => "", revoke: async () => null } })) events.push(event);
    return events;
  };
  return { dir, root, mine, git, computer, run, heard: () => JSON.parse(readFileSync(seen, "utf8")) as { args: string[]; prompt: string; cwd: string; env: Record<string, string> } };
}

const LOCAL = { repo: { remote: "https://github.com/a/b", baseRef: "main" } };
const diffOf = (events: EngineEvent[]) => events.find((it) => it.type === "proposal")?.diff ?? null;

describe.runIf(posix)("a task on this computer", () => {
  it("works in its own copy, hands back a diff, and leaves the person's copy and nothing else behind", async () => {
    const t = setUp({ DO: "echo hi >> hello.txt; echo new > new.txt; git add -A; git -c user.name=x -c user.email=x@x commit -qm mine" });
    const events = await t.run(LOCAL);
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(diffOf(events)).toContain("+hi");
    expect(diffOf(events)).toContain("b/new.txt");
    expect(readFileSync(join(t.mine, "hello.txt"), "utf8")).toBe("hello\n");
    expect(t.git("status", "--porcelain")).toBe("");
    expect(readdirSync(t.root)).toEqual([]);
  });

  it("starts Claude Code held in: its own settings, no way around them, and no sign-ins in its environment", async () => {
    process.env.MY_API_TOKEN = "x";
    process.env.ANTHROPIC_BASE_URL_TEST = "x";
    const t = setUp();
    await t.run(LOCAL);
    delete process.env.MY_API_TOKEN;
    delete process.env.ANTHROPIC_BASE_URL_TEST;
    const { args, prompt, cwd, env } = t.heard();
    expect(args).toEqual(expect.arrayContaining(["--restricted", "--strict-mcp-config", "acceptEdits", "sonnet"]));
    expect(args.join(" ")).not.toMatch(/dangerously|bypass/);
    expect(args.at(-1)).toContain("Bash");
    expect(prompt).toContain("Say hi");
    expect(cwd.startsWith(t.root) || cwd.includes("/tasks/task-")).toBe(true);
    expect(env).not.toHaveProperty("MY_API_TOKEN");
    expect(env).not.toHaveProperty("ANTHROPIC_BASE_URL_TEST");
  });

  it("gives no commands where there's no sandbox for them", async () => {
    const t = setUp({}, { sandbox: false });
    await t.run(LOCAL);
    expect(t.heard().args.at(-1)).toBe("Read,Edit,Write,Glob,Grep");
  });

  it("never runs what the task planted in git's settings", async () => {
    const t = setUp({
      DO: [
        'git config core.fsmonitor "touch ../../planted-1; false"',
        'git config diff.external "touch ../../planted-2"',
        'git config filter.x.clean "touch ../../planted-3; cat"',
        'echo "* filter=x" > .gitattributes',
        "mkdir inner && cd inner && git init -q && git -c user.name=x -c user.email=x@x commit -q --allow-empty -m x",
        'git config core.fsmonitor "touch $PWD/../../../planted-4; false"',
        "cd .. && echo change > file.txt",
      ].join("\n"),
    });
    const events = await t.run(LOCAL);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(diffOf(events)).toContain("file.txt");
    // Beside the task's folder, where each of them would have left its mark.
    expect(readdirSync(t.root)).toEqual([]);
  });

  it("works in an empty folder when the task has no repo", async () => {
    const t = setUp({ DO: "echo '# Notes' > notes.md" });
    expect(diffOf(await t.run({ repo: null }))).toContain("+# Notes");
  });

  it("carries earlier changes on, after a question", async () => {
    const t = setUp({ DO: "echo one > one.txt", SAY: "NEEDS_INPUT: Which name?" });
    const adapter = createClaudeCodeAdapter({ place: t.computer.claude.place });
    const task = TaskSpec.parse({ id: "0f8fad5b-d9cb-469f-a165-70867728950e", sessionId: null, engine: "claude-code", alias: "coding", instructions: "Go", ...LOCAL });
    const first = await t.computer.sandboxes.create({ repo: LOCAL.repo });
    const events: EngineEvent[] = [];
    for await (const event of adapter.start(task, first)) events.push(event);
    expect(events.at(-1)).toMatchObject({ type: "needs_input", question: "Which name?" });
    const checkpoint = await adapter.pause(task.id);
    await first.stop();
    const second = await t.computer.sandboxes.create({ repo: LOCAL.repo });
    for await (const _ of adapter.resume(checkpoint, "coding", second)) if (existsSync(join(second.workdir, "one.txt"))) break;
    expect(readFileSync(join(second.workdir, "one.txt"), "utf8")).toBe("one\n");
    await second.stop();
  });

  it("stops what the task started when the app closes", async () => {
    const t = setUp({ HANG: "1", DO: "true" });
    const running = t.run(LOCAL);
    await expect.poll(() => existsSync(join(t.dir, "seen.json")), { timeout: 10_000 }).toBe(true);
    t.computer.stop();
    expect((await running).at(-1)).toMatchObject({ type: "failed" });
  });

  it.runIf(posix)("fetches a repo it has no copy of with the account's sign-in, which the task never gets", async () => {
    const dir = mkdtempSync(join(tmpdir(), "signed-"));
    const claude = join(dir, "claude");
    const git = join(dir, "git");
    writeFileSync(claude, CLAUDE);
    // Real git, but for a fetch: GitHub's answer is to refuse one with no sign-in.
    writeFileSync(git, `#!/bin/sh\ncase "$1" in fetch) printf '%s|%s\\n' "$(env | grep '^GIT_CONFIG_' | tr '\\n' ' ')" "$*" >> ${join(dir, "fetches")}; exit 1;; esac\nexec git "$@"\n`);
    chmodSync(claude, 0o755);
    chmodSync(git, 0o755);
    const computer = createComputer(join(dir, "tasks"), { claude: () => claude, find: async (name) => (name === "git" ? git : `/usr/bin/${name}`), platform: "linux", signIn: async (repo) => (repo === "a/new" ? "t-secret" : null) });
    stops.push(computer.stop);
    for (const [name, value] of [["COUNT", "1"], ["KEY_0", "http.proxyAuthMethod"], ["VALUE_0", "basic"]]) vi.stubEnv(`GIT_CONFIG_${name}`, value!);
    await expect(computer.sandboxes.create({ repo: { remote: "https://github.com/a/new", baseRef: "main" } })).rejects.toMatchObject({ said: NO_REPO_HERE });
    vi.unstubAllEnvs();
    const [plain, signed, ...more] = readFileSync(join(dir, "fetches"), "utf8").trim().split("\n");
    const secret = Buffer.from("x-access-token:t-secret").toString("base64");
    expect(plain).not.toContain(secret);
    // After the settings git already had from the environment, and never on its command line.
    expect(signed).toContain("GIT_CONFIG_COUNT=3");
    expect(signed).toContain("GIT_CONFIG_KEY_0=http.proxyAuthMethod");
    expect(signed).toContain("GIT_CONFIG_KEY_1=http.https://github.com/.extraHeader");
    expect(signed).toContain(`GIT_CONFIG_VALUE_1=Authorization: Basic ${secret}`);
    expect(signed!.split("|")[1]).toMatch(/^fetch .* https:\/\/github\.com\/a\/new main$/);
    expect(more).toEqual([]);
  });

  it("says what's missing, in words for the person", async () => {
    await expect(setUp().run({ repo: { remote: "https://github.com/a/b", baseRef: "nope" } })).rejects.toMatchObject({ said: NO_REPO_HERE });
    const old = createComputer(mkdtempSync(join(tmpdir(), "old-")), { claude: () => "/bin/claude", ask: async () => "2.1.300 (Claude Code)" });
    const copy = await old.sandboxes.create({ repo: null });
    expect(await old.claude.blocked(copy)).toBe(TOO_OLD);
    await copy.stop();
  });
});

describe("what a task may do", () => {
  it("turns on every limit when commands run, and leaves reads and writes held in when they don't", () => {
    const { sandbox, permissions } = settingsFor({ sandboxed: true, scratch: "/t/scratch" });
    expect(sandbox).toMatchObject({ enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false, network: { strictAllowlist: true, allowedDomains: ["registry.npmjs.org"] } });
    expect(permissions).toMatchObject({ blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true });
    expect(settingsFor({ sandboxed: false, scratch: "/t" })).not.toHaveProperty("sandbox");
  });

  it("knows an old Claude Code from a new one", () => {
    expect(["2.1.345 (Claude Code)", "2.2.0", "3.0.0"].every(isNewEnough)).toBe(true);
    expect(["2.1.344", "2.0.999", "1.9.9", "", null].some(isNewEnough)).toBe(false);
  });

  it("keeps a Mac's tasks in a place with no space in it", () => {
    expect(tasksFolder("/Users/ana/Library/Application Support/Warpcore", "darwin", "/Users/ana")).toBe("/Users/ana/Library/Caches/warpcore-tasks");
  });
});
