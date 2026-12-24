import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountFor, kindsOf, readGhHosts, readIncludes, readRemote, readSshNames, type Repo } from "./github";
import { createTools, type ToolParts } from "./tools";

let home: string;
beforeEach(async () => void (home = await mkdtemp(join(tmpdir(), "warpcore-tools-"))));
afterEach(() => rm(home, { recursive: true, force: true }));
const put = async (path: string, text: string) => {
  await mkdir(dirname(join(home, path)), { recursive: true });
  await writeFile(join(home, path), text);
};
const repo = (dir: string, url: string) => put(join(dir, ".git", "config"), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`);

const GH = `github.com:
    git_protocol: https
    users:
        ana:
            oauth_token: gho_secret
        ana-acme:
    user: ana
ghe.acme.com:
    users:
        someone:
    user: someone
`;

describe("reading what git, gh and SSH say", () => {
  it("knows a GitHub repo by any of its addresses, and nothing else", () => {
    const names = new Set(["github-work"]);
    expect(readRemote("https://github.com/ana/site.git")).toEqual({ repo: "ana/site", owner: "ana", host: "github.com", user: null });
    expect(readRemote("https://ana-acme@github.com/acme/app")).toMatchObject({ repo: "acme/app", user: "ana-acme" });
    expect(readRemote("git@github.com:ana/site.git")).toMatchObject({ repo: "ana/site", user: null });
    expect(readRemote("git@github-work:acme/app.git", names)).toMatchObject({ repo: "acme/app", host: "github-work" });
    expect(readRemote("ssh://git@github.com:22/ana/site")).toMatchObject({ repo: "ana/site", user: null });
    for (const other of ["git@github-work:acme/app.git", "https://gitlab.com/ana/site", "https://github.com.evil.dev/a/b", "/srv/git/site.git", "https://github.com/a/b/c"]) expect(readRemote(other), other).toBeNull();
  });

  it("reads gh's account names on github.com, and never its tokens", () => {
    expect(readGhHosts(GH)).toEqual(["ana", "ana-acme"]);
    expect(readGhHosts("github.com:\n    user: ana\n    oauth_token: gho_secret\n")).toEqual(["ana"]);
    expect(readGhHosts("")).toEqual([]);
  });

  it("reads SSH names for github.com and git's per-folder settings", () => {
    expect(readSshNames("Host github-work gh2\n  HostName github.com\n  User git\nHost box\n  HostName 10.0.0.1\nHost github.com\n  HostName github.com\nHost *\n  HostName github.com")).toEqual(["github-work", "gh2"]);
    expect(readIncludes("includeif.gitdir:~/Work/.path ~/.gitconfig-work\nincludeif.onbranch:x.path a", "/Users/ana")).toEqual([{ dir: "/Users/ana/Work", file: "/Users/ana/.gitconfig-work" }]);
  });
});

describe("whose a repo is", () => {
  const at = (repo: string, dir = "/h/Projects/x", over: Partial<Repo> = {}): Repo => ({ repo, owner: repo.split("/")[0]!, host: "github.com", user: null, dir, ...over });
  const none = { folders: [], names: new Map(), access: new Map(), chosen: {} };
  const two = { ...none, accounts: ["ana", "ana-acme"] };

  it("goes from the surest sign to the least, and asks when two accounts could", () => {
    expect(accountFor(at("Ana/site"), two)).toBe("ana");
    expect(accountFor(at("acme/app", undefined, { user: "ana-acme" }), two)).toBe("ana-acme");
    expect(accountFor(at("ana/fork", undefined, { host: "gw" }), { ...two, names: new Map([["gw", "ana-acme"]]) })).toBe("ana-acme");
    const folders = [{ dir: "/h/Work", login: "ana-acme" }, { dir: "/h/Work/mine", login: "ana" }];
    expect(accountFor(at("acme/app", "/h/Work/app"), { ...two, folders })).toBe("ana-acme");
    expect(accountFor(at("other/app", "/h/Work/mine/app"), { ...two, folders })).toBe("ana");
    expect(accountFor(at("acme/app", "/h/Workshop/app"), { ...two, folders })).toBeNull();
    expect(accountFor(at("acme/app"), { ...two, access: new Map([["acme", ["ana-acme"]]]) })).toBe("ana-acme");
    expect(accountFor(at("acme/app"), { ...two, access: new Map([["acme", ["ana", "ana-acme"]]]) })).toBeNull();
    expect(accountFor(at("acme/app", "/h/Work/app"), { ...two, folders, chosen: { "acme/app": "ana" } })).toBe("ana");
  });

  it("with one account, everything is its", () => {
    expect(accountFor(at("acme/app"), { ...none, accounts: ["ana"] })).toBe("ana");
  });

  it("tells personal from work, and keeps what the person said", () => {
    const by = [{ login: "ana-acme", repos: [at("acme/app"), at("acme/web")] }, { login: "ana", repos: [at("ana/site"), at("x/fork")] }];
    expect(kindsOf(by, {})).toEqual({ ana: "personal", "ana-acme": "work" });
    expect(kindsOf(by, { ana: "work", "ana-acme": "personal" })).toEqual({ ana: "work", "ana-acme": "personal" });
    expect(kindsOf(by.slice(1), {})).toEqual({ ana: null });
  });
});

describe("the tools on this computer", () => {
  /** Stand-ins for git, gh and ssh. `calls` holds each command line, for what mustn't be asked. */
  const computer = (over: { gh?: boolean; git?: boolean; stored?: string; push?: Record<string, string[]>; ssh?: string } = {}) => {
    const calls: string[] = [];
    const tokens: Record<string, string> = { ana: "t-ana", "ana-acme": "t-work" };
    const parts: Partial<ToolParts> = {
      home,
      platform: "linux",
      find: async (name) => ((name === "gh" && over.gh === false) || (name === "git" && over.git === false) ? null : name),
      run: async (file, args) => {
        calls.push([file, ...args].join(" "));
        const said = (out: string, ok = true) => ({ ok, out, err: "" });
        if (file === "gh") return said(tokens[args.at(-1)!] ?? "", args.at(-1)! in tokens);
        if (file === "ssh") return { ok: false, out: "", err: over.ssh ? `Hi ${over.ssh}! You've successfully authenticated` : "Permission denied" };
        if (args[0] === "credential") return over.stored ? said(`protocol=https\nhost=github.com\nusername=x\npassword=${over.stored}\n`) : said("", false);
        if (args.includes("^includeif\\..*\\.path$")) return said("includeif.gitdir:~/Work/.path ~/.gitconfig-work\n");
        if (args[1] === "--file") return said("credential.https://github.com.username ana-acme\n");
        return said("");
      },
      spawn,
    };
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const who = Object.entries(tokens).find(([, token]) => new Headers(init?.headers).get("authorization") === `Bearer ${token}`)?.[0];
      const path = new URL(String(url)).pathname;
      if (path === "/user") return Response.json({ login: who });
      return Response.json({ permissions: { push: over.push?.[path.replace("/repos/", "")]?.includes(who!) ?? false } });
    });
    return { calls, fetchFn, tools: createTools({ file: join(home, "data", "tools.json"), synapseOff: false, fetchFn: fetchFn as typeof fetch, parts }) };
  };

  it("finds both accounts, links every repo it can, and asks only about the rest", async () => {
    await put(".config/gh/hosts.yml", GH);
    await repo("Projects/site", "https://github.com/ana/site.git");
    await repo("Projects/deep/er/lib", "git@github.com:open/lib.git");
    await repo("Projects/old", "https://github.com/lost/old.git");
    await repo("Work/app", "https://github.com/acme/app.git");
    await repo("Projects/elsewhere", "https://gitlab.com/ana/x.git");
    vi.stubEnv("XDG_CONFIG_HOME", join(home, ".config"));
    vi.stubEnv("GH_CONFIG_DIR", undefined);
    const { tools, calls } = computer({ push: { "open/lib": ["ana"] } });
    const { github } = await tools.status();
    vi.unstubAllEnvs();
    expect(github).toMatchObject({
      state: "ready",
      accounts: [
        { login: "ana", kind: "personal", repos: 2 },
        { login: "ana-acme", kind: "work", repos: 1, folder: join("~", "Work") },
      ],
      unmatched: [{ repo: "lost/old", folder: join("~", "Projects", "old") }],
    });
    expect(calls.some((it) => it.startsWith("ssh"))).toBe(false);
    expect(JSON.stringify(github)).not.toMatch(/t-ana|t-work|gho_/);

    // Accepting a task's changes uses the repo's own account, whatever its case.
    expect(await tools.signInFor("acme/app")).toBe("t-work");
    expect(await tools.signInFor("ANA/site")).toBe("t-ana");

    const after = await tools.link({ repo: "lost/old", login: "ana" });
    expect(after.github.unmatched).toEqual([]);
    expect(await readFile(join(home, "data", "tools.json"), "utf8")).not.toMatch(/t-ana|t-work|gho_/);
  });

  it("lists each repo once with its branch, and makes a new one only in the account picked", async () => {
    vi.stubEnv("GH_CONFIG_DIR", join(home, ".config", "gh"));
    await put(".config/gh/hosts.yml", GH);
    await repo("Projects/site", "https://github.com/ana/site.git");
    await repo("Projects/site-two", "git@github.com:Ana/Site.git");
    await put("Projects/site-two/.git/refs/remotes/origin/HEAD", "ref: refs/remotes/origin/trunk\n");
    await repo("Work/app", "https://github.com/acme/app.git");
    const { tools, fetchFn } = computer();
    const here = await tools.reposHere();
    vi.unstubAllEnvs();
    expect(here.repos.map((it) => it.repo.toLowerCase())).toEqual(["acme/app", "ana/site"]);
    expect(here.accounts).toEqual([{ login: "ana", kind: "personal" }, { login: "ana-acme", kind: "work" }]);
    expect(JSON.stringify(here)).not.toMatch(/t-ana|t-work|gho_/);

    const plain = fetchFn.getMockImplementation()!;
    let answer = () => Response.json({ full_name: "ana-acme/new-thing", default_branch: "main" }, { status: 201 });
    fetchFn.mockImplementation(async (url, init) => (init?.method === "POST" ? answer() : plain(url, init)));
    const ask = { login: "ana-acme", name: "new-thing", private: true };
    expect(await tools.createRepo(ask)).toEqual({ repo: "ana-acme/new-thing", branch: "main" });
    const [url, sent] = fetchFn.mock.calls.at(-1)!;
    expect(String(url)).toBe("https://api.github.com/user/repos");
    expect(new Headers(sent?.headers).get("authorization")).toBe("Bearer t-work");
    expect(JSON.parse(String(sent?.body))).toEqual({ name: "new-thing", private: true, auto_init: true });
    // It has no copy here, so what a task signs in with is remembered by name.
    expect(await tools.signInFor("ana-acme/new-thing")).toBe("t-work");
    expect(await readFile(join(home, "data", "tools.json"), "utf8")).not.toMatch(/t-ana|t-work/);

    for (const [status, trouble] of [[422, "taken"], [403, "refused"], [502, "unknown"]] as const) {
      answer = () => Response.json({}, { status });
      expect(await tools.createRepo(ask)).toEqual({ trouble });
    }
  });

  it("never makes a repo with another account's sign-in", async () => {
    await repo("Projects/app", "https://github.com/ana/app.git");
    const { tools, fetchFn } = computer({ gh: false, stored: "t-ana" });
    expect(await tools.createRepo({ login: "ana-acme", name: "x", private: true })).toEqual({ trouble: "signed-out" });
    expect(fetchFn.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("uses git's own sign-in without gh, and one account needs no name for what it's for", async () => {
    await repo("Projects/app", "https://github.com/acme/app.git");
    const { tools } = computer({ gh: false, stored: "t-ana" });
    expect((await tools.status()).github).toMatchObject({ state: "ready", accounts: [{ login: "ana", kind: null, repos: 1 }], unmatched: [], canSignIn: false });
    expect(await tools.signInFor("acme/app")).toBe("t-ana");
    expect(await computer({ gh: false }).tools.signInFor("acme/app")).toBeNull();
  });

  it("asks SSH only when nothing else knows", async () => {
    await repo("Projects/app", "git@github.com:ana/app.git");
    const { tools } = computer({ gh: false, ssh: "ana" });
    expect((await tools.status()).github).toMatchObject({ state: "ready", accounts: [{ login: "ana", repos: 1 }] });
  });

  it("says when nothing is signed in, or git isn't here", async () => {
    expect((await computer().tools.status()).github).toMatchObject({ state: "signed-out", canSignIn: true, accounts: [] });
    expect((await computer({ git: false }).tools.status()).github.state).toBe("no-git");
  });

  it("never lets a look open a window: Apple's stand-in git isn't run without its tools", async () => {
    const run = vi.fn<ToolParts["run"]>(async () => ({ ok: false, out: "", err: "" }));
    const tools = createTools({ file: join(home, "t.json"), synapseOff: false, parts: { home, platform: "darwin", find: async (name) => `/usr/bin/${name}`, run } });
    expect((await tools.status()).github.state).toBe("no-git");
    expect(run.mock.calls.map(([file]) => file)).toEqual(["/usr/bin/xcode-select"]);
  });

  it("signs in through gh, with the code to type", async () => {
    const { tools } = computer();
    const child = vi.fn(() => spawn(process.execPath, ["-e", `process.stderr.write("! First copy your one-time code: AB12-34CD\\n"); process.stdin.once("data", () => setTimeout(() => process.exit(1), 150))`]));
    const it_ = createTools({ file: join(home, "t.json"), synapseOff: false, parts: { home, platform: "linux", find: async (name) => name, run: async () => ({ ok: false, out: "", err: "" }), spawn: child as never } });
    await tools.status();
    await it_.signIn();
    await vi.waitFor(async () => expect((await it_.status()).github).toMatchObject({ state: "waiting", code: "AB12-34CD" }));
    await vi.waitFor(async () => expect((await it_.status()).github).toMatchObject({ state: "signed-out", failed: true }));
  });
});
