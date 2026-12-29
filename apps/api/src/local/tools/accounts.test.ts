import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectedAppView, GITHUB_URL } from "@warpcore/contracts/connected-apps";
import { createGitHubAccounts, idOf } from "./accounts";
import { readGhActive } from "./github";
import { createTools, type ToolParts } from "./tools";

const [P1, CHAT] = ["11111111-1111-4111-8111-111111111111", "33333333-3333-4333-8333-333333333333"];
const inChat = { id: CHAT, projectId: P1 };
let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "warpcore-accounts-"));
  vi.stubEnv("GH_CONFIG_DIR", join(home, "gh"));
  await mkdir(join(home, "gh"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});
const hosts = (logins: string[], active = logins[0]) => writeFile(join(home, "gh", "hosts.yml"), `github.com:\n    git_protocol: https\n    users:\n${logins.map((it) => `        ${it}:\n`).join("")}    user: ${active}\n`);

/** This computer, signed in to GitHub as `logins`. `may`: who may change which repo. */
async function computer(logins: string[], may: Record<string, string[]> = {}) {
  await hosts(logins);
  const calls: string[] = [];
  let invited: string | null = null;
  const parts: Partial<ToolParts> = {
    home,
    platform: "linux",
    find: async (name) => (name === "ssh" ? null : name),
    run: async (file, args) => {
      calls.push([file, ...args].join(" "));
      return file === "gh" && args[1] === "token" ? { ok: true, out: `t-${args.at(-1)}`, err: "" } : { ok: false, out: "", err: "" };
    },
    // gh, once the person has typed the code.
    spawn: vi.fn(() => spawn(process.execPath, ["-e", `process.stderr.write("one-time code: AB12-34CD\\n"); process.stdin.once("data", () => setTimeout(() => process.exit(0), 300))`])) as never,
  };
  const fetchFn = async (url: string | URL | Request, init?: RequestInit) => {
    const who = new Headers(init?.headers).get("authorization")?.replace("Bearer t-", "") ?? "";
    const path = new URL(String(url)).pathname;
    if (path === "/user") return Response.json({ login: who });
    if (path === "/user/repos") return Response.json(Object.entries(may).filter(([, all]) => all.includes(who)).map(([full_name]) => ({ full_name, permissions: { push: true } })));
    if (init?.method === "PATCH" && path === "/user/repository_invitations/7") {
      may[invited!]!.push(who);
      return new Response(null, { status: 204 });
    }
    const [, shared] = /^\/repos\/(.+)\/collaborators\/ann-bots$/.exec(path) ?? [];
    if (shared) {
      invited = shared;
      return may[shared]?.includes(who) ? Response.json({ id: 7 }, { status: 201 }) : Response.json({}, { status: 404 });
    }
    const repo = path.replace("/repos/", "");
    return may[repo]?.includes(who) ? Response.json({ permissions: { push: true } }) : Response.json({}, { status: 404 });
  };
  const tools = createTools({ file: join(home, "tools.json"), synapseOff: false, fetchFn: fetchFn as typeof fetch, parts });
  const accounts = createGitHubAccounts({ file: join(home, "github-accounts.json"), tools });
  await tools.look();
  return { tools, accounts, calls };
}

