import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import { UpdateProjectRequest } from "@warpcore/contracts";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import { personFolder } from "../brain/service";
import type { Db } from "../db/client";
import { createSessionStore } from "../sessions/store";
import { createContextFolders } from "./context-folder";
import { createProjectStore } from "./store";

const MIGRATIONS = resolve(import.meta.dirname, "../../drizzle");

async function freshDb() {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
  return drizzle(client) as unknown as Db;
}

/** A workspace like Sean's: a project folder whose AGENTS.md names the repo, one with only the name, one unrelated. */
function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "wc-workspace-"));
  const at = (path: string, text: string) => {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  at("07-projects/32-warpcore/AGENTS.md", "# Warpcore\nCode lives in snds/warpcore.\n");
  at("07-projects/32-warpcore/SESSION-STATE.md", "# Session state\n");
  at("07-projects/40-snds-apps/README.md", "# SNDS Apps\n");
  at("07-projects/12-legion/README.md", "# Legion\n");
  return dir;
}

async function appWith(opts: { root?: string | null; workspaceDir?: string | null } = {}) {
  const db = await freshDb();
  const root = opts.root === undefined ? mkdtempSync(join(tmpdir(), "wc-brain-")) : opts.root;
  const contexts = createContextFolders({ root, workspaceDir: opts.workspaceDir ?? null });
  const verify = async (token: string) => ({ email: `${token}@example.com`, sub: token });
  const app = createApp({ verify }, createSessionStore(db), null, null, null, undefined, null, null, null, null, null, null, createProjectStore(db), null, null, null, null, {}, null, contexts);
  const call = async (who: string, method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, { method, headers: { [ACCESS_HEADER]: who, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, any> };
  };
  return { call, root, workspaceDir: opts.workspaceDir ?? null };
}

describe("context folders (import canvas, decisions 4 and 19)", { timeout: 30_000 }, () => {
  it("starts every project on Warpcore's default folder, made with its starting files the first time it's looked at", async () => {
    const { call, root } = await appWith();
    const made = await call("sean", "POST", "/projects", { name: "SNDS Apps" });
    expect(made.body.project.context).toEqual({ kind: "default", path: null, confirmed: false });
    await call("sean", "PATCH", `/projects/${made.body.project.id}`, { instructions: "Answer in one line." });

    const view = await call("sean", "GET", `/projects/${made.body.project.id}/context`);
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({ shown: "Warpcore / projects/snds-apps", reach: "here", workspace: false, found: null });
    expect(view.body.inside.map((i: { name: string; present: boolean }) => [i.name, i.present])).toEqual([
      ["context.md", true],
      ["handoff.md", true],
      ["artifacts", true],
      ["briefs", true],
    ]);
    const dir = join(root!, personFolder("sean"), "snds-apps");
    expect(readFileSync(join(dir, "context.md"), "utf8")).toContain("Answer in one line.");

    // Files already there are never written over.
    writeFileSync(join(dir, "handoff.md"), "Mine.");
    await call("sean", "GET", `/projects/${made.body.project.id}/context`);
    expect(readFileSync(join(dir, "handoff.md"), "utf8")).toBe("Mine.");
  });

  it("finds a workspace folder that looks like the project's, says why, and asks only until it's answered", async () => {
    const { call } = await appWith({ workspaceDir: workspace() });
    const made = await call("sean", "POST", "/projects", { name: "Warpcore" });
    const id = made.body.project.id;
    await call("sean", "PATCH", `/projects/${id}`, { repos: [{ remote: "https://github.com/snds/warpcore.git", baseRef: "main" }] });

    const first = await call("sean", "GET", `/projects/${id}/context`);
    expect(first.body.found).toEqual({ path: "07-projects/32-warpcore", why: ["Same name", "AGENTS.md names snds/warpcore", "Has a handoff file"] });

    // "No context folder": keeps the default, and isn't asked again.
    await call("sean", "PATCH", `/projects/${id}`, { contextConfirmed: true });
    const after = await call("sean", "GET", `/projects/${id}/context`);
    expect(after.body.found).toBeNull();
    expect(after.body.context).toEqual({ kind: "default", path: null, confirmed: true });
  });

  it("says where a project stands from its workspace README, until the person does", async () => {
    const ws = workspace();
    writeFileSync(join(ws, "07-projects/12-legion/README.md"), "---\ntitle: Legion\nstatus: Planning # soon\n---\n# Legion\n");
    const { call } = await appWith({ workspaceDir: ws });
    const id = (await call("sean", "POST", "/projects", { name: "Legion" })).body.project.id;
    const status = async () => (await call("sean", "GET", "/projects")).body.projects[0].status;
    expect(await status()).toBe("active");
    await call("sean", "PATCH", `/projects/${id}`, { context: { kind: "workspace", path: "07-projects/12-legion" } });
    expect(await status()).toBe("planning");
    expect((await call("sean", "PATCH", `/projects/${id}`, { status: "paused" })).body.project.status).toBe("paused");
    expect(await status()).toBe("paused");
    expect((await call("sean", "PATCH", `/projects/${id}`, { status: "someday" })).status).toBe(400);
  });

  it("uses a workspace folder from the server's copy, and says when it's missing or the server has no copy", async () => {
    const ws = workspace();
    const { call } = await appWith({ workspaceDir: ws });
    const id = (await call("sean", "POST", "/projects", { name: "SNDS Apps" })).body.project.id;

    const folders = await call("sean", "GET", "/projects/context/folders");
    expect(folders.body).toEqual({ workspace: true, folders: ["07-projects/12-legion", "07-projects/32-warpcore", "07-projects/40-snds-apps"] });

    const set = await call("sean", "PATCH", `/projects/${id}`, { context: { kind: "workspace", path: "07-projects/40-snds-apps" } });
    expect(set.body.project.context).toEqual({ kind: "workspace", path: "07-projects/40-snds-apps", confirmed: true });
    const view = await call("sean", "GET", `/projects/${id}/context`);
    expect(view.body).toMatchObject({ shown: "workspace / 07-projects/40-snds-apps", reach: "here", found: null });

    await call("sean", "PATCH", `/projects/${id}`, { context: { kind: "workspace", path: "07-projects/gone" } });
    expect((await call("sean", "GET", `/projects/${id}/context`)).body.reach).toBe("missing");

    // Another server, with no copy of the workspace.
    const bare = await appWith();
    const other = (await bare.call("sean", "POST", "/projects", { name: "SNDS Apps" })).body.project.id;
    await bare.call("sean", "PATCH", `/projects/${other}`, { context: { kind: "workspace", path: "07-projects/40-snds-apps" } });
    expect((await bare.call("sean", "GET", `/projects/${other}/context`)).body.reach).toBe("no_workspace");
  });

  it("keeps a folder on a paired computer as that computer names it, and refuses paths that climb out", async () => {
    const { call } = await appWith();
    const id = (await call("sean", "POST", "/projects", { name: "Notes" })).body.project.id;
    const set = await call("sean", "PATCH", `/projects/${id}`, { context: { kind: "folder", path: "C:\\Users\\SNDS\\Projects\\notes" } });
    expect(set.body.project.context).toMatchObject({ kind: "folder", path: "C:\\Users\\SNDS\\Projects\\notes" });
    expect((await call("sean", "GET", `/projects/${id}/context`)).body.reach).toBe("elsewhere");

    for (const context of [
      { kind: "workspace", path: "../outside" },
      { kind: "workspace", path: "/etc" },
      { kind: "folder", path: "relative/path" },
      { kind: "folder", path: "/Users/snds/../root" },
    ]) {
      expect(UpdateProjectRequest.safeParse({ context }).success).toBe(false);
      expect((await call("sean", "PATCH", `/projects/${id}`, { context })).status).toBe(400);
    }
  });

  it("shows nobody else's project's context", async () => {
    const { call } = await appWith();
    const id = (await call("sean", "POST", "/projects", { name: "Mine" })).body.project.id;
    expect((await call("ana", "GET", `/projects/${id}/context`)).status).toBe(404);
  });

  it("moves Warpcore's default folder into a workspace project folder, keeping both copies of a file that differs", async () => {
    const ws = workspace();
    const { call, root } = await appWith({ workspaceDir: ws });
    const made = await call("sean", "POST", "/projects", { name: "Warpcore" });
    const id = made.body.project.id;
    await call("sean", "GET", `/projects/${id}/context`);
    const dir = join(root!, personFolder("sean"), "warpcore");
    mkdirSync(join(dir, "artifacts/plan"), { recursive: true });
    writeFileSync(join(dir, "artifacts/plan/plan.md"), "# Plan");
    // The workspace already has a handoff of its own, with other words.
    writeFileSync(join(ws, "07-projects/32-warpcore/handoff.md"), "Theirs.");

    const moved = await call("sean", "POST", `/projects/${id}/context/move`, { path: "07-projects/32-warpcore" });
    expect(moved.status).toBe(200);
    expect(moved.body.context).toEqual({ kind: "workspace", path: "07-projects/32-warpcore", confirmed: true });
    expect(moved.body.moved.keptBoth).toEqual(["handoff.from-warpcore.md"]);
    expect(readFileSync(join(ws, "07-projects/32-warpcore/artifacts/plan/plan.md"), "utf8")).toBe("# Plan");
    expect(readFileSync(join(ws, "07-projects/32-warpcore/handoff.md"), "utf8")).toBe("Theirs.");
    // Synapse's own files aren't touched, and the default folder stays as it was.
    expect(readFileSync(join(ws, "07-projects/32-warpcore/AGENTS.md"), "utf8")).toContain("snds/warpcore");
    expect(readFileSync(join(dir, "artifacts/plan/plan.md"), "utf8")).toBe("# Plan");

    // Only from the default folder, into the workspace, and only a folder inside it.
    expect((await call("sean", "POST", `/projects/${id}/context/move`, { path: "07-projects/other" })).status).toBe(409);
    const other = (await call("sean", "POST", "/projects", { name: "Notes" })).body.project.id;
    expect((await call("sean", "POST", `/projects/${other}/context/move`, { path: "../outside" })).status).toBe(400);
    const none = await appWith();
    const lone = (await none.call("sean", "POST", "/projects", { name: "Lone" })).body.project.id;
    expect((await none.call("sean", "POST", `/projects/${lone}/context/move`, { path: "07-projects/lone" })).status).toBe(409);
  });
});
