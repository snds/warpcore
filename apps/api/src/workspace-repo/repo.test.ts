import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SourcesEngine } from "../skill-sources/engine";
import { createSealer } from "../sources/seal";
import { troubleIn } from "./git";
import { mergeLock } from "./merge-lock";
import { createWorkspaceRepo, type RepoMemory } from "./repo";

const sealer = createSealer(randomBytes(32).toString("base64"));
const lock = (over: { ids?: string[]; stack?: string[][]; on?: Record<string, boolean>; rules?: string } = {}) => {
  const ids = over.ids ?? [];
  return `${JSON.stringify({ version: 3, sources: ids.map((id) => ({ id, kind: "git-repo" })), stack: over.stack ?? [...ids.map((id) => [id]), ["workspace"]], integrations: ids.map((id) => ({ id, on: over.on?.[id] ?? true, chats: true })), entries: ids.map((id) => ({ item: { source: id, path: "skills/a" }, commit: over.rules ?? "1" })) }, null, 2)}\n`;
};
const parsed = (text: string) => JSON.parse(text) as { version: number; stack: string[][]; integrations: { id: string; on: boolean; chats: boolean }[]; entries: unknown[] };

const joined = (base: string, ours: string, theirs: string) => parsed(mergeLock(base, ours, theirs).text);

describe("joining two lists of integrations", () => {
  it("keeps what each side added, in the same order whoever joins them", () => {
    const [base, a, b] = [lock({ ids: ["m"] }), lock({ ids: ["a", "m"] }), lock({ ids: ["m", "z"] })];
    const one = joined(base, a, b);
    expect(one.integrations.map((it) => it.id)).toEqual(["a", "m", "z"]);
    expect(one.entries).toHaveLength(3);
    expect(one.stack.at(-1)).toEqual(["workspace"]);
    expect(one.stack.flat().sort()).toEqual(["a", "m", "workspace", "z"]);
    expect(joined(base, b, a).integrations).toEqual(one.integrations);
  });

  it("joins two settings of one integration, and a removal with an addition", () => {
    const base = lock({ ids: ["m"] });
    const chatsOff = base.replace('"chats": true', '"chats": false');
    expect(joined(base, chatsOff, lock({ ids: ["m"], on: { m: false } })).integrations).toEqual([{ id: "m", on: false, chats: false }]);
    const moved = joined(base, lock(), lock({ ids: ["m", "z"] }));
    expect(moved.integrations.map((it) => it.id)).toEqual(["z"]);
    expect(moved.stack).toEqual([["z"], ["workspace"]]);
  });

  it("keeps a new order beside what the other side added", () => {
    const base = lock({ ids: ["a", "b"] });
    const turned = lock({ ids: ["a", "b"], stack: [["b"], ["a"], ["workspace"]] });
    expect(joined(base, turned, lock({ ids: ["a", "b", "c"] })).stack).toEqual([["b"], ["a"], ["c"], ["workspace"]]);
  });

  it("takes the stricter choice when one thing changed two ways, and otherwise GitHub's, keeping everything else", () => {
    const base = lock({ ids: ["a", "m"] });
    const m = (more: object) => {
      const it = JSON.parse(base) as { entries: object[] };
      it.entries[1] = { ...it.entries[1], ...more };
      return JSON.stringify(it);
    };
    const pick = (ours: object, theirs: object) => mergeLock(base, m(ours), m(theirs));
    expect(parsed(pick({ held: "quarantined" }, { commit: "2" }).text).entries[1]).toMatchObject({ held: "quarantined", commit: "1" });
    expect(parsed(pick({ held: "quarantined" }, { held: "removed" }).text).entries[1]).toMatchObject({ held: "removed" });
    expect(pick({ commit: "3" }, { commit: "2" })).toMatchObject({ settled: ["/entries/m\nskills/a/commit"] });
    expect(parsed(pick({ commit: "3" }, { commit: "2" }).text).entries[1]).toMatchObject({ commit: "2" });
    // Removed on one side and changed on the other: removed.
    const gone = mergeLock(base, m({ commit: "3" }), lock({ ids: ["a"] }));
    expect(parsed(gone.text).entries).toHaveLength(1);
    expect(parsed(mergeLock(base, m({ commit: "3" }), lock({ ids: ["a", "m", "z"] })).text).integrations).toHaveLength(3);
  });
});

