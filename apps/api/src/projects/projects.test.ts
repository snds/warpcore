import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import { projectPath, UpdateProjectRequest } from "@warpcore/contracts";
import type { Db } from "../db/client";
import { downloadSources, projects, sessions, tasks } from "../db/schema";
import { createSessionStore } from "../sessions/store";
import { createTaskStore } from "../tasks/store";
import { createProjectStore, folderFor, toProject, type ProjectRow } from "./store";

const MIGRATIONS = resolve(import.meta.dirname, "../../drizzle");

/** A copy of the migrations folder that stops before `tag`, so a test can load old data and then migrate on. */
function migrationsBefore(tag: string): string {
  const dir = mkdtempSync(join(tmpdir(), "wc-migrations-"));
  cpSync(MIGRATIONS, dir, { recursive: true });
  const journalPath = join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
  const at = journal.entries.findIndex((e) => e.tag === tag);
  expect(at).toBeGreaterThan(0);
  writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, at) }));
  return dir;
}

async function freshDb() {
  const client = new PGlite();
  const db = drizzle(client) as unknown as Db;
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
  return db;
}

const task = { title: "t", instructions: "do it", plan: ["a"], alias: "coding", spendCapUsd: "2", repoRemote: "https://github.com/snds/warpcore.git", repoBaseRef: "main" };

describe("migration 0017_projects (T1.2)", { timeout: 30_000 }, () => {
  it("turns each tag into a project and gives every task one, losing nothing", async () => {
    const client = new PGlite();
    const old = drizzle(client);
    await migrate(old, { migrationsFolder: migrationsBefore("0017_projects") });
    // Data as it is before 0017: tags on chats, tasks hanging off chats.
    const rows = await old.execute(sql`
      insert into sessions (owner_sub, title, project_tag) values
        ('sean', 'a', 'Warpcore'), ('sean', 'b', 'Warpcore'), ('sean', 'c', 'warpcore!'), ('sean', 'd', null), ('ana', 'e', 'Warpcore')
      returning id, title`);
    const id = Object.fromEntries((rows.rows as { id: string; title: string }[]).map((r) => [r.title, r.id]));
    for (const [owner, chat] of [["sean", "a"], ["sean", "c"], ["sean", "d"], ["ana", "e"]] as const) {
      await old.execute(sql`insert into tasks (owner_sub, session_id, title, instructions, plan, alias, spend_cap_usd, repo_remote, repo_base_ref)
        values (${owner}, ${id[chat]}, 't', 'do it', '["a"]', 'coding', 2, 'https://github.com/snds/warpcore.git', 'main')`);
    }

    await migrate(old, { migrationsFolder: MIGRATIONS });
    const db = old as unknown as Db;

    const made = await db.select({ owner: projects.ownerSub, name: projects.name, folder: projects.folder, unsorted: projects.unsorted }).from(projects).orderBy(projects.ownerSub, projects.name);
    expect(made).toEqual([
      { owner: "ana", name: "Warpcore", folder: "warpcore", unsorted: false },
      { owner: "sean", name: "Unsorted", folder: "unsorted", unsorted: true },
      { owner: "sean", name: "Warpcore", folder: "warpcore", unsorted: false },
      // Same slug as "Warpcore", so its folder gets a number.
      { owner: "sean", name: "warpcore!", folder: "warpcore-2", unsorted: false },
    ]);
    const byTask = await old.execute(sql`select s.title as chat, p.name as project, p.owner_sub as owner from tasks t join projects p on p.id = t.project_id join sessions s on s.id = t.session_id order by s.title`);
    expect(byTask.rows).toEqual([
      { chat: "a", project: "Warpcore", owner: "sean" },
      { chat: "c", project: "warpcore!", owner: "sean" },
      { chat: "d", project: "Unsorted", owner: "sean" },
      { chat: "e", project: "Warpcore", owner: "ana" },
    ]);
    const chats = await old.execute(sql`select s.title, p.name from sessions s left join projects p on p.id = s.project_id order by s.title`);
    expect(chats.rows.map((r: Record<string, unknown>) => [r.title, r.name])).toEqual([["a", "Warpcore"], ["b", "Warpcore"], ["c", "warpcore!"], ["d", null], ["e", "Warpcore"]]);
    await expect(old.execute(sql`select count(*)::int as n from tasks`)).resolves.toMatchObject({ rows: [{ n: 4 }] });
  });
});

