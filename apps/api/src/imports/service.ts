import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { ImportPlan, ImportPreview, ImportView } from "@warpcore/contracts";
import { personFolder } from "../brain/service";
import type { Db } from "../db/client";
import { importItems, imports, messages, sessions } from "../db/schema";
import type { ContextFolders } from "../projects/context-folder";
import { type ProjectRow, type ProjectStore } from "../projects/store";
import { type ChatSource, type ImportArtifact, type ImportBundle, type ImportChat, type ImportProject, type ImportSourceKind, SOURCE_NAME } from "./bundle";
import { readClaudeExport, slug } from "./claude-export";
import { workCheck } from "./work-check";
import { writeBrief } from "./briefs";
import { type Suggestion, suggestProjects } from "./suggest";
import type { Gateway } from "../gateway";
import { openZip } from "./zip";
import { readAgentApps, type TranscriptsPort } from "./agent-apps";

/**
 * The importer (import canvas, decisions 1-14, 21): a one-way, re-runnable snapshot of a source into Warpcore.
 * Preview reads the source and says what would come in, with the work check done; Run brings in what the person
 * picked, item by item, so one bad item never stops the rest; importing again brings only what changed.
 *
 * Projects become Warpcore projects (a work one into the Work space, never beside personal ones), their instructions
 * the project's and their knowledge files `files/` in its context folder; chats become chats, resumable here, with
 * the source's copy never touched; each artifact a folder in the context folder, `artifact.md` and its latest file.
 * Loose chats land in the regular Chats list (decision 21).
 */
export type ImportOptions = {
  db: Db;
  projects: ProjectStore;
  contexts: ContextFolders;
  /** The server's notes folder: uploads and previews wait in `<person>/.imports/`. */
  root: string;
  /** WARPCORE_WORK_MARKERS. */
  workMarkers: readonly string[];
  clock?: () => Date;
  /** The model gateway, for resume briefs and Suggest projects on the local model. Null: briefs are plain, no suggestions. */
  gateway?: Gateway | null;
  /** Agent apps on the Mac, through Synapse (SY_REMOTE_URL). Null: that source isn't offered. */
  agents?: TranscriptsPort | null;
};

