import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { type CreateSourceRequest, type DownloadSourceView, formatSourceUrl, parseSourceUrl, type SourceKey, type UpdateSourceRequest } from "@warpcore/contracts";
import type { Db } from "../db/client";
import { downloadSources } from "../db/schema";
import type { Sealer } from "./seal";

/** What the sandbox manager is given for one task: the gate's rules, with the key opened. */
export type TaskSource = { id: string; scheme: "https" | "http"; host: string; port?: number; pathPrefix: string; credential?: SourceKey };

export class KeysNotAllowed extends Error {}

type Row = typeof downloadSources.$inferSelect;

const toView = (row: Row): DownloadSourceView => ({
  id: row.id,
  name: row.name,
  url: formatSourceUrl({ scheme: row.scheme as "https" | "http", host: row.host, port: row.port, pathPrefix: row.pathPrefix }),
  projects: row.projects,
  keyHeader: row.keySealed ? row.keyHeader : null,
  createdAt: row.createdAt.toISOString(),
});

/** Someone else's source looks exactly like one that doesn't exist. */
export function createSourceStore(db: Db, sealer: Sealer | null) {
  const binding = (ownerSub: string, id: string) => `${ownerSub}\n${id}`;
  const sealKey = (ownerSub: string, id: string, key: SourceKey) => {
    if (!sealer) throw new KeysNotAllowed("keys aren't allowed without SOURCES_KEY");
    return { keyHeader: key.header, keySealed: sealer.seal(key.value, binding(ownerSub, id)) };
  };
  const address = (url: string) => {
    const parsed = parseSourceUrl(url);
    if (!parsed) throw new Error("not a source address");
    return { scheme: parsed.scheme, host: parsed.host, port: parsed.port, pathPrefix: parsed.pathPrefix };
  };
  const owned = (ownerSub: string, id: string) => and(eq(downloadSources.id, id), eq(downloadSources.ownerSub, ownerSub));

  return {
    keysAllowed: sealer !== null,

    async list(ownerSub: string): Promise<DownloadSourceView[]> {
      const rows = await db.select().from(downloadSources).where(eq(downloadSources.ownerSub, ownerSub)).orderBy(asc(downloadSources.createdAt), asc(downloadSources.id));
      return rows.map(toView);
    },

    async create(ownerSub: string, request: CreateSourceRequest): Promise<DownloadSourceView> {
      const id = randomUUID();
      const [row] = await db
        .insert(downloadSources)
        .values({ id, ownerSub, name: request.name, projects: request.projects ?? [], ...address(request.url), ...(request.key ? sealKey(ownerSub, id, request.key) : {}) })
        .returning();
      return toView(row!);
    },

    /** `key: null` removes it. A key left out stays as it was. */
    async update(ownerSub: string, id: string, request: UpdateSourceRequest): Promise<DownloadSourceView | null> {
      const [current] = await db.select().from(downloadSources).where(owned(ownerSub, id));
      if (!current) return null;
      const next = request.url ? address(request.url) : null;
      const scheme = next?.scheme ?? current.scheme;
      const keyChange = request.key === null ? { keyHeader: null, keySealed: null } : request.key ? sealKey(ownerSub, id, request.key) : {};
      const keeps = request.key === undefined ? Boolean(current.keySealed) : request.key !== null;
      if (keeps && scheme === "http") throw new Error("a key is only sent over https");
      const [row] = await db
        .update(downloadSources)
        .set({ ...(request.name ? { name: request.name } : {}), ...(request.projects ? { projects: request.projects } : {}), ...(next ?? {}), ...keyChange, updatedAt: sql`now()` })
        .where(owned(ownerSub, id))
        .returning();
      return row ? toView(row) : null;
    },

    async remove(ownerSub: string, id: string): Promise<boolean> {
      const rows = await db.delete(downloadSources).where(owned(ownerSub, id)).returning({ id: downloadSources.id });
      return rows.length > 0;
    },

    /**
     * The sources a task in `projectTag` may use: those for every project, and those for that one. A key that
     * won't open leaves its source out rather than sending it without one.
     */
    async forTask(ownerSub: string, projectTag: string | null): Promise<TaskSource[]> {
      const rows = await db.select().from(downloadSources).where(eq(downloadSources.ownerSub, ownerSub)).orderBy(asc(downloadSources.createdAt));
      const out: TaskSource[] = [];
      for (const row of rows) {
        if (row.projects.length > 0 && !(projectTag && row.projects.includes(projectTag))) continue;
        let credential: SourceKey | undefined;
        if (row.keySealed && row.keyHeader) {
          if (!sealer) continue;
          try {
            credential = { header: row.keyHeader, value: sealer.open(row.keySealed, binding(ownerSub, row.id)) };
          } catch {
            continue;
          }
        }
        out.push({ id: row.id, scheme: row.scheme as "https" | "http", host: row.host, ...(row.port ? { port: row.port } : {}), pathPrefix: row.pathPrefix, ...(credential ? { credential } : {}) });
      }
      return out;
    },
  };
}

export type SourceStore = ReturnType<typeof createSourceStore>;