describe("migration 0018_conversations (T1.3)", { timeout: 30_000 }, () => {
  it("gives every doc its owner and project, and marks existing titles as the person's", async () => {
    const client = new PGlite();
    const old = drizzle(client);
    await migrate(old, { migrationsFolder: migrationsBefore("0018_conversations") });
    const made = await old.execute(sql`
      insert into sessions (owner_sub, title, project_tag) values ('sean', 'Named', 'Warpcore'), ('sean', null, null)
      returning id, title`);
    const [named, loose] = made.rows as { id: string; title: string | null }[];
    await old.execute(sql`update sessions s set project_id = p.id from projects p where p.name = s.project_tag`);
    await old.execute(sql`insert into projects (owner_sub, name, folder) values ('sean', 'Warpcore', 'warpcore') on conflict do nothing`);
    await old.execute(sql`update sessions s set project_id = p.id from projects p where p.owner_sub = s.owner_sub and p.name = s.project_tag`);
    await old.execute(sql`insert into docs (session_id, title) values (${named!.id}, 'In a project'), (${loose!.id}, 'In no project')`);

    await migrate(old, { migrationsFolder: MIGRATIONS });

    const chats = await old.execute(sql`select title, named_by from sessions order by title nulls last`);
    expect(chats.rows).toEqual([{ title: "Named", named_by: "person" }, { title: null, named_by: null }]);
    const docRows = await old.execute(sql`select d.title, d.owner_sub, p.name from docs d join projects p on p.id = d.project_id order by d.title`);
    expect(docRows.rows).toEqual([
      { title: "In a project", owner_sub: "sean", name: "Warpcore" },
      { title: "In no project", owner_sub: "sean", name: "Unsorted" },
    ]);
  });
});