it("reads git's words", () => {
  expect(troubleIn("ERROR: Repository not found.\nfatal: Could not read from remote repository.")).toBe("no-access");
  expect(troubleIn("git@ssh.github.com: Permission denied (publickey).")).toBe("no-access");
  expect(troubleIn("ssh: Could not resolve hostname ssh.github.com: Try again")).toBe("unreachable");
  expect(troubleIn("fatal: something else")).toBe("failed");
});

describe("the server's copy of the workspace repo", () => {
  let root: string;
  let errors: ReturnType<typeof vi.spyOn>;
  const path = (...at: string[]) => join(root, ...at);
  const git = (at: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Ana", "-c", "user.email=ana@example.com", ...args], { cwd: path(at), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const put = (file: string, text: string) => {
    mkdirSync(dirname(path(file)), { recursive: true });
    writeFileSync(path(file), text);
  };
  const text = (file: string) => readFileSync(path(file), "utf8");
  /** Ana's computer saves to GitHub. */
  const onMac = (files: Record<string, string | null>) => {
    git("mac", "pull", "-q", "--rebase");
    for (const [name, words] of Object.entries(files)) words === null ? rmSync(path("mac", name)) : put(`mac/${name}`, words);
    git("mac", "add", "-A", "-f");
    git("mac", "commit", "-qm", "Mac");
    git("mac", "push", "-q");
  };
  const onGitHub = (file: string, branch = "main") => git("hub.git", "show", `${branch}:${file}`);
  const server = (over: Partial<Parameters<typeof createWorkspaceRepo>[0]> = {}) => {
    let row: unknown = null;
    const memory: RepoMemory = { get: async () => row, set: async (value) => void (row = value && JSON.parse(JSON.stringify(value))) };
    return { ...createWorkspaceRepo({ dir: path("brain/workspace"), memory, sealer, address: () => path("hub.git"), ...over }), row: () => row };
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "workspace-repo-"));
    mkdirSync(path("brain"));
    execFileSync("git", ["init", "-q", "--bare", "-b", "main", path("hub.git")]);
    execFileSync("git", ["clone", "-q", path("hub.git"), path("mac")], { stdio: "ignore" });
    put("mac/.gitignore", "*\n!.gitignore\n!AGENTS.md\n!03-skills/\n!03-skills/**\n");
    put("mac/AGENTS.md", "one\n");
    git("mac", "add", "-A");
    git("mac", "commit", "-qm", "First");
    git("mac", "push", "-q", "-u", "origin", "HEAD:main");
    errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    errors.mockRestore();
    rmSync(root, { recursive: true, force: true });
  });

  it("makes a key, copies the repo, and never keeps the private half in the open", async () => {
    const it = server();
    const now = await it.connect("ana/workspace");
    expect(now).toMatchObject({ state: "on", repo: "ana/workspace", key: null, trouble: null });
    expect(text("brain/workspace/AGENTS.md")).toBe("one\n");
    expect(JSON.stringify(it.row())).not.toContain("PRIVATE KEY");
  });

  it("waits, with the key to add, until GitHub takes it", async () => {
    let at = path("nowhere.git");
    const it = server({ address: () => at });
    const now = await it.connect("ana/workspace");
    expect(now.state).toBe("waiting");
    expect(now.trouble).toBe("no-access");
    expect(now.key).toMatch(/^ssh-ed25519 \S+ warpcore$/);
    at = path("hub.git");
    expect(await it.sync()).toMatchObject({ state: "on", key: null });
  });

  it("brings in what a computer saved, and keeps what changed here, even a list the repo ignores", async () => {
    const it = server();
    await it.connect("ana/workspace");
    onMac({ "AGENTS.md": "two\n" });
    put("brain/workspace/sources.lock", lock({ ids: ["openui"] }));
    put("brain/workspace/03-skills/openui/SKILL.md", "skill\n");
    await it.sync();
    expect(text("brain/workspace/AGENTS.md")).toBe("two\n");
    expect(text("brain/workspace/sources.lock")).toBe(lock({ ids: ["openui"] }));
    expect(git("brain/workspace", "show", "HEAD:sources.lock")).toBe(lock({ ids: ["openui"] }));
    // Nothing leaves this server.
    expect(() => onGitHub("sources.lock")).toThrow();
    expect(git("hub.git", "branch").trim()).toBe("* main");
  });

  it("carries integrations added before it was connected, without undoing the repo's own files", async () => {
    put("brain/workspace/sources.lock", lock({ ids: ["phone"] }));
    put("brain/workspace/AGENTS.md", "stale\n");
    put("brain/workspace/03-skills/phone/SKILL.md", "phone\n");
    onMac({ "sources.lock": lock({ ids: ["mac"] }) });
    await server().connect("ana/workspace");
    expect(parsed(text("brain/workspace/sources.lock")).integrations.map((i) => i.id)).toEqual(["mac", "phone"]);
    expect(text("brain/workspace/AGENTS.md")).toBe("one\n");
    expect(text("brain/workspace/03-skills/phone/SKILL.md")).toBe("phone\n");
    expect(text("brain/workspace.before/AGENTS.md")).toBe("stale\n");
  });

  it("joins an integration added here with one added on a computer", async () => {
    const it = server();
    onMac({ "sources.lock": lock({ ids: ["m"] }) });
    await it.connect("ana/workspace");
    onMac({ "sources.lock": lock({ ids: ["a", "m"] }) });
    put("brain/workspace/sources.lock", lock({ ids: ["m", "z"] }));
    expect(await it.sync()).toMatchObject({ trouble: null });
    expect(parsed(text("brain/workspace/sources.lock")).integrations.map((i) => i.id)).toEqual(["a", "m", "z"]);
    // What's only here stays on top, sync after sync.
    onMac({ "sources.lock": lock({ ids: ["a", "b", "m"] }) });
    await it.sync();
    expect(parsed(text("brain/workspace/sources.lock")).integrations.map((i) => i.id)).toEqual(["a", "b", "m", "z"]);
  });

  it("settles what changed two ways, and keeps the rest of what's here", async () => {
    const it = server();
    onMac({ "sources.lock": lock({ ids: ["m"] }), "03-skills/a/SKILL.md": "a\n", "03-skills/b/SKILL.md": "b\n" });
    await it.connect("ana/workspace");
    onMac({ "sources.lock": lock({ ids: ["m"], rules: "mac" }), "03-skills/a/SKILL.md": "mac\n", "03-skills/b/SKILL.md": null });
    put("brain/workspace/sources.lock", lock({ ids: ["m"], rules: "server" }));
    put("brain/workspace/03-skills/a/SKILL.md", "server\n");
    put("brain/workspace/03-skills/b/SKILL.md", "server\n");
    put("brain/workspace/03-skills/c/SKILL.md", "c\n");
    expect(await it.sync()).toMatchObject({ trouble: null });
    expect(text("brain/workspace/sources.lock")).toBe(lock({ ids: ["m"], rules: "mac" }));
    expect(text("brain/workspace/03-skills/a/SKILL.md")).toBe("mac\n");
    expect(existsSync(path("brain/workspace/03-skills/b/SKILL.md"))).toBe(false);
    expect(text("brain/workspace/03-skills/c/SKILL.md")).toBe("c\n");
    expect(git("brain/workspace", "status", "--porcelain")).toBe("");
  });

  it("goes on when the same change was made on both sides", async () => {
    const it = server();
    onMac({ "sources.lock": lock({ ids: ["m"] }) });
    await it.connect("ana/workspace");
    put("brain/workspace/sources.lock", lock({ ids: ["m"], rules: "2" }));
    await it.sync();
    onMac({ "sources.lock": lock({ ids: ["m"], rules: "3" }) });
    expect(await it.sync()).toMatchObject({ trouble: null });
    expect(await it.sync()).toMatchObject({ trouble: null });
    expect(text("brain/workspace/sources.lock")).toBe(lock({ ids: ["m"], rules: "3" }));
  });

  it("says when GitHub is out of reach, and keeps its copy", async () => {
    const it = server();
    await it.connect("ana/workspace");
    execFileSync("mv", [path("hub.git"), path("away.git")]);
    put("brain/workspace/sources.lock", lock({ ids: ["a"] }));
    expect(await it.sync()).toMatchObject({ state: "on", trouble: "no-access" });
    execFileSync("mv", [path("away.git"), path("hub.git")]);
    expect(await it.sync()).toMatchObject({ trouble: null });
    expect(text("brain/workspace/sources.lock")).toBe(lock({ ids: ["a"] }));
  });

  it("finishes after a restart in the middle of a sync", async () => {
    const it = server();
    onMac({ "sources.lock": lock({ ids: ["m"] }) });
    await it.connect("ana/workspace");
    onMac({ "sources.lock": lock({ ids: ["a", "m"] }) });
    put("brain/workspace/sources.lock", lock({ ids: ["m", "z"] }));
    git("brain/workspace", "add", "-A", "-f");
    git("brain/workspace", "commit", "-qm", "here");
    git("brain/workspace", "fetch", "-q");
    expect(() => git("brain/workspace", "rebase", "origin/main")).toThrow();
    writeFileSync(path("brain/workspace/.git/index.lock"), "");
    expect(await it.sync()).toMatchObject({ trouble: null });
    expect(parsed(text("brain/workspace/sources.lock")).integrations).toHaveLength(3);
  });

  it("runs none of the repo's hooks", async () => {
    const it = server();
    await it.connect("ana/workspace");
    put("brain/workspace/.git/hooks/pre-commit", "#!/bin/sh\ntouch ran\nexit 1\n");
    execFileSync("chmod", ["+x", path("brain/workspace/.git/hooks/pre-commit")]);
    put("brain/workspace/03-skills/a/SKILL.md", "a\n");
    expect(await it.sync()).toMatchObject({ trouble: null });
    expect(existsSync(path("brain/workspace/ran"))).toBe(false);
  });

  it("stops when the network is switched off, and disconnects without losing files or later changes", async () => {
    let on = true;
    const it = server({ allowed: () => on });
    await it.connect("ana/workspace");
    on = false;
    onMac({ "AGENTS.md": "two\n" });
    await it.sync();
    expect(text("brain/workspace/AGENTS.md")).toBe("one\n");
    on = true;
    expect(await it.disconnect()).toMatchObject({ state: "off", repo: null });
    expect(it.row()).toBeNull();
    put("brain/workspace/03-skills/a/SKILL.md", "a\n");
    await it.connect("ana/workspace");
    expect(text("brain/workspace/03-skills/a/SKILL.md")).toBe("a\n");
  });

  it("makes the engine's changes wait for a sync's, and never its reads", async () => {
    const it = server();
    await it.connect("ana/workspace");
    let clean = "";
    const engine: SourcesEngine = { kind: "standalone", call: async (method) => (method === "apply" ? void (clean = String(existsSync(path("brain/workspace/.git/rebase-merge")))) : "read") };
    const around = it.around(engine);
    const [, , read] = await Promise.all([it.sync(), around.call("apply", { id: "1" }), around.call("integrations_list")]);
    expect(read).toBe("read");
    expect(clean).toBe("false");
  });
});