const hashOf = (value: unknown) => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex").slice(0, 32);
const repoName = (remote: string) => remote.replace(/^https?:\/\/[^/]+\//, "").replace(/\.git$/, "").toLowerCase();

/** `artifact.md`: the artifact's header, so the folder says what it is without Warpcore. */
function artifactHeader(a: ImportArtifact, chat: ImportChat | undefined, at: Date): string {
  const q = (s: string) => JSON.stringify(s);
  return [
    "---",
    `title: ${q(a.title)}`,
    `type: ${q(a.type)}`,
    "source: claude",
    `source_id: ${q(a.sourceId)}`,
    ...(chat ? [`chat: ${q(chat.title)}`, ...(chat.url ? [`chat_url: ${q(chat.url)}`] : [])] : []),
    ...(a.updatedAt ? [`updated: ${q(a.updatedAt)}`] : []),
    `imported: ${q(at.toISOString())}`,
    "versions: latest only, older versions stay in Claude",
    "---",
    "",
    `# ${a.title}`,
    "",
    `The file is [${a.file.name}](${a.file.name}).`,
    "",
  ].join("\n");
}

export function createImports(opts: ImportOptions) {
  const { db } = opts;
  const now = opts.clock ?? (() => new Date());
  const dirFor = (ownerSub: string) => join(opts.root, personFolder(ownerSub), ".imports");
  const running = new Map<string, Promise<void>>();

  async function bundleOf(ownerSub: string, id: string): Promise<ImportBundle | null> {
    return readFile(join(dirFor(ownerSub), `${id}.json`), "utf8").then((t) => JSON.parse(t) as ImportBundle, () => null);
  }

  async function view(ownerSub: string, id: string): Promise<ImportView | null> {
    const [row] = await db.select().from(imports).where(and(eq(imports.ownerSub, ownerSub), eq(imports.id, id)));
    if (!row) return null;
    const failed = await db.select({ sourceId: importItems.sourceId, kind: importItems.kind, error: importItems.error }).from(importItems).where(and(eq(importItems.importId, id), eq(importItems.ownerSub, ownerSub)));
    return {
      id: row.id,
      source: row.source,
      state: row.state,
      counts: row.counts,
      error: row.error,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
      failures: failed.filter((f) => f.error).map((f) => ({ kind: f.kind, sourceId: f.sourceId, error: f.error! })),
    };
  }

  /** Where a project's files go: its context folder when the server can write it, else the default one, where they wait (decision 5). */
  async function folderFor(row: ProjectRow): Promise<string | null> {
    const dir = opts.contexts.serverDir(row) ?? opts.contexts.defaultDir(row);
    if (!dir) return null;
    if (row.contextKind === "default") await opts.contexts.ensureDefault(row);
    return dir;
  }

  /** One item, recorded; a failure is kept with its words and the run goes on (decision 12). */
  async function item(
    ownerSub: string,
    importId: string,
    source: ImportSourceKind,
    kind: "project" | "chat" | "artifact" | "file",
    sourceId: string,
    hash: string,
    work: (before: { hash: string; sessionId: string | null; path: string | null } | null) => Promise<{ projectId?: string | null; sessionId?: string | null; path?: string | null; madeProject?: boolean } | "same">,
  ): Promise<"made" | "changed" | "same" | "failed"> {
    const [before] = await db.select().from(importItems).where(and(eq(importItems.ownerSub, ownerSub), eq(importItems.source, source), eq(importItems.kind, kind), eq(importItems.sourceId, sourceId)));
    if (before && before.hash === hash && !before.error) return "same";
    try {
      const done = await work(before ? { hash: before.hash, sessionId: before.sessionId, path: before.path } : null);
      if (done === "same") return "same";
      const values = { ownerSub, importId, source, kind, sourceId, hash, error: null, updatedAt: now(), ...done };
      await db.insert(importItems).values(values).onConflictDoUpdate({ target: [importItems.ownerSub, importItems.source, importItems.kind, importItems.sourceId], set: values });
      return before ? "changed" : "made";
    } catch (err) {
      const error = err instanceof Error ? err.message.slice(0, 300) : "couldn't be imported";
      const values = { ownerSub, importId, source, kind, sourceId, hash: before?.hash ?? "", error, updatedAt: now() };
      await db.insert(importItems).values(values).onConflictDoUpdate({ target: [importItems.ownerSub, importItems.source, importItems.kind, importItems.sourceId], set: { importId, error, updatedAt: now() } });
      return "failed";
    }
  }

  /** A chat: new, or the messages it gained since it was last imported. Its copy in the source is never changed. */
  async function bringChat(ownerSub: string, source: ImportSourceKind, chat: ImportChat, project: ProjectRow | null, before: { sessionId: string | null } | null): Promise<{ sessionId: string; projectId: string | null }> {
    // The app the chat was in: an agent-apps import holds more than one.
    const from = chat.app ?? (source as ChatSource);
    return db.transaction(async (tx) => {
      let sessionId = before?.sessionId ?? null;
      let have = 0;
      if (sessionId) {
        const [s] = await tx.select({ lastSeq: sessions.lastSeq }).from(sessions).where(and(eq(sessions.ownerSub, ownerSub), eq(sessions.id, sessionId)));
        if (!s) sessionId = null;
        else have = (await tx.select({ id: messages.id }).from(messages).where(and(eq(messages.sessionId, sessionId), eq(messages.importedFrom, from)))).length;
      }
      if (!sessionId) {
        const [made] = await tx
          .insert(sessions)
          .values({
            ownerSub,
            title: chat.title,
            namedBy: "person",
            projectId: project?.id ?? null,
            projectTag: project?.name ?? null,
            partition: project?.partition ?? "personal",
            importSource: from,
            importSourceId: chat.sourceId,
            importUrl: chat.url,
            createdAt: chat.createdAt ? new Date(chat.createdAt) : now(),
            updatedAt: chat.updatedAt ? new Date(chat.updatedAt) : now(),
          })
          .returning({ id: sessions.id });
        sessionId = made!.id;
      }
      const fresh = chat.messages.slice(have);
      if (fresh.length) {
        const [s] = await tx.select({ lastSeq: sessions.lastSeq }).from(sessions).where(eq(sessions.id, sessionId));
        const start = s!.lastSeq;
        await tx.insert(messages).values(
          fresh.map((m, i) => ({ sessionId: sessionId!, seq: start + i + 1, role: m.role, content: m.text, importedFrom: from, ...(m.at ? { createdAt: new Date(m.at) } : {}) })),
        );
        await tx.update(sessions).set({ lastSeq: start + fresh.length, ...(chat.updatedAt ? { updatedAt: new Date(chat.updatedAt) } : {}) }).where(eq(sessions.id, sessionId));
      }
      return { sessionId, projectId: project?.id ?? null };
    });
  }

  /**
   * An artifact's folder. Importing again overwrites the file only when nobody changed it since; changed in both
   * keeps both, the source's beside it as `<name>.from-claude.<ext>` (decision 10).
   */
  async function bringArtifact(dir: string, a: ImportArtifact, chat: ImportChat | undefined, before: { hash: string; path: string | null } | null): Promise<{ path: string }> {
    const rel = before?.path ?? `artifacts/${slug(a.title)}-${hashOf(a.sourceId).slice(0, 6)}`;
    const folder = join(dir, rel);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "artifact.md"), artifactHeader(a, chat, now()));
    const file = join(folder, a.file.name);
    if (before) {
      const onDisk = await readFile(file, "utf8").catch(() => null);
      const untouched = onDisk === null || hashOf(onDisk) === before.hash.split(":")[1];
      if (!untouched) {
        const dot = a.file.name.lastIndexOf(".");
        const beside = dot > 0 ? `${a.file.name.slice(0, dot)}.from-claude${a.file.name.slice(dot)}` : `${a.file.name}.from-claude`;
        await writeFile(join(folder, beside), a.file.text);
        return { path: rel };
      }
    }
    await writeFile(file, a.file.text);
    return { path: rel };
  }

  async function run(ownerSub: string, id: string, plan: ImportPlan): Promise<void> {
    const bundle = await bundleOf(ownerSub, id);
    if (!bundle) {
      await db.update(imports).set({ state: "failed", error: "The upload is gone. Add the export again.", finishedAt: now() }).where(eq(imports.id, id));
      return;
    }
    const counts = { projects: 0, chats: 0, artifacts: 0, files: 0, failed: 0 };
    const tally = (kind: keyof Omit<typeof counts, "failed">, r: "made" | "changed" | "same" | "failed") => {
      if (r === "failed") counts.failed++;
      else if (r !== "same") counts[kind]++;
    };
    const chatsOf = new Map<string | null, ImportChat[]>();
    for (const c of bundle.chats) chatsOf.set(c.projectSourceId, [...(chatsOf.get(c.projectSourceId) ?? []), c]);
    const chatById = new Map(bundle.chats.map((c) => [c.sourceId, c]));
    const artifactsOf = (chats: ImportChat[]) => {
      const ids = new Set(chats.map((c) => c.sourceId));
      return bundle.artifacts.filter((a) => ids.has(a.chatSourceId));
    };

    // Suggested projects the person approved (decision 9) come in as projects of their own, made of loose chats.
    const grouped = new Set<string>();
    const targets: { pick: { sourceId: string; to: "new" | "skip" | { projectId: string }; partition: "personal" | "work" }; source: ImportProject; chats: ImportChat[] }[] = [];
    for (const pick of plan.projects) {
      const source = bundle.projects.find((p) => p.sourceId === pick.sourceId);
      if (source) targets.push({ pick: { partition: "personal", ...pick }, source, chats: chatsOf.get(source.sourceId) ?? [] });
    }
    for (const g of plan.groups ?? []) {
      const chats = g.chats.map((c) => chatById.get(c)).filter((c): c is ImportChat => !!c && !grouped.has(c.sourceId));
      if (!chats.length || g.to === "skip") continue;
      chats.forEach((c) => grouped.add(c.sourceId));
      const source: ImportProject = { sourceId: `group:${hashOf(g.name.toLowerCase())}`, name: g.name, description: "", instructions: "", files: [], createdAt: null, updatedAt: null };
      targets.push({ pick: { sourceId: source.sourceId, to: g.to, partition: g.partition ?? "personal" }, source, chats });
    }
    /** Chats that came in or changed, for their briefs once everything else is in. */
    const toBrief: { chat: ImportChat; dir: string; sessionId: string }[] = [];
    const bring = async (chat: ImportChat, project: ProjectRow | null, dir: string | null) => {
      let sessionId: string | null = null;
      const r = await item(ownerSub, id, bundle.source, "chat", chat.sourceId, hashOf(chat.messages.length + ":" + chat.updatedAt), async (before) => {
        const done = await bringChat(ownerSub, bundle.source, chat, project, before);
        sessionId = done.sessionId;
        return done;
      });
      tally("chats", r);
      if (sessionId && dir && (r === "made" || r === "changed")) toBrief.push({ chat, dir, sessionId });
    };

    for (const { pick, source, chats } of targets) {
      if (pick.to === "skip") continue;
      // The project it went into last time, so importing again lands in the same place.
      const [prior] = await db.select({ projectId: importItems.projectId }).from(importItems).where(and(eq(importItems.ownerSub, ownerSub), eq(importItems.source, bundle.source), eq(importItems.kind, "project"), eq(importItems.sourceId, source.sourceId)));
      let target: ProjectRow | null = prior?.projectId ? await opts.projects.get(ownerSub, prior.projectId) : null;
      const r = await item(ownerSub, id, bundle.source, "project", source.sourceId, hashOf({ n: source.name, i: source.instructions }), async () => {
        let made = false;
        if (!target && typeof pick.to === "object") target = await opts.projects.get(ownerSub, pick.to.projectId);
        if (!target) {
          const taken = (await opts.projects.list(ownerSub, { archived: true })).some((p) => p.name === source.name);
          target = await opts.projects.ensure(ownerSub, taken ? `${source.name} (from ${SOURCE_NAME[bundle.source]})` : source.name, undefined, pick.partition);
          made = true;
        }
        // Its instructions become the project's (decision 7), unless the project already has some of its own.
        if (source.instructions.trim() && !target.instructions.trim()) {
          const changed = await opts.projects.update(ownerSub, target.id, { instructions: source.instructions });
          if (changed && typeof changed === "object") target = changed;
        }
        return { projectId: target.id, ...(made ? { madeProject: true } : {}) };
      });
      tally("projects", r);
      if (!target) continue;
      const project: ProjectRow = target;
      const dir = await folderFor(project);
      if (dir) {
        // Claude's instructions are kept as a file too when the project had its own.
        const files = [...source.files, ...(source.instructions.trim() && project.instructions.trim() !== source.instructions.trim() ? [{ name: "claude-instructions.md", text: source.instructions }] : [])];
        for (const f of files) {
          tally("files", await item(ownerSub, id, bundle.source, "file", `${source.sourceId}/${f.name}`, hashOf(f.text), async () => {
            const rel = `files/${f.name.replace(/[\\/]/g, "-").replace(/^\.+/, "")}`;
            await mkdir(dirname(join(dir, rel)), { recursive: true });
            await writeFile(join(dir, rel), f.text);
            return { projectId: project.id, path: rel };
          }));
        }
      }
      for (const chat of chats) await bring(chat, project, dir);
      if (dir) {
        for (const a of artifactsOf(chats)) {
          tally("artifacts", await item(ownerSub, id, bundle.source, "artifact", a.sourceId, `${hashOf(a.updatedAt ?? "")}:${hashOf(a.file.text)}`, async (before) => ({ projectId: project.id, ...(await bringArtifact(dir, a, chatById.get(a.chatSourceId), before)) })));
        }
      }
    }

    // Chats in no project (and ones whose project was skipped, if asked) land in the regular Chats list (decision 21).
    if (plan.loose === "chats") {
      const kept = new Set(plan.projects.filter((p) => p.to !== "skip").map((p) => p.sourceId));
      const loose = bundle.chats.filter((c) => !grouped.has(c.sourceId) && (c.projectSourceId === null || !bundle.projects.some((p) => p.sourceId === c.projectSourceId) || (!kept.has(c.projectSourceId) && plan.skippedChats === "chats")));
      // Their artifacts and briefs wait in the person's own workspace folder, with no project to file them in (decision 5).
      const own = join(opts.root, personFolder(ownerSub), "workspace");
      for (const chat of loose) await bring(chat, null, own);
      for (const a of artifactsOf(loose)) {
        tally("artifacts", await item(ownerSub, id, bundle.source, "artifact", a.sourceId, `${hashOf(a.updatedAt ?? "")}:${hashOf(a.file.text)}`, async (before) => bringArtifact(own, a, chatById.get(a.chatSourceId), before)));
      }
    }
    await db.update(imports).set({ state: "done", counts, finishedAt: now() }).where(eq(imports.id, id));

    // Resume briefs (decision 20), after the rest is in, since a local model takes a while over each one. A brief
    // that can't be written is the chat's own last words instead; it never undoes the import.
    const model = plan.briefs ?? "local";
    for (const { chat, dir, sessionId } of toBrief) {
      const brief = await writeBrief(dir, chat, bundle.artifacts.filter((a) => a.chatSourceId === chat.sourceId), opts.gateway ?? null, model).catch(() => null);
      if (brief) await db.update(sessions).set({ importBrief: brief.text }).where(and(eq(sessions.ownerSub, ownerSub), eq(sessions.id, sessionId)));
    }
  }

  /** How long Undo works after Remove (decision 13). After it, what was removed is deleted for good. */
  const UNDO_MS = 10 * 60 * 1000;

  /** Deletes for good what imports removed longer ago than Undo allows. */
  async function purge(ownerSub: string): Promise<void> {
    const gone = await db.select().from(imports).where(and(eq(imports.ownerSub, ownerSub), eq(imports.state, "removed")));
    for (const row of gone) {
      if (!row.removedAt || now().getTime() - row.removedAt.getTime() < UNDO_MS) continue;
      const items = await db.select().from(importItems).where(and(eq(importItems.ownerSub, ownerSub), eq(importItems.importId, row.id)));
      const chatIds = items.filter((i) => i.kind === "chat" && i.sessionId).map((i) => i.sessionId!);
      if (chatIds.length) await db.delete(sessions).where(and(eq(sessions.ownerSub, ownerSub), inArray(sessions.id, chatIds)));
      // A project the import made, and nobody has used since, goes too. One with anything else in it stays.
      for (const p of items.filter((i) => i.kind === "project" && i.madeProject && i.projectId)) {
        const [other] = await db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.ownerSub, ownerSub), eq(sessions.projectId, p.projectId!))).limit(1);
        if (!other) await opts.projects.remove(ownerSub, p.projectId!).catch(() => null);
        else await opts.projects.update(ownerSub, p.projectId!, { archived: false }).catch(() => null);
      }
      if (row.removeFiles) {
        for (const a of items.filter((i) => (i.kind === "artifact" || i.kind === "file") && i.path && i.projectId)) {
          const project = await opts.projects.get(ownerSub, a.projectId!);
          const dir = project && (opts.contexts.serverDir(project) ?? opts.contexts.defaultDir(project));
          // Only inside the project's own folder: a recorded path never climbs out.
          if (dir && !a.path!.split("/").includes("..")) await rm(join(dir, a.path!), { recursive: true, force: true });
        }
      }
      await db.delete(importItems).where(and(eq(importItems.ownerSub, ownerSub), eq(importItems.importId, row.id)));
      await db.update(imports).set({ removedAt: null }).where(eq(imports.id, row.id));
    }
  }

  return {
    /**
     * Remove an import (decision 13): its chats and the projects it made, at once, with Undo for ten minutes.
     * Artifact files stay in the context folder unless `files` says to take them too.
     */
    async remove(ownerSub: string, id: string, files: boolean): Promise<{ undoUntil: string } | "not_found" | "busy"> {
      const [row] = await db.select().from(imports).where(and(eq(imports.ownerSub, ownerSub), eq(imports.id, id)));
      if (!row || row.state === "removed") return "not_found";
      if (row.state === "running" || running.has(id)) return "busy";
      const at = now();
      const items = await db.select().from(importItems).where(and(eq(importItems.ownerSub, ownerSub), eq(importItems.importId, id)));
      const chatIds = items.filter((i) => i.kind === "chat" && i.sessionId).map((i) => i.sessionId!);
      // Archived with the removal's own time, so Undo brings back just these.
      if (chatIds.length) await db.update(sessions).set({ archivedAt: at }).where(and(eq(sessions.ownerSub, ownerSub), inArray(sessions.id, chatIds)));
      for (const p of items.filter((i) => i.kind === "project" && i.madeProject && i.projectId)) await opts.projects.update(ownerSub, p.projectId!, { archived: true }).catch(() => null);
      await db.update(imports).set({ state: "removed", removedAt: at, previousState: row.state, removeFiles: files }).where(eq(imports.id, id));
      return { undoUntil: new Date(at.getTime() + UNDO_MS).toISOString() };
    },

    /** Undo a Remove, while it still can (decision 13). */
    async undoRemove(ownerSub: string, id: string): Promise<boolean> {
      const [row] = await db.select().from(imports).where(and(eq(imports.ownerSub, ownerSub), eq(imports.id, id)));
      if (!row || row.state !== "removed" || !row.removedAt || now().getTime() - row.removedAt.getTime() >= UNDO_MS) return false;
      const items = await db.select().from(importItems).where(and(eq(importItems.ownerSub, ownerSub), eq(importItems.importId, id)));
      const chatIds = items.filter((i) => i.kind === "chat" && i.sessionId).map((i) => i.sessionId!);
      if (chatIds.length) await db.update(sessions).set({ archivedAt: null }).where(and(eq(sessions.ownerSub, ownerSub), inArray(sessions.id, chatIds), eq(sessions.archivedAt, row.removedAt)));
      for (const p of items.filter((i) => i.kind === "project" && i.madeProject && i.projectId)) await opts.projects.update(ownerSub, p.projectId!, { archived: false }).catch(() => null);
      await db.update(imports).set({ state: row.previousState ?? "done", removedAt: null, removeFiles: false }).where(eq(imports.id, id));
      return true;
    },

    purge,
    dirFor,
    /** Reads an uploaded export and says what would come in. The upload is removed once it's read. */
    async preview(ownerSub: string, zipPath: string): Promise<ImportPreview | "not_export"> {
      const zip = await openZip(zipPath).catch(() => null);
      if (!zip) return "not_export";
      let bundle: ImportBundle;
      try {
        bundle = await readClaudeExport(zip);
      } catch {
        return "not_export";
      } finally {
        await zip.close();
        await rm(zipPath, { force: true });
      }
      return this.previewBundle(ownerSub, bundle);
    },

    /** Whether agent apps can be read: Synapse on the Mac is set up for this server. */
    hasAgents: () => Boolean(opts.agents),

    /** Reads the agent apps' chats through Synapse and says what would come in. Throws AgentAppsUnavailable with words for the person. */
    async previewAgents(ownerSub: string): Promise<ImportPreview | null> {
      if (!opts.agents) return null;
      return this.previewBundle(ownerSub, await readAgentApps(opts.agents));
    },

    /** Keeps a bundle any source made (decision 8) and says what would come in. */
    async previewBundle(ownerSub: string, bundle: ImportBundle): Promise<ImportPreview> {
      const [row] = await db.insert(imports).values({ ownerSub, source: bundle.source }).returning({ id: imports.id, createdAt: imports.createdAt });
      await mkdir(dirFor(ownerSub), { recursive: true });
      await writeFile(join(dirFor(ownerSub), `${row!.id}.json`), JSON.stringify(bundle));
      return this.describe(ownerSub, row!.id, bundle);
    },

    async describe(ownerSub: string, id: string, bundle: ImportBundle): Promise<ImportPreview> {
      const mine = await opts.projects.list(ownerSub, { archived: true });
      const ownRepos = [...new Set(mine.filter((p) => p.partition === "personal").flatMap((p) => p.repos.map((r) => repoName(r.remote))))];
      const seen = await db.select({ kind: importItems.kind, sourceId: importItems.sourceId, hash: importItems.hash, projectId: importItems.projectId }).from(importItems).where(and(eq(importItems.ownerSub, ownerSub), eq(importItems.source, bundle.source)));
      const imported = new Map(seen.map((s) => [`${s.kind}:${s.sourceId}`, s]));
      const chatsOf = (p: ImportProject | null) => bundle.chats.filter((c) => c.projectSourceId === (p?.sourceId ?? null));
      const loose = bundle.chats.filter((c) => c.projectSourceId === null || !bundle.projects.some((p) => p.sourceId === c.projectSourceId));
      const artifactsFor = (chats: ImportChat[]) => bundle.artifacts.filter((a) => chats.some((c) => c.sourceId === a.chatSourceId)).length;
      return {
        id,
        source: bundle.source,
        projects: bundle.projects.map((p) => {
          const chats = chatsOf(p);
          const before = imported.get(`project:${p.sourceId}`);
          const into = before?.projectId ? mine.find((m) => m.id === before.projectId) : mine.find((m) => m.name.toLowerCase() === p.name.toLowerCase());
          const fresh = chats.filter((c) => !imported.has(`chat:${c.sourceId}`)).length;
          return {
            sourceId: p.sourceId,
            name: p.name,
            description: p.description.slice(0, 300),
            chats: chats.length,
            newChats: fresh,
            artifacts: artifactsFor(chats),
            files: p.files.length,
            hasInstructions: p.instructions.trim() !== "",
            updatedAt: p.updatedAt,
            work: workCheck(p, chats, opts.workMarkers, ownRepos),
            match: into ? { projectId: into.id, name: into.name, partition: into.partition, imported: Boolean(before) } : null,
          };
        }),
        loose: { chats: loose.length, newChats: loose.filter((c) => !imported.has(`chat:${c.sourceId}`)).length, artifacts: artifactsFor(loose) },
        skipped: bundle.skipped,
      };
    },

    /** Starts a run in the background (big imports run on the server, decision 14) and answers at once. */
    async start(ownerSub: string, id: string, plan: ImportPlan): Promise<ImportView | "not_found" | "busy"> {
      const [row] = await db.select().from(imports).where(and(eq(imports.ownerSub, ownerSub), eq(imports.id, id)));
      if (!row) return "not_found";
      if (row.state === "running" || running.has(id)) return "busy";
      await db.update(imports).set({ state: "running", error: null }).where(eq(imports.id, id));
      const work = run(ownerSub, id, plan)
        .catch(async (err) => {
          await db.update(imports).set({ state: "failed", error: err instanceof Error ? err.message.slice(0, 300) : "The import stopped.", finishedAt: now() }).where(eq(imports.id, id));
        })
        .finally(() => running.delete(id));
      running.set(id, work);
      return (await view(ownerSub, id))!;
    },

    /**
     * Suggest projects (decision 9) for the loose chats in an import: groups to make, or to add to a project already
     * here or coming in the same run. Local model only; nothing is made until the person approves each.
     */
    async suggest(ownerSub: string, id: string): Promise<Suggestion[] | null> {
      const bundle = await bundleOf(ownerSub, id);
      if (!bundle) return null;
      if (!opts.gateway) return [];
      const loose = bundle.chats.filter((c) => c.projectSourceId === null || !bundle.projects.some((p) => p.sourceId === c.projectSourceId));
      const here = (await opts.projects.list(ownerSub)).filter((p) => !p.unsorted);
      const names = [...new Set([...here.map((p) => p.name), ...bundle.projects.map((p) => p.name)])];
      return suggestProjects(opts.gateway, loose, names);
    },

    /** Waits for a run, for tests. */
    settle: (id: string) => running.get(id) ?? Promise.resolve(),

    view,

    async list(ownerSub: string): Promise<ImportView[]> {
      await purge(ownerSub).catch(() => null);
      const rows = await db.select({ id: imports.id }).from(imports).where(eq(imports.ownerSub, ownerSub)).orderBy(desc(imports.createdAt)).limit(50);
      return (await Promise.all(rows.map((r) => view(ownerSub, r.id)))).filter((v): v is ImportView => v !== null);
    },

    /** What a preview said, again, from the kept upload (the dialog reopened, or Import again from the same file). */
    async previewAgain(ownerSub: string, id: string): Promise<ImportPreview | null> {
      const bundle = await bundleOf(ownerSub, id);
      return bundle ? this.describe(ownerSub, id, bundle) : null;
    },

    /** The chat ids an import made, for Remove (decision 13, next PR). */
    async sessionsOf(ownerSub: string, id: string): Promise<string[]> {
      const rows = await db.select({ s: importItems.sessionId }).from(importItems).where(and(eq(importItems.ownerSub, ownerSub), eq(importItems.importId, id), inArray(importItems.kind, ["chat"])));
      return rows.map((r) => r.s).filter((s): s is string => !!s);
    },
  };
}

export type Imports = ReturnType<typeof createImports>;