describe("projects (T1.2)", { timeout: 30_000 }, () => {
  it("slugs a name into a folder that's never empty", () => {
    expect(folderFor("My App")).toBe("my-app");
    expect(folderFor("  Café / Synapse  ")).toBe("cafe-synapse");
    expect(folderFor("!!!")).toBe("project");
  });

  it("finds a project by name, or makes one with a free folder", async () => {
    const store = createProjectStore(await freshDb());
    const first = await store.ensure("sean", "My App");
    expect(await store.ensure("sean", "My App")).toMatchObject({ id: first.id, folder: "my-app" });
    expect(await store.ensure("sean", "my app")).toMatchObject({ folder: "my-app-2" });
    expect(await store.ensure("ana", "My App")).toMatchObject({ folder: "my-app" });
  });

  it("makes a new project, or says the name is taken and whether it's inactive (audit G7)", async () => {
    const store = createProjectStore(await freshDb());
    const made = await store.create("sean", "Warpcore", "work");
    expect("taken" in made).toBe(false);
    expect((made as ProjectRow).partition).toBe("work");
    const again = await store.create("sean", " Warpcore ");
    expect(again).toEqual({ taken: expect.objectContaining({ id: (made as ProjectRow).id }) });
    await store.update("sean", (made as ProjectRow).id, { archived: true });
    const inactive = await store.create("sean", "Warpcore");
    expect("taken" in inactive && inactive.taken.archivedAt).not.toBeNull();
    expect("taken" in (await store.create("ana", "Warpcore"))).toBe(false);
  });

  it("keeps the person's icon and colour, and goes back to the defaults on null (TH.3)", async () => {
    const store = createProjectStore(await freshDb());
    const made = await store.ensure("sean", "Warpcore");
    expect(toProject(made)).toMatchObject({ icon: null, swatch: null });
    const marked = await store.update("sean", made.id, { icon: "cube", swatch: 10 });
    expect(toProject(marked as ProjectRow)).toMatchObject({ icon: "cube", swatch: 10, name: "Warpcore" });
    const reset = await store.update("sean", made.id, { icon: null, swatch: null });
    expect(toProject(reset as ProjectRow)).toMatchObject({ icon: null, swatch: null });
  });

  it("keeps the person's instructions for a project, trimmed, and none to start (Project Settings)", async () => {
    const store = createProjectStore(await freshDb());
    const made = await store.ensure("sean", "Warpcore");
    expect(toProject(made).instructions).toBe("");
    const set = await store.update("sean", made.id, { instructions: "  Use Unicron parts only.\n" });
    expect(toProject(set as ProjectRow).instructions).toBe("Use Unicron parts only.");
    expect(UpdateProjectRequest.safeParse({ instructions: "x".repeat(10_001) }).success).toBe(false);
  });

  it("keeps its repos, a default that new tasks start in, its Linear switch and what it tells you about (Project Settings)", async () => {
    const db = await freshDb();
    const store = createProjectStore(db);
    const chats = createSessionStore(db);
    const taskStore = createTaskStore(db);
    const chat = await chats.create("sean", { title: "x", projectTag: "Harbour", partition: "personal" });
    const id = chat.projectId!;
    expect(toProject((await store.get("sean", id))!)).toMatchObject({ repos: [], defaultRepo: null, linear: true, notify: "needs_you" });
    const a = { remote: "https://github.com/snds/harbour", baseRef: "main" };
    const b = { remote: "https://github.com/snds/tides", baseRef: "dev" };
    expect(await store.update("sean", id, { defaultRepo: a.remote })).toBe("no_repo");
    const set = await store.update("sean", id, { repos: [a, b, a], defaultRepo: b.remote, linear: false, notify: "nothing" });
    expect(toProject(set as ProjectRow)).toMatchObject({ repos: [a, b], defaultRepo: b.remote, linear: false, notify: "nothing" });
    const named = (await taskStore.create("sean", chat.id, { instructions: "Fix it", alias: "coding", spendCapUsd: 2, policy: "auto", urgent: false, repo: a }))!;
    const unnamed = (await taskStore.create("sean", chat.id, { instructions: "Fix it", alias: "coding", spendCapUsd: 2, policy: "auto", urgent: false, repo: null }))!;
    expect([named.repoRemote, unnamed.repoRemote, unnamed.repoBaseRef]).toEqual([a.remote, b.remote, "dev"]);
    // Removing the default's repo makes the first one left the default, and clears it when none is left.
    expect(toProject((await store.update("sean", id, { repos: [a] })) as ProjectRow)).toMatchObject({ repos: [a], defaultRepo: a.remote });
    expect(toProject((await store.update("sean", id, { repos: [] })) as ProjectRow)).toMatchObject({ repos: [], defaultRepo: null });
    expect(UpdateProjectRequest.safeParse({ repos: [{ remote: "http://insecure.example/x" }] }).success).toBe(false);
    expect(UpdateProjectRequest.safeParse({ notify: "always" }).success).toBe(false);
  });

  it("keeps a renamed project on the download sources it was on", async () => {
    const db = await freshDb();
    const store = createProjectStore(db);
    const chat = await createSessionStore(db).create("sean", { title: "x", projectTag: "Harbour", partition: "personal" });
    const row = { ownerSub: "sean", scheme: "https", host: "npm.example", pathPrefix: "/" };
    await db.insert(downloadSources).values([
      { ...row, id: "00000000-0000-4000-8000-000000000001", name: "Picked", projects: ["Harbour", "Tides"] },
      { ...row, id: "00000000-0000-4000-8000-000000000002", name: "Every", projects: [] },
      { ...row, id: "00000000-0000-4000-8000-000000000003", name: "Other", projects: ["Tides"] },
    ]);
    await store.update("sean", chat.projectId!, { name: "Port" });
    const lists = (await db.select().from(downloadSources)).sort((x, y) => x.id.localeCompare(y.id)).map((s) => s.projects);
    expect(lists).toEqual([["Port", "Tides"], [], ["Tides"]]);
  });

  it("pins and marks unread without moving it in the list, and unpins and clears (TH.3)", async () => {
    const store = createProjectStore(await freshDb());
    const made = await store.ensure("sean", "Warpcore");
    expect(toProject(made)).toMatchObject({ pinned: false, unread: false });
    const marked = (await store.update("sean", made.id, { pinned: true, unread: true })) as ProjectRow;
    expect(toProject(marked)).toMatchObject({ pinned: true, unread: true });
    expect(marked.updatedAt.getTime()).toBe(made.updatedAt.getTime());
    const again = (await store.update("sean", made.id, { pinned: true })) as ProjectRow;
    expect(again.pinnedAt?.getTime()).toBe(marked.pinnedAt?.getTime());
    const cleared = (await store.update("sean", made.id, { pinned: false, unread: false })) as ProjectRow;
    expect(toProject(cleared)).toMatchObject({ pinned: false, unread: false });
  });

  it("makes a project inactive with its chats, and active again brings back just those (TH.3)", async () => {
    const db = await freshDb();
    const store = createProjectStore(db);
    const chats = createSessionStore(db);
    const open = await chats.create("sean", { title: "open", projectTag: "Harbour", partition: "personal" });
    const earlier = await chats.create("sean", { title: "earlier", projectTag: "Harbour", partition: "personal" });
    await chats.update("sean", earlier.id, { archived: true });
    const id = open.projectId!;
    expect(toProject((await store.update("sean", id, { archived: true })) as ProjectRow).archived).toBe(true);
    expect((await chats.get("sean", open.id))!.archivedAt).not.toBeNull();
    expect(await chats.get("sean", open.id)).toMatchObject({ projectId: id, projectTag: "Harbour" });
    await store.update("sean", id, { archived: false });
    expect((await chats.get("sean", open.id))!.archivedAt).toBeNull();
    expect((await chats.get("sean", earlier.id))!.archivedAt).not.toBeNull();
  });

  it("deletes a project and everything specific to it, but not while a task runs, and never Unsorted (TH.3)", async () => {
    const db = await freshDb();
    const store = createProjectStore(db);
    const chats = createSessionStore(db);
    const taskStore = createTaskStore(db);
    const chat = await chats.create("sean", { title: "x", projectTag: "Harbour", partition: "personal" });
    const other = await chats.create("sean", { title: "y", partition: "personal" });
    const made = (await taskStore.create("sean", chat.id, { instructions: "Fix the build", alias: "coding", spendCapUsd: 2, policy: "auto", urgent: false, repo: null }))!;
    const harbour = chat.projectId!;
    expect(await store.remove("ana", harbour)).toBeNull();
    await db.update(tasks).set({ state: "running" }).where(sql`id = ${made.id}`);
    expect(await store.remove("sean", harbour)).toBe("working");
    await db.update(tasks).set({ state: "done" }).where(sql`id = ${made.id}`);
    expect(await store.remove("sean", harbour)).toEqual({ deletedDocs: [] });
    expect(await store.get("sean", harbour)).toBeNull();
    expect(await chats.get("sean", chat.id)).toBeNull();
    expect(await taskStore.get("sean", made.id)).toBeNull();
    expect(await chats.get("sean", other.id)).not.toBeNull();
    expect(await store.remove("sean", (await store.unsorted("sean")).id)).toBe("unsorted");
  });

  it("keeps one Unsorted project per person", async () => {
    const store = createProjectStore(await freshDb());
    const [a, b] = await Promise.all([store.unsorted("sean"), store.unsorted("sean")]);
    expect(a.id).toBe(b.id);
    expect(a).toMatchObject({ name: "Unsorted", unsorted: true });
  });

  it("puts a project's folder in the computer's Projects folder (D17)", () => {
    expect(projectPath("/Users/sean", "warpcore")).toBe("/Users/sean/Projects/warpcore");
    expect(projectPath("C:\\Users\\sean\\", "warpcore", "\\")).toBe("C:\\Users\\sean\\Projects\\warpcore");
  });
});

