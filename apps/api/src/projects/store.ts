import { type AnyColumn, and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Project } from "@warpcore/contracts";
import type { Db } from "../db/client";
import { accountChoices, automations, docs, downloadSources, projects, sessions, tasks } from "../db/schema";

export type ProjectRow = typeof projects.$inferSelect;

/** The folder a project gets in the person's Projects folder (D17; T1.1, A1): lower case, dashes, never empty. */
export function folderFor(name: string): string {
  const slug = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return slug || "project";
}

export const UNSORTED = { name: "Unsorted", folder: "unsorted" } as const;

export function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    folder: row.folder,
    unsorted: row.unsorted,
    partition: row.partition,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    archived: row.archivedAt !== null,
    status: row.status ?? "active",
    icon: row.icon,
    swatch: row.swatch,
    pinned: row.pinnedAt !== null,
    unread: row.unreadAt !== null,
    instructions: row.instructions,
    repos: row.repos,
    defaultRepo: row.defaultRepo,
    linear: row.linear,
    notify: row.notify,
    skills: row.skills,
    context: { kind: row.contextKind, path: row.contextKind === "default" ? null : row.contextPath, confirmed: row.contextConfirmedAt !== null },
  };
}

/** A change that only pins or marks unread: it says nothing new about the project. */
const onlyMarks = (change: object) => Object.keys(change).every((k) => k === "pinned" || k === "unread");

