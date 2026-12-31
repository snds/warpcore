import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskSpec, engineStreamProblems, taskStateAfter, type EngineEvent } from "@warpcore/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captureDiff, createClaudeCodeAdapter } from "../../engines/claude-code";
import { runTask } from "../../engines/run-task";
import { composeTaskFile } from "../../engines/task-file";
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

function setUp(env: Record<string, string> = {}, { sandbox = true, withApps = false } = {}) {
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
    withApps,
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
  it("works in its own copy, hands back a diff, and leaves the person's copy alone", async () => {
    const t = setUp({ DO: "echo hi >> hello.txt; echo new > new.txt; git add -A; git -c user.name=x -c user.email=x@x commit -qm mine" });
    const events = await t.run(LOCAL);
    expect(engineStreamProblems(events)).toEqual([]);
    expect(taskStateAfter(events)).toBe("awaiting_approval");
    expect(diffOf(events)).toContain("+hi");
    expect(diffOf(events)).toContain("b/new.txt");
    expect(readFileSync(join(t.mine, "hello.txt"), "utf8")).toBe("hello\n");
    expect(t.git("status", "--porcelain")).toBe("");
    await t.computer.sandboxes.keepOnly!([]);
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
    expect(cwd.startsWith(t.root) || cwd.includes("/tasks/kept-")).toBe(true);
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
    expect(readdirSync(t.root)).toEqual([expect.stringMatching(/^kept-/)]);
    expect(readdirSync(join(t.root, readdirSync(t.root)[0]!)).sort()).toEqual(["review.git", "whole.json", "work"]);
  });

  it("reaches the person's apps with a pass that commands can't read and that ends with the work", async () => {
    const t = setUp({ DO: "cp ../apps.json ../../apps-seen.json; cp ../settings.json ../../settings-seen.json; cp ../note.md ../../note-seen.md" }, { withApps: true });
    const asked = vi.fn(async () => ({ note: "Apps are here.", tools: [{ name: "find_tools", description: "Finds.", inputSchema: { type: "object" }, use: async () => ({ text: "found" }) }] }));
    t.computer.equip(asked);
    await t.run(LOCAL);
    expect(asked).toHaveBeenCalledWith("0f8fad5b-d9cb-469f-a165-70867728950e");
    const { args, env } = t.heard();
    const seen = (name: string) => readFileSync(join(t.root, `${name}-seen.${name === "note" ? "md" : "json"}`), "utf8");
    const { url, headers } = (JSON.parse(seen("apps")) as { mcpServers: { warpcore: { url: string; headers: { Authorization: string } } } }).mcpServers.warpcore;
    const file = args[args.indexOf("--mcp-config") + 1]!;
    expect(args[args.indexOf("--allowedTools") + 1]).toBe("mcp__warpcore__find_tools");
    expect(args).toContain("--strict-mcp-config");
    expect((JSON.parse(seen("settings")) as ReturnType<typeof settingsFor>).sandbox!.filesystem.denyRead).toEqual([file]);
    expect(seen("note")).toContain("Apps are here.");
    expect(JSON.stringify([args, env])).not.toContain(headers.Authorization.slice(7));
    expect((await fetch(url, { method: "POST", headers, body: "{}" })).status).toBe(403);
    expect(existsSync(file)).toBe(false);
  });

  it("goes on without them when they can't be read", async () => {
    const t = setUp({}, { withApps: true });
    t.computer.equip(async () => Promise.reject(new Error("no")));
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    expect((await t.run(LOCAL)).at(-1)!.type).not.toBe("failed");
    expect(t.heard().args).not.toContain("--mcp-config");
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

  describe("between runs", () => {
    const SAME = { keep: "0f8fad5b-d9cb-469f-a165-70867728950e", repo: LOCAL.repo };
    const read = async (it: AsyncIterable<{ type: string; text?: string }>) => {
      let text = "";
      for await (const part of it) if (part.type === "stdout") text += part.text;
      return text.trim();
    };
    /** A run that changed a file, made one, and installed something. */
    const worked = async (t: ReturnType<typeof setUp>, file = "work.txt", text = "work\n") => {
      const first = await t.computer.sandboxes.create(SAME);
      writeFileSync(join(first.workdir, file), text);
      writeFileSync(join(first.workdir, ".gitignore"), "installed\n");
      writeFileSync(join(first.workdir, "installed"), "x");
      execFileSync("git", ["config", "core.fsmonitor", "touch ../../planted"], { cwd: first.workdir });
      await first.stop();
      return first;
    };
    const move = (t: ReturnType<typeof setUp>, file: string, text: string) => {
      writeFileSync(join(t.mine, file), text);
      t.git("add", "-A");
      t.git("commit", "-q", "-m", "Moved on");
    };

    it("keeps the copy, with what was installed and without the task's own git settings", async () => {
      const t = setUp();
      const first = await worked(t);
      expect(existsSync(join(first.workdir, ".git"))).toBe(false);
      const second = await t.computer.sandboxes.create(SAME);
      expect(second.hasWork).toBe(true);
      expect(second.workdir).toBe(first.workdir);
      expect(readFileSync(join(second.workdir, "installed"), "utf8")).toBe("x");
      expect(readFileSync(join(second.workdir, ".git", "config"), "utf8")).not.toContain("planted");
      await second.stop();
      expect(readdirSync(t.root)).toEqual([`kept-${SAME.keep}`]);
    });

    it("takes a line changed in a file nobody else has read", async () => {
      const t = setUp();
      const first = await worked(t);
      await t.computer.sandboxes.change!(SAME.keep, { path: "work.txt", edit: (text) => text.replace("work", "mine") });
      expect(readFileSync(join(first.workdir, "work.txt"), "utf8")).toBe("mine\n");
      await t.computer.sandboxes.change!(SAME.keep, { path: "work.txt", edit: () => null });
      expect(readdirSync(t.root)).toEqual([]);
    });

    it("takes a change made by hand, and keeps what was installed", async () => {
      const t = setUp();
      const first = await worked(t);
      await t.computer.sandboxes.change!(SAME.keep, { path: "work.txt", before: "work\n", after: "mine\n" });
      const second = await t.computer.sandboxes.create(SAME);
      expect(second.hasWork).toBe(true);
      expect(readFileSync(join(first.workdir, "work.txt"), "utf8")).toBe("mine\n");
      expect(existsSync(join(second.workdir, "installed"))).toBe(true);
      expect((await captureDiff(second, "HEAD")).diff).toContain("+mine");
      await second.stop();
    });

    it("opens for the person, and their work there is part of the changes", async () => {
      const t = setUp();
      const first = await worked(t);
      const { sandboxes } = t.computer;
      // Never opened: nothing in it is the person's.
      expect(await sandboxes.byHand!(SAME.keep)).toBeNull();
      const open = () => sandboxes.openCopy!(SAME.keep, { repo: SAME.repo, diff: "" });
      const dir = (await open())!;
      expect(dir).toBe(realpathSync(first.workdir));
      expect(existsSync(join(dir, ".git"))).toBe(false);
      expect(await sandboxes.byHand!(SAME.keep)).toBeNull();

      writeFileSync(join(dir, "work.txt"), "mine\n");
      writeFileSync(join(dir, "new.txt"), "new\n");
      const work = (await sandboxes.byHand!(SAME.keep))!;
      expect(work.diff).toContain("+mine");
      expect(work.diff).toContain("+++ b/new.txt");
      // Until it's kept, it's still to be taken in.
      expect(await sandboxes.byHand!(SAME.keep)).not.toBeNull();
      await work.keep();
      expect(await sandboxes.byHand!(SAME.keep)).toBeNull();

      // Saved as the next run starts: the agent finds it there, and has the copy to itself.
      writeFileSync(join(dir, "late.txt"), "late\n");
      const second = await sandboxes.create(SAME);
      expect(second.hasWork).toBe(true);
      expect(await open()).toBeNull();
      expect(await sandboxes.byHand!(SAME.keep)).toBeNull();
      expect((await captureDiff(second, "HEAD")).diff).toContain("+late");
      await second.stop();
      expect(await open()).toBe(dir);
    });

    it("is made again from the changes when it's gone, and not opened without them", async () => {
      const t = setUp();
      const first = await worked(t);
      const { diff } = await (async () => {
        const again = await t.computer.sandboxes.create(SAME);
        const it = await captureDiff(again, "HEAD");
        await again.stop();
        return it;
      })();
      rmSync(join(first.workdir, "..", "whole.json"));
      const dir = (await t.computer.sandboxes.openCopy!(SAME.keep, { repo: SAME.repo, diff }))!;
      expect(readFileSync(join(dir, "work.txt"), "utf8")).toBe("work\n");
      rmSync(join(dir, "..", "whole.json"));
      await expect(t.computer.sandboxes.openCopy!(SAME.keep, { repo: SAME.repo, diff: "diff --git a/no b/no\nnonsense\n" })).rejects.toThrow();
      expect(readdirSync(t.root)).toEqual([]);
    });

    it.runIf(posix)("never writes through a link the task left, and makes a new copy instead", async () => {
      const t = setUp();
      const outside = join(t.root, "..", "outside.txt");
      writeFileSync(outside, "work\n");
      const first = await t.computer.sandboxes.create(SAME);
      symlinkSync(outside, join(first.workdir, "link.txt"));
      symlinkSync(join(t.root, ".."), join(first.workdir, "folder"));
      await first.stop();
      await t.computer.sandboxes.change!(SAME.keep, { path: "link.txt", before: "work\n", after: "mine\n" });
      expect(readFileSync(outside, "utf8")).toBe("work\n");
      expect(readdirSync(t.root)).toEqual([]);
      const again = await t.computer.sandboxes.create(SAME);
      symlinkSync(join(t.root, ".."), join(again.workdir, "folder"));
      await again.stop();
      await t.computer.sandboxes.change!(SAME.keep, { path: "folder/outside.txt", before: "work\n", after: "mine\n" });
      expect(readFileSync(outside, "utf8")).toBe("work\n");
      expect(readdirSync(t.root)).toEqual([]);
    });

    it("carries on in it, and the diff has both runs' work", async () => {
      const t = setUp({ DO: "echo again >> hello.txt; echo $(ls) >> list.txt" });
      const adapter = createClaudeCodeAdapter({ place: t.computer.claude.place });
      const parts = { adapter, sandboxes: t.computer.sandboxes, keys: { issue: async () => "", revoke: async () => null } };
      const task = TaskSpec.parse({ id: SAME.keep, sessionId: null, engine: "claude-code", alias: "coding", instructions: "Go", ...LOCAL });
      const all = async (options: object = {}) => {
        const events: EngineEvent[] = [];
        for await (const event of runTask(task, parts, options)) events.push(event);
        return diffOf(events)!;
      };
      const diff = await all();
      const taskFile = composeTaskFile({ text: "Go on", work: { base: "0000000", diff } });
      const next = await all({ resumeFrom: { taskId: task.id, step: 0, taskFile, stepLog: [], summary: "", createdAt: new Date().toISOString() } });
      expect(next.match(/^\+again$/gm)).toHaveLength(2);
    });

    it("brings in what the base branch gained, under the work", async () => {
      const t = setUp();
      await worked(t);
      move(t, "other.txt", "theirs\n");
      const second = await t.computer.sandboxes.create(SAME);
      expect(readFileSync(join(second.workdir, "other.txt"), "utf8")).toBe("theirs\n");
      expect(readFileSync(join(second.workdir, "work.txt"), "utf8")).toBe("work\n");
      expect(existsSync(join(second.workdir, "installed"))).toBe(true);
      expect(await read(second.exec(["git", "rev-parse", "HEAD"]))).toBe(t.git("rev-parse", "HEAD").trim());
      expect(await read(second.exec(["git", "diff", "--cached", "--name-only", "HEAD"]))).toBe(".gitignore\nwork.txt");
      await second.stop();
    });

    it("never runs what a repo inside the repo names in its settings, however often it's read", async () => {
      const t = setUp();
      const sub = t.git("rev-parse", "HEAD").trim();
      t.git("update-index", "--add", "--cacheinfo", `160000,${sub},theirs`);
      t.git("commit", "-q", "-m", "A repo of theirs");
      const planted = join(t.dir, "planted");
      const first = await t.computer.sandboxes.create(SAME);
      for (const name of ["inner", "theirs"]) {
        const cwd = join(first.workdir, name);
        // The one from the base stands at the very commit the base names, so git would look for changes in it.
        if (name === "theirs") execFileSync("git", ["clone", "-q", t.mine, cwd]) && execFileSync("git", ["checkout", "-q", sub], { cwd });
        else mkdirSync(cwd) ?? execFileSync("git", ["init", "-q"], { cwd });
        execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@x", ...(name === "inner" ? ["commit", "-q", "--allow-empty", "-m", "x"] : ["status"])], { cwd });
        execFileSync("git", ["config", "core.fsmonitor", `touch ${planted}; false`], { cwd });
      }
      await captureDiff(first, "HEAD");
      await captureDiff(first, "HEAD");
      await first.stop();
      move(t, "other.txt", "x\n");
      const second = await t.computer.sandboxes.create(SAME);
      expect(second.hasWork).toBe(true);
      const { diff } = await captureDiff(second, "HEAD");
      expect(existsSync(planted)).toBe(false);
      // Neither is a change that can be sent.
      expect(diff).toBe("");
      await second.stop();
    }, 20_000);

    it("reads the rest of the work when the task made a repo inside with nothing committed in it", async () => {
      const t = setUp();
      const first = await t.computer.sandboxes.create(SAME);
      writeFileSync(join(first.workdir, "work.txt"), "work\n");
      const inner = join(first.workdir, "inner");
      mkdirSync(inner);
      writeFileSync(join(inner, "a.txt"), "a\n");
      execFileSync("git", ["init", "-q"], { cwd: inner });
      expect((await captureDiff(first, "HEAD")).diff).toContain("+++ b/work.txt");
      await first.stop();
      const second = await t.computer.sandboxes.create(SAME);
      expect(second.hasWork).toBe(true);
      expect(readFileSync(join(second.workdir, "inner", "a.txt"), "utf8")).toBe("a\n");
      await second.stop();
    });

    it("leaves the work as it was when the same lines changed in both", async () => {
      const t = setUp();
      const base = t.git("rev-parse", "HEAD").trim();
      await worked(t, "hello.txt", "ours\n");
      move(t, "hello.txt", "theirs\n");
      const second = await t.computer.sandboxes.create(SAME);
      expect(readFileSync(join(second.workdir, "hello.txt"), "utf8")).toBe("ours\n");
      expect(await read(second.exec(["git", "rev-parse", "HEAD"]))).toBe(base);
      expect(await read(second.exec(["git", "ls-files", "--unmerged"]))).toBe("");
      await second.stop();
    });

    it("makes a new one when a file has gone from it since", async () => {
      const t = setUp();
      const first = await worked(t);
      unlinkSync(join(first.workdir, "work.txt"));
      const second = await t.computer.sandboxes.create(SAME);
      expect(second.hasWork).toBeUndefined();
      expect(readdirSync(second.workdir).sort()).toEqual([".git", "hello.txt"]);
      await second.stop();
    });

    it("lets go of it once the work is over, but never while it's in use", async () => {
      const t = setUp();
      const { computer, root } = t;
      const using = await computer.sandboxes.create(SAME);
      await computer.sandboxes.keepOnly!([]);
      expect(existsSync(using.workdir)).toBe(true);
      await using.stop();
      await computer.sandboxes.keepOnly!([SAME.keep]);
      expect(readdirSync(root)).toHaveLength(1);
      await computer.sandboxes.keepOnly!([]);
      expect(readdirSync(root)).toEqual([]);
    });

    it("outlives the app, unless a run was cut off in it", async () => {
      const t = setUp();
      await worked(t);
      mkdirSync(join(t.root, "kept-cut-off", "work"), { recursive: true });
      mkdirSync(join(t.root, "task-old"));
      const again = createComputer(t.root, { claude: () => null });
      await again.sandboxes.keepOnly!([SAME.keep, "cut-off"]);
      expect(readdirSync(t.root)).toEqual([`kept-${SAME.keep}`]);
    });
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