describe("a project is the root (D17)", { timeout: 30_000 }, () => {
  it("files a chat's tasks in its project, and Unsorted when it has none", async () => {
    const db = await freshDb();
    const chats = createSessionStore(db);
    const taskStore = createTaskStore(db);
    const tagged = await chats.create("sean", { title: "x", projectTag: "Warpcore", partition: "personal" });
    const loose = await chats.create("sean", { title: "y", partition: "personal" });
    expect(tagged).toMatchObject({ projectTag: "Warpcore", kind: "conversation" });
    expect(tagged.projectId).not.toBeNull();
    expect(loose.projectId).toBeNull();

    const request = { instructions: "Fix the build", alias: "coding", spendCapUsd: 2, policy: "auto", urgent: false, repo: { remote: task.repoRemote, baseRef: "main" } } as const;
    const inProject = (await taskStore.create("sean", tagged.id, request))!;
    const unsorted = (await taskStore.create("sean", loose.id, request))!;
    expect(inProject.projectId).toBe(tagged.projectId);
    expect(inProject.engine).toBe("claude-code");
    // Unsorted reads as "no tag", as a chat in no project did, so sources and allowances behave as before.
    expect((await taskStore.load(unsorted.id))!.projectTag).toBeNull();
    expect((await taskStore.load(inProject.id))!.projectTag).toBe("Warpcore");
  });

  it("moves a chat between projects by its tag, and out of them", async () => {
    const db = await freshDb();
    const chats = createSessionStore(db);
    const chat = await chats.create("sean", { title: "x", partition: "personal" });
    const moved = (await chats.update("sean", chat.id, { projectTag: "Synapse" }))!;
    expect(moved.projectTag).toBe("Synapse");
    const project = (await createProjectStore(db).list("sean")).find((p) => p.name === "Synapse")!;
    expect(moved.projectId).toBe(project.id);
    expect(await chats.update("sean", chat.id, { projectTag: null })).toMatchObject({ projectTag: null, projectId: null });
  });

  it("keeps a task when its conversation is deleted", async () => {
    const db = await freshDb();
    const chats = createSessionStore(db);
    const taskStore = createTaskStore(db);
    const chat = await chats.create("sean", { title: "x", projectTag: "Warpcore", partition: "personal" });
    const made = (await taskStore.create("sean", chat.id, { instructions: "Fix the build", alias: "coding", spendCapUsd: 2, policy: "auto", urgent: false, repo: { remote: task.repoRemote, baseRef: "main" } }))!;
    expect(await chats.remove("sean", chat.id)).toBe(true);
    const kept = await taskStore.get("sean", made.id);
    expect(kept).not.toBeNull();
    expect(kept!.task).toMatchObject({ sessionId: null, projectId: chat.projectId });
    expect(kept!.sessionTitle).toBeNull();
    expect(kept!.projectTag).toBe("Warpcore");
    expect((await db.select().from(sessions)).length).toBe(0);
    expect((await db.select().from(tasks)).length).toBe(1);
  });
});
