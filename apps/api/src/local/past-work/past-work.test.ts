import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../../db/client";
import { createImports } from "../../imports/service";
import { createContextFolders } from "../../projects/context-folder";
import { createProjectStore } from "../../projects/store";
import { createSessionStore } from "../../sessions/store";
import { findLogs, readLog } from "./logs";
import { createPastWork } from "./past-work";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const lines = (rows: object[]) => rows.map((it) => `${JSON.stringify(it)}\n`).join("");
const put = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const said = (n: number, cwd: string, at: string, type: string, text: string, more: object = {}) => ({ type, sessionId: id(n), cwd, timestamp: at, message: { role: type, content: [{ type: "text", text }] }, ...more });

// Migrated once and copied for each test: running every migration ten times took most of this file's time.
let empty: Blob;
beforeAll(async () => {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: resolve(import.meta.dirname, "../../../drizzle") });
  empty = await client.dumpDataDir("none");
  await client.close();
}, 60_000);

/** A home folder with a personal repo, a stranger's repo, a plain folder, and both apps' logs. */
async function setup({ work = null as string | null } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "wc-home-")));
  const repo = (name: string, remote: string) => {
    const dir = join(home, "Projects", name);
    put(join(dir, ".git", "config"), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${remote}\n`);
    return dir;
  };
  const mine = repo("app", "git@github.com:me/App.git");
  const theirs = repo("portal", "https://github.com/acme/portal.git");
  mkdirSync(join(home, "scratch"));
  const claude = (n: number, rows: object[]) => {
    const path = join(home, ".claude", "projects", "-p", `${id(n)}.jsonl`);
    put(path, lines(rows));
    return path;
  };
  const codex = (n: number, cwd: string, text: string, payload: object = {}) =>
    put(
      join(home, ".codex", "sessions", "2026", "12", "01", `rollout-2026-12-01T10-00-00-${id(n)}.jsonl`),
      lines([
        { timestamp: "2026-12-01T10:00:00Z", type: "session_meta", payload: { id: id(n), cwd, ...payload } },
        { timestamp: "2026-12-01T10:00:01Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>x</environment_context>" }] } },
        { timestamp: "2026-12-01T10:00:02Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } },
        { timestamp: "2026-12-01T10:00:03Z", type: "response_item", payload: { type: "function_call", name: "shell", arguments: "SECRET=1" } },
        { timestamp: "2026-12-01T10:00:04Z", type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done." }] } },
      ]),
    );

  const client = new PGlite({ loadDataDir: empty });
  const db = drizzle(client) as unknown as Db;
  const root = join(home, "warpcore");
  const projects = createProjectStore(db);
  const imports = createImports({ db, projects, contexts: createContextFolders({ root, workspaceDir: null }), root, workMarkers: [] });
  const past = createPastWork({
    imports,
    sub: "local",
    file: join(root, "past-work.json"),
    repos: async () => [],
    logins: async () => [{ login: "me", kind: work ? "personal" : null }, ...(work ? [{ login: work, kind: "work" as const }] : [])],
    home,
    env: {},
  });
  const take = async (source: "claude-code" | "codex", skip: string[] = []) => {
    const preview = (await past.preview("local", source))!;
    const plan = preview.projects.map((p) => ({ sourceId: p.sourceId, to: skip.includes(p.name) || p.work.guess === "unclear" ? ("skip" as const) : p.match ? { projectId: p.match.projectId } : ("new" as const), partition: "personal" as const }));
    await imports.start("local", preview.id, { projects: plan, loose: "skip", skippedChats: "skip", groups: [], briefs: "off" });
    await imports.settle(preview.id);
    return { preview, done: (await imports.view("local", preview.id))! };
  };
  return { home, mine, theirs, claude, codex, imports, past, projects, sessions: createSessionStore(db), take };
}

describe("reading an app's logs", () => {
  it("keeps what was said and nothing else, and names a chat as the app does", async () => {
    const { home, mine, claude } = await setup();
    claude(1, [
      said(1, mine, "2026-12-01T09:00:00Z", "user", "<command-name>/clear</command-name>"),
      said(1, mine, "2026-12-01T09:00:01Z", "user", "Fix the export\nIt does nothing."),
      { ...said(1, mine, "2026-12-01T09:00:02Z", "assistant", "Looking."), message: { content: [{ type: "text", text: "Looking." }, { type: "tool_use", input: { command: "cat .env" } }] } },
      { ...said(1, mine, "2026-12-01T09:00:03Z", "user", ""), message: { content: [{ type: "tool_result", content: "SECRET=1" }] } },
      said(1, mine, "2026-12-01T09:00:04Z", "assistant", "A helper's words", { isSidechain: true }),
      said(1, mine, "2026-12-01T09:00:05Z", "user", "A summary of before", { isCompactSummary: true }),
      { type: "ai-title", aiTitle: "Safari export", sessionId: id(1) },
    ]);
    const [log] = await findLogs("claude-code", { home, env: {} });
    const chat = await readLog("claude-code", log!);
    expect(chat).toMatchObject({ id: id(1), cwd: mine, title: "Safari export", updatedAt: "2026-12-01T09:00:02Z" });
    expect(chat!.messages.map((m) => m.text)).toEqual(["Fix the export\nIt does nothing.", "Looking."]);
  });

  it("keeps the person's words from a Claude project's thread, not the envelope around them", async () => {
    const { claude, mine } = await setup();
    const at = "2026-12-01T09:00:00Z";
    const wake = (messages: string) => `<wake reason="mention" current-time="${at}">\n  <project id="chan_1" type="project">\n    <thread ts="cmsg_1">\n${messages}\n    </thread>\n  </project>\n</wake>`;
    const path = claude(1, [
      said(1, mine, at, "user", `<coordinator-relay>\n<relay from="coordinator">\n<cited author="user" name="Ana">Fix the header &amp; footer</cited>\n<note>Start here.</note>\n</relay>\n</coordinator-relay>`),
      said(1, mine, at, "assistant", "Done."),
      said(1, mine, at, "user", wake('<message trigger="false" from="human">Older</message>\n<message trigger="true" from="human" author="Ana">Is &#34;a &lt; b&#34; right?</message>')),
      said(1, mine, at, "user", '<wake reason="external-event"><event source="github">{}</event></wake>'),
    ]);
    const chat = await readLog("claude-code", { path, at: 0 } as Parameters<typeof readLog>[1]);
    expect(chat?.title).toBe("Fix the header & footer");
    expect(chat?.messages.map((it) => it.text)).toEqual(["Fix the header & footer", "Done.", 'Is "a < b" right?']);
  });

  it("leaves out a subagent's own chats", async () => {
    const { home, mine, codex } = await setup();
    put(join(home, ".claude", "projects", "-p", id(1), "subagents", "agent-1.jsonl"), lines([said(1, mine, "2026-12-01T09:00:00Z", "user", "hi")]));
    expect(await findLogs("claude-code", { home, env: {} })).toEqual([]);
    codex(2, mine, "Look into it", { source: { subagent: { thread_spawn: {} } } });
    expect(await readLog("codex", (await findLogs("codex", { home, env: {} }))[0]!)).toBeNull();
  });
});

describe("past work on this computer", { timeout: 60_000 }, () => {
  it("finds both apps, and says whose each repo is before anything comes in", async () => {
    const { home, mine, theirs, claude, codex, past } = await setup();
    claude(1, [said(1, join(mine, "src"), "2026-12-03T09:00:00Z", "user", "Fix it")]);
    claude(2, [said(2, theirs, "2026-12-02T09:00:00Z", "user", "Portal login")]);
    claude(3, [said(3, join(home, "scratch"), "2026-12-01T09:00:00Z", "user", "Try a thing")]);
    codex(4, mine, "Add a test");
    expect(await past.status("local")).toEqual({
      apps: [
        { app: "claude-code", chats: 3, projects: 3, fresh: 3 },
        { app: "codex", chats: 1, projects: 1, fresh: 1 },
      ],
      export: null,
      auto: true,
    });
    const preview = (await past.preview("local", "claude-code"))!;
    expect(preview.projects.map((p) => [p.name, p.kind, p.description, p.work.guess])).toEqual([
      ["App", "repo", "me/App", "personal"],
      ["portal", "repo", "acme/portal", "unclear"],
      ["scratch", "folder", join("~", "scratch"), "unclear"],
    ]);
  });

  it("knows a work account's repo is work", async () => {
    const { theirs, claude, past } = await setup({ work: "acme" });
    claude(1, [said(1, theirs, "2026-12-02T09:00:00Z", "user", "Portal login")]);
    expect((await past.preview("local", "claude-code"))!.projects[0]!.work.guess).toBe("work");
  });

  it("puts a worktree's chats with its repo", async () => {
    const { home, mine, claude, past } = await setup();
    put(join(home, "trees", "fix", ".git"), `gitdir: ${join(mine, ".git", "worktrees", "fix")}\n`);
    claude(1, [said(1, join(home, "trees", "fix"), "2026-12-02T09:00:00Z", "user", "Fix it")]);
    expect((await past.preview("local", "claude-code"))!.projects.map((p) => p.sourceId)).toEqual(["repo:me/app"]);
  });

  it("gives a new project its repo, and puts the other app's chats in the same one", async () => {
    const { mine, claude, codex, past, projects, take } = await setup();
    claude(1, [said(1, mine, "2026-12-03T09:00:00Z", "user", "Fix it")]);
    codex(2, mine, "Add a test");
    expect((await take("claude-code")).done).toMatchObject({ source: "claude-code", state: "done", into: ["App"], counts: { projects: 1, chats: 1 } });
    expect((await take("codex")).done).toMatchObject({ source: "codex", into: ["App"], counts: { projects: 0, chats: 1 } });
    const made = await projects.list("local");
    expect(made.map((p) => [p.name, p.repos[0]?.remote])).toEqual([["App", "https://github.com/me/App"]]);
    expect((await past.status("local")).apps.map((it) => it.fresh)).toEqual([0, 0]);
  });

  it("brings in what's new on its own, but nothing left out, removed, or never asked for", async () => {
    const { home, mine, theirs, claude, codex, imports, past, sessions, take } = await setup();
    const first = claude(1, [said(1, mine, "2026-12-03T09:00:00Z", "user", "Fix it")]);
    claude(2, [said(2, theirs, "2026-12-02T09:00:00Z", "user", "Portal login")]);
    codex(3, mine, "Add a test");
    // Before anything was imported, nothing comes in by itself.
    await past.bringNew();
    expect(await sessions.list("local")).toEqual([]);
    await take("claude-code");
    // What was left out isn't offered as new again.
    expect((await past.status("local")).apps[0]!.fresh).toBe(0);

    const later = new Date(Date.now() + 60_000).toISOString();
    appendFileSync(first, lines([said(1, mine, later, "assistant", "Fixed.")]));
    claude(4, [said(4, mine, later, "user", "Next thing")]);
    claude(5, [said(5, theirs, later, "user", "More portal")]);
    claude(6, [said(6, join(home, "scratch"), later, "user", "A new folder")]);
    await past.set(false);
    await past.bringNew();
    expect((await sessions.list("local")).length).toBe(1);
    await past.set(true);
    await past.bringNew();
    const list = await sessions.list("local");
    expect(list.map((s) => s.title).sort()).toEqual(["Fix it", "Next thing"]);
    expect((await sessions.messages("local", list.find((s) => s.title === "Fix it")!.id))!.map((m) => m.content)).toEqual(["Fix it", "Fixed."]);
    const runs = await imports.list("local");
    expect(runs.map((r) => [r.source, r.counts.chats])).toEqual([["claude-code", 2], ["claude-code", 1]]);
    expect((await imports.chats("local", runs[0]!.id))!.length).toBe(2);
    // The new folder is the person's to pick.
    expect((await past.status("local")).apps[0]!.fresh).toBe(1);
    await past.bringNew();
    expect((await imports.list("local")).length).toBe(2);

    // Removing the later import takes only the chat it made; the one it added to stays, and the removed one doesn't come back.
    await imports.remove("local", runs[0]!.id, false);
    expect((await sessions.list("local")).map((s) => s.title)).toEqual(["Fix it"]);
    await past.bringNew();
    expect((await sessions.list("local")).map((s) => s.title)).toEqual(["Fix it"]);
    expect((await imports.list("local")).length).toBe(2);
  });

  it("says what didn't come in and why, and reads it again when asked", async () => {
    const { mine, claude, imports, past, sessions, take } = await setup();
    claude(1, [said(1, mine, "2026-12-03T09:00:00Z", "user", "Fix it")]);
    const bad = claude(2, []);
    writeFileSync(bad, "\u0000\u0000 not a log\n");
    const { done } = await take("claude-code");
    expect(done.counts).toMatchObject({ chats: 1, failed: 1 });
    expect(done.failures).toMatchObject([{ kind: "chat", sourceId: `claude-code:${id(2)}`, error: "the file is damaged" }]);
    expect(await imports.totals("local", await imports.list("local"))).toMatchObject([{ source: "claude-code", chats: 1, projects: 1, failed: 1 }]);

    writeFileSync(bad, lines([said(2, mine, "2026-12-02T09:00:00Z", "user", "The other one")]));
    const again = (await past.retry("local", "claude-code"))!;
    await imports.settle(again.id);
    expect((await sessions.list("local")).map((s) => s.title).sort()).toEqual(["Fix it", "The other one"]);
    expect((await imports.totals("local", await imports.list("local")))[0]).toMatchObject({ chats: 2, failed: 0 });
  });

  it("stops counting a missed chat whose log is gone", async () => {
    const { mine, claude, imports, past, take } = await setup();
    claude(1, [said(1, mine, "2026-12-03T09:00:00Z", "user", "Fix it")]);
    const bad = claude(2, []);
    writeFileSync(bad, "nonsense\n");
    await take("claude-code");
    unlinkSync(bad);
    expect(await past.retry("local", "claude-code")).toBeNull();
    expect((await imports.totals("local", await imports.list("local")))[0]!.failed).toBe(0);
  });

  it("finds the newest Claude export in Downloads among other zips, and leaves the file there", async () => {
    const { home, imports, past } = await setup();
    const made = join(home, "made");
    put(join(made, "conversations.json"), JSON.stringify([{ uuid: "c1", name: "Pasta", created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", chat_messages: [{ sender: "human", text: "Pasta?", content: [{ type: "text", text: "Pasta?" }] }] }]));
    put(join(made, "projects.json"), "[]");
    put(join(made, "photo.txt"), "x");
    mkdirSync(join(home, "Downloads"));
    const zip = (name: string, files: string[]) =>
      execFileSync("python3", ["-I", "-c", "import sys,zipfile,os\nz=zipfile.ZipFile(sys.argv[1],'w')\n[z.write(f,os.path.basename(f)) for f in sys.argv[2:]]\nz.close()", join(home, "Downloads", name), ...files.map((f) => join(made, f))]);
    zip("data-export.zip", ["conversations.json", "projects.json"]);
    zip("photos.zip", ["photo.txt"]);
    expect((await past.status("local")).export).toMatchObject({ chats: 1, projects: 0, fresh: 1 });
    const preview = (await past.preview("local", "claude"))!;
    await imports.start("local", preview.id, { projects: [], loose: "chats", skippedChats: "skip", groups: [], briefs: "off" });
    await imports.settle(preview.id);
    expect((await past.status("local")).export).toMatchObject({ fresh: 0 });
    expect(existsSync(join(home, "Downloads", "data-export.zip"))).toBe(true);
  });
});
