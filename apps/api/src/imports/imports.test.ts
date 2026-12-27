import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import type { TranscriptsPort } from "./agent-apps";
import { syTranscriptsRemote } from "./agent-apps";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { deflateRawSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import { ACCESS_HEADER } from "../access";
import { createApp } from "../app";
import { personFolder } from "../brain/service";
import type { Db } from "../db/client";
import { createContextFolders } from "../projects/context-folder";
import { createProjectStore } from "../projects/store";
import { createSessionStore } from "../sessions/store";
import { extensionFor } from "./claude-export";
import { createImports } from "./service";
import { workCheck } from "./work-check";
import { openZip } from "./zip";
import type { Gateway } from "../gateway";
import { parseBrief } from "./briefs";
import { parseSuggestions } from "./suggest";

const MIGRATIONS = resolve(import.meta.dirname, "../../drizzle");

/** A zip as an export is: each file deflated (or stored), a central directory, the end record. */
function zip(files: Record<string, string>, store = false): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const body = store ? raw : deflateRawSync(raw);
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, body);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(store ? 0 : 8, 10);
    head.writeUInt32LE(body.length, 20);
    head.writeUInt32LE(raw.length, 24);
    head.writeUInt16LE(nameBytes.length, 28);
    head.writeUInt32LE(offset, 42);
    central.push(head, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const at = (n: number) => `2026-11-2${n}T10:00:00Z`;
const say = (sender: "human" | "assistant", text: string, n: number, extra: object[] = []) => ({
  uuid: `m-${sender}-${n}-${text.length}`,
  sender,
  text,
  created_at: at(n),
  content: [{ type: "text", text }, ...extra],
});
const artifact = (input: object) => ({ type: "tool_use", name: "artifacts", input });

/** A claude.ai export: two projects (one with instructions and a knowledge file), chats in each and one loose. */
function claudeExport(more: { extraMessage?: boolean; canvasEdit?: boolean } = {}) {
  const projects = [
    { uuid: "p-apps", name: "SNDS Apps", description: "Sean's apps", prompt_template: "Answer in one line.", docs: [{ uuid: "d1", filename: "roadmap.md", content: "# Roadmap" }], created_at: at(1), updated_at: at(2) },
    { uuid: "p-job", name: "Client portal", description: "For Acme Corp", prompt_template: "", docs: [], created_at: at(1), updated_at: at(2) },
    { uuid: "p-starter", name: "How to use Claude", is_starter_project: true, docs: [] },
  ];
  const canvas = [
    say("human", "Draw every screen", 3),
    say("assistant", "Here it is.", 3, [artifact({ id: "screens", command: "create", type: "text/html", title: "Every screen", content: "<h1>v1</h1>" })]),
    say("human", "Make the title say v2", 4),
    say("assistant", "Done.", 4, [artifact({ id: "screens", command: "update", old_str: "v1", new_str: "v2" })]),
    ...(more.canvasEdit ? [say("human", "And v3", 5), say("assistant", "Done again.", 5, [artifact({ id: "screens", command: "update", old_str: "v2", new_str: "v3" })])] : []),
  ];
  const conversations = [
    { uuid: "c-canvas", name: "Design every screen", created_at: at(3), updated_at: more.canvasEdit ? at(5) : at(4), project_uuid: "p-apps", chat_messages: canvas },
    {
      uuid: "c-plan",
      name: "Plan the import",
      created_at: at(3),
      updated_at: more.extraMessage ? at(6) : at(3),
      project: { uuid: "p-apps" },
      chat_messages: [say("human", "Plan it", 3), say("assistant", "A plan.", 3), ...(more.extraMessage ? [say("human", "One more thing", 6)] : [])],
    },
    { uuid: "c-job", name: "Portal login", created_at: at(3), updated_at: at(3), project_uuid: "p-job", chat_messages: [say("human", "The Acme login page", 3)] },
    { uuid: "c-loose", name: "Pasta recipe", created_at: at(3), updated_at: at(3), chat_messages: [say("human", "Carbonara?", 3), say("assistant", "Eggs, pecorino, guanciale.", 3)] },
    { uuid: "c-empty", name: "", chat_messages: [] },
  ];
  return zip({ "data-export/projects.json": JSON.stringify(projects), "data-export/conversations.json": JSON.stringify(conversations), "data-export/users.json": "[]" });
}

/** A gateway that answers with `reply(system prompt)`, and keeps what it was asked and how. */
function fakeGateway(reply: (system: string) => string) {
  const asked: { alias: string; system: string; localOnly: boolean }[] = [];
  const gateway: Gateway = {
    aliases: () => [{ alias: "general", description: "", model: "local", fallback: "cloud" }],
    spend: async () => null,
    stream: async (alias, messages, _signal, options) => {
      const system = messages[0]?.role === "system" ? messages[0].content : "";
      asked.push({ alias, system, localOnly: options?.localOnly === true });
      const text = reply(system);
      return { model: "local", routing: "primary", chunks: (async function* () { yield { text }; })() };
    },
  };
  return { gateway, asked };
}

const BRIEF = "Where it stands\nThe screens are drawn.\nDecided\nTitle says v2.\nOpen\nPhone layout.\nFiles and links\nEvery screen";

let clockAt = new Date("2026-11-28T10:00:00Z");
async function setup(gateway: Gateway | null = null, agents: TranscriptsPort | null = null) {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
  const db = drizzle(client) as unknown as Db;
  const root = mkdtempSync(join(tmpdir(), "wc-imports-"));
  const projects = createProjectStore(db);
  const contexts = createContextFolders({ root, workspaceDir: null });
  const importer = createImports({ db, projects, contexts, root, workMarkers: ["acme"], gateway, agents, clock: () => clockAt });
  const sessions = createSessionStore(db);
  const verify = async (token: string) => ({ email: `${token}@example.com`, sub: token });
  const app = createApp({ verify }, sessions, null, null, null, undefined, null, null, null, null, null, null, projects, null, null, null, null, {}, null, contexts, importer);
  const call = async (who: string, method: string, path: string, body?: unknown) => {
    const raw = body instanceof Buffer;
    const res = await app.request(`/api${path}`, {
      method,
      headers: { [ACCESS_HEADER]: who, "content-type": raw ? "application/zip" : "application/json" },
      ...(body === undefined ? {} : { body: raw ? new Uint8Array(body) : JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, any> };
  };
  const ctx = (folder: string) => join(root, personFolder("sean"), folder);
  return { call, importer, sessions, projects, ctx, root };
}

describe("reading a zip", () => {
  it("reads deflated and stored entries", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wc-zip-"));
    for (const store of [false, true]) {
      const path = join(dir, `${store}.zip`);
      writeFileSync(path, zip({ "a/b.json": '{"x":1}', "c.txt": "hello" }, store));
      const z = await openZip(path);
      expect(z.entries.map((e) => e.name)).toEqual(["a/b.json", "c.txt"]);
      expect((await z.read(z.entries[1]!)).toString()).toBe("hello");
      await z.close();
    }
  });
});

describe("the Claude import (import canvas)", { timeout: 60_000 }, () => {
  it("previews what would come in, with the work check done before anything is imported", async () => {
    const { call } = await setup();
    const preview = await call("sean", "POST", "/imports/claude", claudeExport());
    expect(preview.status).toBe(201);
    expect(preview.body.projects.map((p: any) => [p.name, p.chats, p.artifacts, p.files, p.work.guess])).toEqual([
      ["SNDS Apps", 2, 1, 1, "unclear"],
      ["Client portal", 1, 0, 0, "work"],
    ]);
    expect(preview.body.projects[1].work.why).toBe("It mentions acme.");
    // The starter project and the empty chat aren't offered.
    expect(preview.body.loose).toEqual({ chats: 1, newChats: 1, artifacts: 0 });
    // Nothing came in yet.
    expect((await call("sean", "GET", "/projects")).body.projects).toEqual([]);
  });

  it("refuses a file that isn't a Claude export", async () => {
    const { call } = await setup();
    expect((await call("sean", "POST", "/imports/claude", Buffer.from("not a zip"))).status).toBe(400);
    expect((await call("sean", "POST", "/imports/claude", zip({ "notes.txt": "hi" }))).status).toBe(400);
  });

  it("reads Claude Code and Codex chats through Synapse, one project per repository, and resumes them here", async () => {
    const turns = (who: string) => [
      { role: "user" as const, text: `Fix the export (${who})`, at: "2026-11-27T09:00:00Z" },
      { role: "assistant" as const, text: "Fixed.", at: "2026-11-27T09:01:00Z" },
    ];
    const listed = [
      { app: "claude-code" as const, id: "aaaa-1111", cwd: "/Users/s/Projects/warpcore", repo: "warpcore", title: "Fix the export", updated: 1795000000, messages: 2 },
      { app: "codex" as const, id: "bbbb-2222", cwd: "/Users/s/Projects/warpcore/apps", repo: "warpcore", title: "Add a queue test", updated: 1795000100, messages: 2 },
      { app: "claude-code" as const, id: "cccc-3333", cwd: "/Users/s/Projects/synapse", repo: "synapse", title: "Gone since", updated: 1795000200, messages: 2 },
    ];
    const port: TranscriptsPort = {
      list: async () => listed,
      read: async (app, id) => (id === "cccc-3333" ? null : { session: listed.find((l) => l.id === id)!, turns: turns(app), cut: false }),
    };
    const { call, sessions, importer } = await setup(null, port);
    const other = await call("sean", "POST", "/imports/agents", { app: "codex" });
    expect(other.body.projects.map((p: any) => [p.name, p.chats])).toEqual([["warpcore", 1]]);
    await call("sean", "POST", `/imports/${other.body.id}/run`, { projects: [{ sourceId: "repo:warpcore", to: "new", partition: "personal" }], briefs: "off" });
    await importer.settle(other.body.id);
    const preview = await call("sean", "POST", "/imports/agents", { app: "claude-code" });
    expect(preview.status).toBe(201);
    expect(preview.body.source).toBe("claude-code");
    // The repo Codex worked in already has a project, and Claude Code's chats go there too.
    expect(preview.body.projects.map((p: any) => [p.name, p.chats, p.match?.imported])).toEqual([["warpcore", 1, true]]);
    expect(preview.body.skipped).toEqual(["Gone since: couldn't be read"]);
    const ran = await call("sean", "POST", `/imports/${preview.body.id}/run`, { projects: [{ sourceId: "repo:warpcore", to: "new", partition: "personal" }], briefs: "off" });
    expect(ran.status).toBe(202);
    await importer.settle(preview.body.id);
    const list = await sessions.list("sean");
    const imported = list.filter((s) => s.imported);
    expect(imported.map((s) => s.imported?.source).sort()).toEqual(["claude-code", "codex"]);
  });

  it("says why agent apps can't be read: no Synapse here, or Synapse's door is off", async () => {
    const none = await setup();
    const off = await none.call("sean", "POST", "/imports/agents", { app: "codex" });
    expect([off.status, off.body.error.message]).toEqual([503, "Connect Synapse on your Mac to read its agent apps."]);
    const closed = await setup(null, syTranscriptsRemote({ url: "http://voyager:7414", token: "t".repeat(32), fetchFn: async () => new Response("", { status: 404 }) }));
    const said = await closed.call("sean", "POST", "/imports/agents", { app: "codex" });
    expect([said.status, said.body.error.message]).toEqual([503, "Turn on agent apps in Synapse on your Mac."]);
  });

  it("takes a big export in pieces, refuses one out of order, and previews it once every piece is in", async () => {
    const { call } = await setup();
    const file = claudeExport();
    const started = await call("sean", "POST", "/imports/claude/uploads", { size: file.length });
    expect(started.status).toBe(201);
    const { upload } = started.body;
    const half = Math.ceil(file.length / 2);
    expect((await call("sean", "PUT", `/imports/claude/uploads/${upload}?offset=0`, file.subarray(0, half))).body.received).toBe(half);
    // Sent again from the start, after a dropped connection: refused, with where to carry on from.
    const again = await call("sean", "PUT", `/imports/claude/uploads/${upload}?offset=0`, file.subarray(0, half));
    expect([again.status, again.body.received]).toEqual([409, half]);
    expect((await call("sean", "GET", `/imports/claude/uploads/${upload}`)).body.received).toBe(half);
    expect((await call("sean", "PUT", `/imports/claude/uploads/${upload}?offset=${half}`, file.subarray(half))).body.received).toBe(file.length);
    const preview = await call("sean", "POST", `/imports/claude/uploads/${upload}/done`);
    expect(preview.status).toBe(201);
    expect(preview.body.projects.map((p: any) => p.name)).toEqual(["SNDS Apps", "Client portal"]);
    // Someone else's upload id is no one's.
    expect((await call("other", "GET", `/imports/claude/uploads/${upload}`)).status).toBe(404);
    expect((await call("sean", "POST", "/imports/claude/uploads", { size: 5 * 1024 ** 3 })).status).toBe(413);
  });

  it("brings in projects, chats and artifacts: a work project into the Work space, loose chats into Chats", async () => {
    const { call, importer, sessions, ctx } = await setup();
    const preview = (await call("sean", "POST", "/imports/claude", claudeExport())).body;
    const run = await call("sean", "POST", `/imports/${preview.id}/run`, {
      projects: [
        { sourceId: "p-apps", to: "new", partition: "personal" },
        { sourceId: "p-job", to: "new", partition: "work" },
      ],
      loose: "chats",
    });
    expect(run.status).toBe(202);
    await importer.settle(preview.id);
    const done = (await call("sean", "GET", `/imports/${preview.id}`)).body.import;
    expect(done).toMatchObject({ state: "done", counts: { projects: 2, chats: 4, artifacts: 1, files: 1, failed: 0 }, failures: [] });

    const projects = (await call("sean", "GET", "/projects")).body.projects as any[];
    const apps = projects.find((p) => p.name === "SNDS Apps");
    const job = projects.find((p) => p.name === "Client portal");
    expect(apps).toMatchObject({ partition: "personal", instructions: "Answer in one line." });
    expect(job).toMatchObject({ partition: "work" });

    const list = await sessions.list("sean");
    const byTitle = Object.fromEntries(list.map((s: any) => [s.title, s]));
    expect(byTitle["Design every screen"]).toMatchObject({ projectId: apps.id, imported: { source: "claude", url: "https://claude.ai/chat/c-canvas" } });
    expect(byTitle["Portal login"]).toMatchObject({ projectId: job.id, partition: "work" });
    expect(byTitle["Pasta recipe"]).toMatchObject({ projectId: null });
    const msgs = await sessions.messages("sean", byTitle["Design every screen"].id);
    expect(msgs!.map((m) => [m.role, m.content])).toEqual([
      ["user", "Draw every screen"],
      ["assistant", "Here it is."],
      ["user", "Make the title say v2"],
      ["assistant", "Done."],
    ]);

    // The artifact at its latest version, as a folder in the project's context folder.
    const artifacts = join(ctx("snds-apps"), "artifacts");
    const [folder] = readdirSync(artifacts);
    expect(folder).toMatch(/^every-screen-/);
    expect(readFileSync(join(artifacts, folder!, "every-screen.html"), "utf8")).toBe("<h1>v2</h1>");
    expect(readFileSync(join(artifacts, folder!, "artifact.md"), "utf8")).toContain('chat_url: "https://claude.ai/chat/c-canvas"');
    expect(readFileSync(join(ctx("snds-apps"), "files", "roadmap.md"), "utf8")).toBe("# Roadmap");
  });

  it("imports again bringing only what changed, and keeps both copies of an artifact changed in both", async () => {
    const { call, importer, sessions, ctx } = await setup();
    const first = (await call("sean", "POST", "/imports/claude", claudeExport())).body;
    const plan = { projects: [{ sourceId: "p-apps", to: "new" }], loose: "skip" };
    await call("sean", "POST", `/imports/${first.id}/run`, plan);
    await importer.settle(first.id);

    // Sean edits the artifact in its folder; Claude gets a new message and a new version.
    const artifacts = join(ctx("snds-apps"), "artifacts");
    const [folder] = readdirSync(artifacts);
    writeFileSync(join(artifacts, folder!, "every-screen.html"), "<h1>mine</h1>");

    const again = (await call("sean", "POST", "/imports/claude", claudeExport({ extraMessage: true, canvasEdit: true }))).body;
    const apps = again.projects.find((p: any) => p.sourceId === "p-apps");
    expect(apps).toMatchObject({ newChats: 0, match: { name: "SNDS Apps", imported: true } });
    await call("sean", "POST", `/imports/${again.id}/run`, plan);
    await importer.settle(again.id);
    expect((await call("sean", "GET", `/imports/${again.id}`)).body.import.counts).toMatchObject({ projects: 0, chats: 2, artifacts: 1 });

    // No second project; the chat gained just its new messages.
    expect((await call("sean", "GET", "/projects")).body.projects.map((p: any) => p.name)).toEqual(["SNDS Apps"]);
    const plan2 = (await sessions.list("sean")).find((s: any) => s.title === "Plan the import")!;
    expect((await sessions.messages("sean", plan2.id))!.map((m) => m.content)).toEqual(["Plan it", "A plan.", "One more thing"]);
    // Changed in both: Sean's copy stays, Claude's sits beside it.
    expect(readFileSync(join(artifacts, folder!, "every-screen.html"), "utf8")).toBe("<h1>mine</h1>");
    expect(readFileSync(join(artifacts, folder!, "every-screen.from-claude.html"), "utf8")).toBe("<h1>v3</h1>");
  });

  it("files into a project already here, keeps its own instructions, and keeps Claude's as a file", async () => {
    const { call, importer, ctx } = await setup();
    const mine = (await call("sean", "POST", "/projects", { name: "Apps" })).body.project;
    await call("sean", "PATCH", `/projects/${mine.id}`, { instructions: "Mine first." });
    const preview = (await call("sean", "POST", "/imports/claude", claudeExport())).body;
    await call("sean", "POST", `/imports/${preview.id}/run`, { projects: [{ sourceId: "p-apps", to: { projectId: mine.id } }], loose: "skip" });
    await importer.settle(preview.id);
    const after = (await call("sean", "GET", `/projects/${mine.id}`)).body.project;
    expect(after.instructions).toBe("Mine first.");
    expect(readFileSync(join(ctx("apps"), "files", "claude-instructions.md"), "utf8")).toBe("Answer in one line.");
    expect(existsSync(join(ctx("snds-apps")))).toBe(false);
  });

  it("shows nobody else's import", async () => {
    const { call } = await setup();
    const preview = (await call("sean", "POST", "/imports/claude", claudeExport())).body;
    expect((await call("ana", "GET", `/imports/${preview.id}`)).status).toBe(404);
    expect((await call("ana", "POST", `/imports/${preview.id}/run`, { projects: [] })).status).toBe(404);
    expect((await call("ana", "GET", "/imports")).body.imports).toEqual([]);
  });
});

describe("the work check (decision 3)", () => {
  const project = { name: "Thing", description: "", instructions: "", files: [] };
  it("says work on a marker, personal on one of the person's repos, else unclear", () => {
    expect(workCheck(project, [{ title: "x", messages: [{ role: "user", text: "the ACME dashboard", at: null }] }], ["acme"], [])).toEqual({ guess: "work", why: "Its chats mention acme." });
    expect(workCheck({ ...project, instructions: "Code is in snds/warpcore" }, [], ["acme"], ["snds/warpcore"]).guess).toBe("personal");
    expect(workCheck(project, [], [], []).guess).toBe("unclear");
  });
  it("names files by type", () => {
    expect(extensionFor("text/html")).toBe("html");
    expect(extensionFor("application/vnd.ant.code", "Python")).toBe("py");
    expect(extensionFor("application/vnd.ant.react")).toBe("jsx");
  });
});

describe("resume briefs and Suggest projects (decisions 9 and 20)", { timeout: 60_000 }, () => {
  it("writes each imported chat a brief on the local model, kept in briefs/ and read by its replies", async () => {
    const { gateway, asked } = fakeGateway(() => BRIEF);
    const { call, importer, sessions, ctx } = await setup(gateway);
    const preview = (await call("sean", "POST", "/imports/claude", claudeExport())).body;
    await call("sean", "POST", `/imports/${preview.id}/run`, { projects: [{ sourceId: "p-apps", to: "new" }], loose: "skip" });
    await importer.settle(preview.id);
    expect(asked.length).toBe(2);
    expect(asked.every((a) => a.localOnly && a.alias === "general")).toBe(true);
    const briefs = readdirSync(join(ctx("snds-apps"), "briefs"));
    expect(briefs).toHaveLength(2);
    const chat = (await sessions.list("sean")).find((s: any) => s.title === "Design every screen")!;
    expect(chat).toMatchObject({ hasBrief: true });
    const brief = await sessions.importBrief("sean", chat.id);
    expect(brief).toContain("## Decided\n\nTitle says v2.");
    expect(brief).toContain("written_by: local model");

    // Start again from the brief: a new chat in the same project, holding only the brief.
    const again = await call("sean", "POST", `/sessions/${chat.id}/restart-from-brief`, {});
    expect(again.status).toBe(201);
    expect(again.body.session).toMatchObject({ projectId: chat.projectId, lastSeq: 0, hasBrief: true });
    expect(await sessions.importBrief("sean", again.body.session.id)).toBe(brief);
    expect((await call("ana", "POST", `/sessions/${chat.id}/restart-from-brief`, {})).status).toBe(404);
  });

  it("writes a plain brief when the model can't, and none is lost", async () => {
    const { gateway } = fakeGateway(() => "I can't help with that.");
    const { call, importer, sessions } = await setup(gateway);
    const preview = (await call("sean", "POST", "/imports/claude", claudeExport())).body;
    await call("sean", "POST", `/imports/${preview.id}/run`, { projects: [{ sourceId: "p-apps", to: "new" }], loose: "skip" });
    await importer.settle(preview.id);
    const chat = (await sessions.list("sean")).find((s: any) => s.title === "Design every screen")!;
    expect(await sessions.importBrief("sean", chat.id)).toContain("written_by: no model");
  });

  it("suggests projects for loose chats, and brings in the groups the person approves", async () => {
    const { gateway } = fakeGateway((system) => (system.includes("group chats") ? '```json\n[{"name": "Cooking", "chats": [1], "project": null}]\n```' : BRIEF));
    const { call, importer, sessions } = await setup(gateway);
    const preview = (await call("sean", "POST", "/imports/claude", claudeExport())).body;
    const suggested = await call("sean", "POST", `/imports/${preview.id}/suggest`, {});
    expect(suggested.body.suggestions).toEqual([{ name: "Cooking", chats: ["c-loose"], into: null }]);
    await call("sean", "POST", `/imports/${preview.id}/run`, { projects: [], groups: [{ name: "Cooking", chats: ["c-loose"], to: "new" }], loose: "chats" });
    await importer.settle(preview.id);
    const cooking = (await call("sean", "GET", "/projects")).body.projects.find((p: any) => p.name === "Cooking");
    expect(cooking).toBeTruthy();
    const pasta = (await sessions.list("sean")).find((s: any) => s.title === "Pasta recipe")!;
    expect(pasta.projectId).toBe(cooking.id);
  });

  it("reads the model's answers loosely, dropping what doesn't fit", () => {
    const chats = [{ sourceId: "a" }, { sourceId: "b" }] as never[];
    expect(parseSuggestions('Here: [{"name":"X","chats":[1,2,9]},{"name":"Y","chats":[2]},{"chats":[1],"project":"warpcore"}]', chats, ["Warpcore"])).toEqual([{ name: "X", chats: ["a", "b"], into: null }]);
    expect(parseSuggestions("no json", chats, [])).toEqual([]);
    expect(parseBrief("**Where it stands:** Done.\n**Decided:** A.\n**Open:** B.\n**Files and links:** none")).toMatchObject({ "Where it stands": "Done.", Open: "B." });
    expect(parseBrief("nothing useful")).toBeNull();
  });
});

describe("Remove an import, with Undo (decision 13)", { timeout: 60_000 }, () => {
  it("takes out its chats and the project it made, brings them back on Undo, and deletes them once Undo has passed", async () => {
    clockAt = new Date("2026-11-28T10:00:00Z");
    const { call, importer, sessions, ctx } = await setup();
    const preview = (await call("sean", "POST", "/imports/claude", claudeExport())).body;
    await call("sean", "POST", `/imports/${preview.id}/run`, { projects: [{ sourceId: "p-apps", to: "new" }], loose: "chats" });
    await importer.settle(preview.id);
    const active = async () => (await sessions.list("sean")).map((s: any) => s.title).sort();
    expect(await active()).toEqual(["Design every screen", "Pasta recipe", "Plan the import"]);

    const removed = await call("sean", "POST", `/imports/${preview.id}/remove`, {});
    expect(removed.body.undoUntil).toBe("2026-11-28T10:10:00.000Z");
    expect(await active()).toEqual([]);
    expect((await call("sean", "GET", "/projects")).body.projects).toEqual([]);

    expect((await call("sean", "POST", `/imports/${preview.id}/undo-remove`, {})).status).toBe(204);
    expect(await active()).toEqual(["Design every screen", "Pasta recipe", "Plan the import"]);
    expect((await call("sean", "GET", "/projects")).body.projects.map((p: any) => p.name)).toEqual(["SNDS Apps"]);
    expect((await call("sean", "GET", `/imports/${preview.id}`)).body.import.state).toBe("done");

    // Removed again, and Undo's ten minutes pass: gone for good. Artifact files stay, since files wasn't asked.
    await call("sean", "POST", `/imports/${preview.id}/remove`, {});
    clockAt = new Date("2026-11-28T10:11:00Z");
    expect((await call("sean", "POST", `/imports/${preview.id}/undo-remove`, {})).status).toBe(409);
    await call("sean", "GET", "/imports");
    expect(await sessions.list("sean", { archived: true })).toEqual([]);
    expect((await call("sean", "GET", "/projects?archived=true")).body.projects).toEqual([]);
    expect(readdirSync(join(ctx("snds-apps"), "artifacts"))).toHaveLength(1);
  });
});