describe("this computer's GitHub accounts", () => {
  it("lists them as an app's accounts, and lets each repo keep its own until the person says", async () => {
    const { accounts } = await computer(["ann", "ann-bots"], { "ann/site": ["ann", "ann-bots"] });
    const list = await accounts.list();
    expect(list.map((it) => ConnectedAppView.parse(it))).toMatchObject([{ id: idOf("Ann"), url: GITHUB_URL, account: "ann", usedBy: "you", state: "connected" }, { account: "ann-bots", usedBy: "you" }]);
    expect(await accounts.worksAs(inChat)).toEqual({ login: null });
    const alone = await computer(["ann"]);
    expect((await alone.accounts.list()).map((it) => it.usedBy)).toEqual(["agents"]);
    expect(await alone.accounts.worksAs(inChat)).toEqual({ login: null });
  });

  it("works as the chat's, then the project's, then the default, then the agents' own", async () => {
    const { accounts } = await computer(["ann", "ann-bots", "ann-acme"], { "ann/site": ["ann", "ann-bots", "ann-acme"] });
    const as = async () => (await accounts.signInFor("ann/site", inChat))?.replace("t-", "");
    await accounts.change(idOf("ann-bots"), { usedBy: "agents" });
    expect(await as()).toBe("ann-bots");
    await accounts.choose({ in: "default" }, idOf("ann"));
    expect(await as()).toBe("ann");
    await accounts.choose({ in: "project", id: P1 }, idOf("ann-acme"));
    expect(await as()).toBe("ann-acme");
    await accounts.choose({ in: "chat", id: CHAT }, idOf("ann-bots"));
    expect(await as()).toBe("ann-bots");
    await accounts.choose({ in: "chat", id: CHAT }, undefined);
    expect(await as()).toBe("ann-acme");
    expect(await accounts.choose({ in: "default" }, "22222222-2222-4222-8222-222222222222")).toBe(false);
  });

  it("waits, and never goes on as somebody else", async () => {
    const { accounts, tools } = await computer(["ann", "ann-bots"], { "ann/site": ["ann"] });
    await accounts.change(idOf("ann-bots"), { usedBy: "agents" });
    await expect(accounts.signInFor("ann/site", inChat)).rejects.toThrow("ann-bots can't change ann/site");
    await hosts(["ann"]);
    await tools.look();
    expect((await accounts.list()).find((it) => it.account === "ann-bots")?.state).toBe("needs_signin");
    await expect(accounts.signInFor("ann/site", inChat)).rejects.toThrow("ann-bots is signed out");
    await accounts.choose({ in: "project", id: P1 }, null);
    await expect(accounts.signInFor("ann/site", inChat)).rejects.toThrow("doesn't use GitHub");
  });

  it("removing one leaves this computer signed in, and the projects that picked it without one", async () => {
    const { accounts, calls } = await computer(["ann", "ann-bots"]);
    await accounts.choose({ in: "project", id: P1 }, idOf("ann-bots"));
    await accounts.choose({ in: "default" }, idOf("ann-bots"));
    expect(await accounts.remove(idOf("ann-bots"))).toBe(true);
    expect((await accounts.list()).map((it) => it.account)).toEqual(["ann"]);
    expect(await accounts.choices()).toEqual([{ place: { in: "project", id: P1 }, app: GITHUB_URL, account: null }]);
    expect(calls.some((it) => it.includes("logout"))).toBe(false);
  });

  it("signs in to one more with a code, keeps the terminal's own, and waits to hear who uses it", async () => {
    const { accounts, calls } = await computer(["ann"]);
    expect(await accounts.signIn()).toEqual({ signIn: "https://github.com/login/device", code: "AB12-34CD", opened: true });
    await hosts(["ann", "ann-bots"], "ann-bots");
    await vi.waitFor(async () => expect(await accounts.list()).toHaveLength(2));
    const added = await vi.waitFor(async () => {
      const it = (await accounts.list()).find((one) => one.account === "ann-bots")!;
      expect(it.addedAt).not.toBe(new Date(0).toISOString());
      return it;
    });
    expect(added).toMatchObject({ usedBy: "you", addedAt: added.changedAt });
    await vi.waitFor(() => expect(calls).toContain("gh auth switch --hostname github.com --user ann"));
    expect(await readFile(join(home, "github-accounts.json"), "utf8")).not.toContain("t-ann");
  });

  it("says whose account a chat works as and what it may do, and shares a repo when the person asks", async () => {
    const { accounts, tools } = await computer(["ann", "ann-bots"], { "ann/site": ["ann"] });
    const [ann, bots] = [idOf("ann"), idOf("ann-bots")];
    // Nothing here says whose it is, so gh's own sign-in would be used and nobody is named.
    expect(await accounts.worksOn("ann/site", inChat, false)).toMatchObject({ account: null, owner: ann });
    await tools.link({ repo: "ann/site", login: "ann" });
    expect(await accounts.worksOn("ann/site", inChat, false)).toEqual({ account: ann, picked: false, off: false, can: { [ann]: true }, owner: ann, grant: null });
    await accounts.choose({ in: "chat", id: CHAT }, bots);
    expect(await accounts.worksOn("ann/site", inChat, true)).toEqual({ account: bots, picked: true, off: false, can: { [ann]: true, [bots]: false }, owner: ann, grant: null });
    expect(await accounts.share(bots, "ann/other")).toBe(false);
    expect(await accounts.share(idOf("nobody"), "ann/site")).toBeNull();
    expect(await accounts.share(bots, "ann/site")).toBe(true);
    expect((await accounts.worksOn("ann/site", inChat, false)).can).toEqual({ [bots]: true });
    await accounts.choose({ in: "project", id: P1 }, null);
    expect(await accounts.worksOn("ann/site", { id: "another", projectId: P1 }, false)).toMatchObject({ account: null, off: true, can: {} });
  });

  it("says which repos one can open", async () => {
    const { accounts } = await computer(["ann", "ann-bots"], { "ann/site": ["ann", "ann-bots"], "ann/notes": ["ann"] });
    expect(await accounts.reach(idOf("ann-bots"))).toEqual({ repos: [{ repo: "ann/site", change: true }], more: false });
    expect(await accounts.reach("22222222-2222-4222-8222-222222222222")).toBeNull();
  });
});

it("reads which account gh uses by itself", () => {
  expect(readGhActive("ghe.acme.com:\n    user: someone\ngithub.com:\n    users:\n        ana:\n            user: x\n        bob:\n    git_protocol: https\n    user: bob\n")).toBe("bob");
  expect(readGhActive("")).toBeNull();
});