/** Projects, always through their owner: someone else's project looks exactly like one that doesn't exist. */
export function createProjectStore(db: Db) {
  type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
  const q = (tx?: Tx) => tx ?? db;

  return {
    /** The repo new tasks in this project start in, or null. */
    async defaultRepo(ownerSub: string, id: string): Promise<{ remote: string; baseRef: string } | null> {
      const [row] = await db.select({ repos: projects.repos, defaultRepo: projects.defaultRepo }).from(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.id, id)));
      return row?.repos.find((r) => r.remote === row.defaultRepo) ?? null;
    },

    async list(ownerSub: string, opts: { archived?: boolean } = {}): Promise<ProjectRow[]> {
      return db
        .select()
        .from(projects)
        .where(and(eq(projects.ownerSub, ownerSub), opts.archived ? undefined : isNull(projects.archivedAt)))
        .orderBy(asc(projects.name));
    },

    async get(ownerSub: string, id: string): Promise<ProjectRow | null> {
      const [row] = await db.select().from(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.id, id)));
      return row ?? null;
    },

    /**
     * The person's project with this name, made if it isn't there yet. Its folder is the name slugged; a folder
     * already taken gets "-2", "-3" and so on. Safe when two requests race: the unique keys decide.
     */
    /**
     * New project (audit G7): makes one, or says the name is taken and whether that project is inactive, so
     * New project never quietly opens an old one. `ensure` stays the find-or-make that chat moves use.
     */
    async create(ownerSub: string, name: string, partition: "personal" | "work" = "personal"): Promise<ProjectRow | { taken: ProjectRow }> {
      const clean = name.trim().slice(0, 120);
      const [found] = await db.select().from(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.name, clean)));
      if (found) return { taken: found };
      return this.ensure(ownerSub, clean, undefined, partition);
    },

    async ensure(ownerSub: string, name: string, tx?: Tx, partition: "personal" | "work" = "personal"): Promise<ProjectRow> {
      const clean = name.trim().slice(0, 120);
      const base = folderFor(clean);
      for (let n = 1; n <= 50; n++) {
        const [found] = await q(tx).select().from(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.name, clean)));
        if (found) return found;
        const folder = n === 1 ? base : `${base}-${n}`;
        const [made] = await q(tx).insert(projects).values({ ownerSub, name: clean, folder, partition }).onConflictDoNothing().returning();
        if (made) return made;
      }
      throw new Error("couldn't find a free folder name for the project");
    },

    /**
     * Renames or archives one. Its folder keeps its first name, so files on each computer don't move. Unsorted
     * keeps its name and stays open, since tasks with nowhere else to go land there.
     */
    async update(ownerSub: string, id: string, change: {
        name?: string;
        archived?: boolean;
        status?: "active" | "planning" | "paused";
        icon?: string | null;
        swatch?: number | null;
        pinned?: boolean;
        unread?: boolean;
        instructions?: string;
        repos?: { remote: string; baseRef: string }[];
        defaultRepo?: string | null;
        linear?: boolean;
        skills?: string[];
        notify?: "needs_you" | "needs_you_and_done" | "nothing";
        context?: { kind: "default" } | { kind: "workspace" | "folder"; path: string };
        contextConfirmed?: true;
      },
    ): Promise<ProjectRow | "taken" | "unsorted" | "no_repo" | null> {
      const [row] = await db.select().from(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.id, id)));
      if (!row) return null;
      if (row.unsorted && (change.name !== undefined || change.archived)) return "unsorted";
      // One entry per address; the default is one of them. When its repo goes, the first one left takes over.
      const repos = change.repos ? [...new Map(change.repos.map((r) => [r.remote, r])).values()] : row.repos;
      let defaultRepo = change.defaultRepo !== undefined ? change.defaultRepo : row.defaultRepo;
      if (defaultRepo && !repos.some((r) => r.remote === defaultRepo)) {
        if (change.defaultRepo) return "no_repo";
        defaultRepo = repos[0]?.remote ?? null;
      }
      const name = change.name?.trim();
      if (name && name !== row.name) {
        const [clash] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.name, name)));
        if (clash) return "taken";
      }
      // One time for the project and the chats it archives, so making it active again brings back just those.
      const now = new Date();
      const [updated] = await db
        .update(projects)
        .set({
          ...(name ? { name } : {}),
          ...(change.archived !== undefined ? { archivedAt: change.archived ? (row.archivedAt ?? now) : null } : {}),
          ...(change.status !== undefined ? { status: change.status } : {}),
          ...(change.icon !== undefined ? { icon: change.icon } : {}),
          ...(change.swatch !== undefined ? { swatch: change.swatch } : {}),
          ...(change.instructions !== undefined ? { instructions: change.instructions.trim() } : {}),
          ...(change.repos !== undefined || change.defaultRepo !== undefined ? { repos, defaultRepo } : {}),
          ...(change.linear !== undefined ? { linear: change.linear } : {}),
          ...(change.skills !== undefined ? { skills: [...new Set(change.skills)] } : {}),
          ...(change.notify !== undefined ? { notify: change.notify } : {}),
          // Picking a folder is an answer too, so a found folder isn't offered after the person chose one.
          ...(change.context ? { contextKind: change.context.kind, contextPath: "path" in change.context ? change.context.path : null } : {}),
          ...(change.context || change.contextConfirmed ? { contextConfirmedAt: row.contextConfirmedAt ?? now } : {}),
          ...(change.pinned !== undefined ? { pinnedAt: change.pinned ? (row.pinnedAt ?? sql`now()`) : null } : {}),
          ...(change.unread !== undefined ? { unreadAt: change.unread ? (row.unreadAt ?? sql`now()`) : null } : {}),
          // Pinning and marking unread leave it alone, so they don't reorder the list.
          ...(onlyMarks(change) ? {} : { updatedAt: sql`now()` }),
        })
        .where(and(eq(projects.ownerSub, ownerSub), eq(projects.id, id)))
        .returning();
      if (updated && change.archived === true && !row.archivedAt) {
        // Inactive (TH.3): its chats are archived too, still tagged to it, so they stay findable by project.
        await db.update(sessions).set({ archivedAt: now }).where(and(eq(sessions.ownerSub, ownerSub), eq(sessions.projectId, id), isNull(sessions.archivedAt)));
      }
      if (updated && change.archived === false && row.archivedAt) {
        await db.update(sessions).set({ archivedAt: null }).where(and(eq(sessions.ownerSub, ownerSub), eq(sessions.projectId, id), eq(sessions.archivedAt, row.archivedAt)));
      }
      if (name && updated) {
        // A chat's tag is its project's name until the web app reads projects (T1.1, A4).
        await db.update(sessions).set({ projectTag: name }).where(and(eq(sessions.ownerSub, ownerSub), eq(sessions.projectId, id)));
        // Download sources name the projects they're for, so a renamed project stays on the ones it was on.
        await db
          .update(downloadSources)
          .set({
            projects: sql`(select coalesce(jsonb_agg(case when v = ${row.name} then ${name} else v end), '[]'::jsonb) from jsonb_array_elements_text(${downloadSources.projects}) as v)`,
          })
          .where(and(eq(downloadSources.ownerSub, ownerSub), sql`${downloadSources.projects} ? ${row.name}`));
      }
      return updated ?? null;
    },

    /**
     * Deletes one and everything specific to it, for good (TH.3, Sean 2026-11-26): its chats and their
     * messages, its tasks, its docs and artifacts, and its automations. Making it inactive is the safe
     * choice; this one asks for its name first. Unsorted can't be deleted, since chats with no project
     * send their tasks there.
     */
    async remove(ownerSub: string, id: string): Promise<{ deletedDocs: string[] } | "unsorted" | "working" | null> {
      return db.transaction(async (tx) => {
        const [row] = await tx.select().from(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.id, id)));
        if (!row) return null;
        if (row.unsorted) return "unsorted";
        const mine = <T extends { ownerSub: AnyColumn; projectId: AnyColumn }>(t: T) => and(eq(t.ownerSub, ownerSub), eq(t.projectId, id));
        // A task still running holds a sandbox: it stops first, so nothing is left running for a project that's gone.
        const [busy] = await tx.select({ id: tasks.id }).from(tasks).where(and(mine(tasks), inArray(tasks.state, ["queued", "running"]))).limit(1);
        if (busy) return "working";
        await tx.delete(tasks).where(mine(tasks));
        const gone = await tx.delete(docs).where(mine(docs)).returning({ id: docs.id });
        await tx.delete(automations).where(mine(automations));
        await tx.delete(sessions).where(mine(sessions));
        await tx.delete(accountChoices).where(and(eq(accountChoices.ownerSub, ownerSub), eq(accountChoices.place, `project:${id}`)));
        await tx.delete(projects).where(and(eq(projects.ownerSub, ownerSub), eq(projects.id, id)));
        return { deletedDocs: gone.map((d) => d.id) };
      });
    },

    /** The person's Unsorted project, for tasks from chats in no project (T1.1, A3). */
    async unsorted(ownerSub: string, tx?: Tx): Promise<ProjectRow> {
      const pick = async () => {
        const [row] = await q(tx)
          .select()
          .from(projects)
          .where(and(eq(projects.ownerSub, ownerSub), or(eq(projects.unsorted, true), eq(projects.name, UNSORTED.name), eq(projects.folder, UNSORTED.folder))))
          .orderBy(sql`${projects.unsorted} desc`)
          .limit(1);
        return row ?? null;
      };
      const found = await pick();
      if (found) return found;
      await q(tx).insert(projects).values({ ownerSub, name: UNSORTED.name, folder: UNSORTED.folder, unsorted: true }).onConflictDoNothing();
      const made = await pick();
      if (!made) throw new Error("couldn't make the Unsorted project");
      return made;
    },
  };
}

export type ProjectStore = ReturnType<typeof createProjectStore>;
