import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { WorkspaceRepo } from "@warpcore/contracts/workspace-repo";
import type { AccessVariables } from "../access";
import { createWorkspaceForServer } from "./from-computer";
import { JobFailed } from "./job";
import { workspaceRepoRoutes, type WorkspaceRepoPort } from "./routes";

const KEY = "ssh-ed25519 AAAAexample warpcore";
const view = (more: Partial<WorkspaceRepo> = {}): WorkspaceRepo => ({ state: "off", busy: false, repo: null, offer: null, publicKey: null, key: null, syncedAt: null, trouble: null, saves: null, ...more });
const waiting = view({ state: "waiting", repo: "ana/notes", publicKey: KEY, key: KEY, trouble: "no-access" });
const on = view({ state: "on", repo: "ana/notes", publicKey: KEY, syncedAt: "2026-12-01T12:00:00.000Z" });

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "from-computer-"));
  execFileSync("git", ["init", "-q", dir]);
  execFileSync("git", ["-C", dir, "remote", "add", "origin", "git@github.com:ana/notes.git"]);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function setUp({ kind, gitHub = () => new Response("{}", { status: 201 }) }: { kind?: "work" | "personal"; gitHub?: (method: string, url: string) => Response } = {}) {
  const asked: string[] = [];
  const sent: { url: string; method: string; body: unknown }[] = [];
  let now = view();
  const it = createWorkspaceForServer({
    dir,
    tools: {
      repos: async () => (kind ? [{ dir, kind, repo: "ana/notes" }] : []),
      signInFor: async () => "this-computers-token",
      git: async (at: string, args: string[]) => ({ ok: true, out: execFileSync("git", ["-C", at, ...args], { encoding: "utf8" }), err: "" }),
    } as never,
    server: {
      ask: async (path: string, body: unknown, method = body ? "POST" : "GET") => {
        asked.push(`${method} ${path} ${JSON.stringify(body) ?? ""}`.trim());
        if (method === "DELETE") now = view();
        else if (method === "POST") now = path.endsWith("/sync") ? on : waiting;
        return now;
      },
    } as never,
    fetchFn: (async (url: string, init: RequestInit) => {
      sent.push({ url, method: init.method!, body: init.body ? JSON.parse(init.body as string) : undefined });
      return gitHub(init.method!, url);
    }) as typeof fetch,
  });
  return { it, asked, sent, be: (next: WorkspaceRepo) => (now = next) };
}

it("offers this computer's workspace, and never a work one", async () => {
  expect(await setUp().it.view()).toMatchObject({ state: "off", offer: "ana/notes" });
  expect(await setUp({ kind: "work" }).it.view()).toMatchObject({ offer: null });
});

it("adds the server's key to GitHub, for reading only, and never sends this computer's sign-in to the server", async () => {
  const { it: port, asked, sent } = setUp();
  expect(await port.connect("ana/notes")).toMatchObject({ state: "on" });
  expect(sent).toEqual([{ url: "https://api.github.com/repos/ana/notes/keys", method: "POST", body: { title: "Warpcore server", key: KEY, read_only: true } }]);
  expect(asked.join("\n")).not.toContain("this-computers-token");
});

it("connects nothing but the workspace it offers", async () => {
  for (const [one, repo] of [[setUp({ kind: "work" }), "ana/notes"], [setUp(), "ana/other"]] as const) {
    await one.it.connect(repo);
    expect(one.sent).toEqual([]);
    expect(one.asked.every((line) => line.startsWith("GET"))).toBe(true);
  }
});

it("waits while this computer's list of integrations was never saved, and goes on once it was", async () => {
  mkdirSync(join(dir, ".git", "info"), { recursive: true });
  writeFileSync(join(dir, ".git", "info", "exclude"), "sources.lock\n");
  writeFileSync(join(dir, "sources.lock"), "{}\n");
  const { it: port, sent } = setUp();
  expect(await port.connect("ana/notes")).toMatchObject({ state: "off", trouble: "not-saved", offer: "ana/notes" });
  expect(sent).toEqual([]);
  execFileSync("git", ["-C", dir, "add", "-f", "sources.lock"]);
  expect(await port.connect("ana/notes")).toMatchObject({ state: "on" });
});

it("says when GitHub won't take the key, and leaves it for the person to add", async () => {
  const { it: port } = setUp({ gitHub: () => new Response("{}", { status: 404 }) });
  expect(await port.connect("ana/notes")).toMatchObject({ state: "waiting", key: KEY, trouble: "cant-add-key" });
  expect(await setUp({ gitHub: () => new Response("{}", { status: 422 }) }).it.connect("ana/notes")).toMatchObject({ state: "on" });
});

it("takes its own key off GitHub when disconnected, and no other", async () => {
  const { it: port, sent, be } = setUp({ gitHub: (method) => (method === "GET" ? Response.json([{ id: 1, key: "ssh-ed25519 AAAAother" }, { id: 7, key: "ssh-ed25519 AAAAexample" }]) : new Response(null, { status: 204 })) });
  be(on);
  expect(await port.disconnect()).toMatchObject({ state: "off", offer: "ana/notes" });
  expect(sent.filter((one) => one.method === "DELETE").map((one) => one.url)).toEqual(["https://api.github.com/repos/ana/notes/keys/7"]);
});

it("answers owners alone, takes only owner/name, and doesn't hold the page open for a long copy", async () => {
  const slow: WorkspaceRepoPort = { view: () => view({ state: "waiting", busy: true, repo: "ana/notes" }), connect: () => new Promise(() => {}), sync: async () => on, disconnect: async () => view(), stopSaving: async () => on, saveChanges: async (token) => { if (token.endsWith("0")) throw new JobFailed("token", ""); return on; } };
  const app = (owner: boolean, port: WorkspaceRepoPort | null = slow) => new Hono<{ Variables: AccessVariables }>().route("/", workspaceRepoRoutes(port, () => owner, 20));
  const post = (repo: string) => ({ method: "POST", body: JSON.stringify({ repo }) });
  expect((await app(false).request("/")).status).toBe(404);
  expect((await app(true, null).request("/")).status).toBe(404);
  for (const bad of ["notes", "../x/y", "ana/..", "-oProxyCommand=x"]) expect((await app(true).request("/", post(bad))).status).toBe(400);
  const token = (it: string) => app(true).request("/saves", { method: "POST", body: JSON.stringify({ token: it }) });
  expect((await token("two words that aren't one")).status).toBe(400);
  expect(await (await token("github_pat_aaaaaaaaaaaa0")).json()).toMatchObject({ error: { message: expect.stringContaining("GitHub doesn't take this key") } });
  expect((await token("github_pat_aaaaaaaaaaaa1")).status).toBe(200);
  expect(await (await app(true).request("/", post("ana/notes"))).json()).toMatchObject({ busy: true, state: "waiting" });
});
