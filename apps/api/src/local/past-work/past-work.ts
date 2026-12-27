import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { AgentApp, ImportPreview, ImportSource, ImportView, PastWork } from "@warpcore/contracts";
import type { ImportBundle, ImportProject } from "../../imports/bundle";
import { readClaudeExport } from "../../imports/claude-export";
import { chatHash, type Imports } from "../../imports/service";
import { openZip } from "../../imports/zip";
import type { SeenRepo } from "../tools/tools";
import { type Chat, codexNames, findLogs, type LogFile, readLog } from "./logs";
import { createPlaces, type Place } from "./place";

const APPS = ["claude-code", "codex"] as const satisfies readonly AgentApp[];
/** Logs read at once: enough to be quick, few enough to leave the disk alone. */
const AT_ONCE = 6;
/** A bigger export isn't opened just to be offered; the person can still choose it themselves. */
const MAX_EXPORT = 512 * 1024 * 1024;
/** Zips looked into, newest first. */
const MAX_ZIPS = 12;
/** After the start, so opening Warpcore isn't slowed. Then now and then, for one that stays open for weeks. */
const FIRST_MS = 20_000;
const AGAIN_MS = 6 * 60 * 60_000;

/** What a look keeps of a chat: enough to tell whether it's in Warpcore, without holding its words. */
type Seen = { id: string; hash: string; updatedAt: string; place: Place | null };
type Read = { seen: Seen } | { broken: { sourceId: string; title: string; error: string } } | null;
type Export = { path: string; at: number; bundle: { projects: number; chats: { id: string; hash: string }[] } };

export type PastWorkParts = {
  imports: Imports;
  /** The one person here: chats that come in on their own are theirs. */
  sub: string;
  file: string;
  repos: () => Promise<SeenRepo[]>;
  logins: () => Promise<readonly { login: string; kind: "personal" | "work" | null }[]>;
  home?: string;
  env?: NodeJS.ProcessEnv;
};

const why = (err: unknown) => {
  const code = (err as NodeJS.ErrnoException).code;
  return code === "EACCES" || code === "EPERM" ? "this computer didn't allow it" : code === "ENOENT" ? "the file is gone" : err instanceof Error && !code ? err.message : "the file couldn't be read";
};

/** Past work (Settings canvas, 2026-12-22): what Claude Code, Codex, and Claude left on this computer, found without being asked. */
export function createPastWork({ imports, sub, file, repos, logins, home = homedir(), env = process.env }: PastWorkParts) {
  /** What each log said the last time it changed, so looking again reads only what's new. */
  const cache = new Map<string, { key: string; read: Read }>();
  let zip: { key: string; found: Export | null } | null = null;
  let timer: NodeJS.Timeout | null = null;
  let bringing: Promise<void> | null = null;

  const auto = async () =>
    readFile(file, "utf8").then(
      (text) => (JSON.parse(text) as { auto?: unknown }).auto !== false,
      () => true,
    ).catch(() => true);

  /** Goes through an app's logs a few at a time. `keep` is handed each chat with its words, which aren't held after. */
  const look = async (app: AgentApp, { fresh = false, keep }: { fresh?: boolean; keep?: (chat: Chat, seen: Seen) => void } = {}) => {
    const [logs, seenRepos, people, names] = await Promise.all([findLogs(app, { home, env }), repos().catch(() => []), logins().catch(() => []), app === "codex" ? codexNames({ home, env }) : null]);
    const placeOf = createPlaces({ home, repos: seenRepos, logins: people });
    const reads: Exclude<Read, null>[] = [];
    const one = async (log: LogFile) => {
      const key = `${log.size}:${log.at}`;
      const had = cache.get(log.path);
      if (had?.key === key && !keep && !(fresh && had.read && "broken" in had.read)) return had.read;
      let read: Read;
      try {
        const chat = await readLog(app, log);
        if (chat) {
          const title = names?.get(chat.id);
          const seen: Seen = { id: `${app}:${chat.id}`, hash: chatHash(chat.messages.length, chat.updatedAt), updatedAt: chat.updatedAt, place: await placeOf(chat.cwd) };
          keep?.(title ? { ...chat, title } : chat, seen);
          read = { seen };
        } else read = null;
      } catch (err) {
        const name = log.path.split(/[/\\]/).pop()!.replace(/\.jsonl$/, "");
        const id = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.exec(name)?.[0] ?? name;
        read = { broken: { sourceId: `${app}:${id}`, title: names?.get(id) ?? `A chat from ${new Date(log.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, error: why(err) } };
      }
      cache.set(log.path, { key, read });
      return read;
    };
    for (let at = 0; at < logs.length; at += AT_ONCE) for (const read of await Promise.all(logs.slice(at, at + AT_ONCE).map(one))) if (read) reads.push(read);
    return { seen: reads.flatMap((it) => ("seen" in it ? it.seen : [])), broken: reads.flatMap((it) => ("broken" in it ? it.broken : [])) };
  };

  /** An app's chats as an import, the ones `want` asks for. */
  const bundleOf = async (app: AgentApp, want: (seen: Seen) => boolean = () => true): Promise<ImportBundle> => {
    const projects = new Map<string, ImportProject>();
    const chats: ImportBundle["chats"] = [];
    const { broken } = await look(app, {
      fresh: true,
      keep: (chat, seen) => {
        if (!want(seen)) return;
        const { place } = seen;
        const createdAt = chat.messages[0]!.at;
        if (place) {
          const had = projects.get(place.sourceId);
          if (!had) projects.set(place.sourceId, { ...place, instructions: "", files: [], createdAt, updatedAt: chat.updatedAt });
          else if (chat.updatedAt > (had.updatedAt ?? "")) had.updatedAt = chat.updatedAt;
        }
        chats.push({ sourceId: seen.id, title: chat.title, createdAt, updatedAt: chat.updatedAt, projectSourceId: place?.sourceId ?? null, messages: chat.messages, url: null });
      },
    });
    const newest = (a: { updatedAt: string | null }, b: { updatedAt: string | null }) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
    return { source: app, projects: [...projects.values()].sort(newest), chats: chats.sort(newest), artifacts: [], skipped: [], broken };
  };

  /** The newest Claude export in Downloads. The file is the person's: it's read where it is, and left there. */
  const findExport = async (): Promise<Export | null> => {
    const dir = join(home, "Downloads");
    const names = (await readdir(dir).catch(() => [])).filter((it) => /\.zip$/i.test(it));
    const zips = (await Promise.all(names.map((it) => stat(join(dir, it)).then((s) => ({ path: join(dir, it), at: s.mtimeMs, size: s.size, file: s.isFile() }), () => null)))).filter((it) => it?.file && it.size <= MAX_EXPORT) as { path: string; at: number; size: number }[];
    zips.sort((a, b) => b.at - a.at);
    const key = zips.map((it) => `${it.path}:${it.size}:${it.at}`).join("\n");
    if (zip?.key === key) return zip.found;
    let found: Export | null = null;
    for (const it of zips.slice(0, MAX_ZIPS)) {
      const bundle = await readExport(it.path);
      if (!bundle) continue;
      found = { path: it.path, at: it.at, bundle: { projects: bundle.projects.length, chats: bundle.chats.map((c) => ({ id: c.sourceId, hash: chatHash(c.messages.length, c.updatedAt) })) } };
      break;
    }
    zip = { key, found };
    return found;
  };
  const readExport = async (path: string): Promise<ImportBundle | null> => {
    const opened = await openZip(path).catch(() => null);
    if (!opened) return null;
    try {
      // The names first: most zips in Downloads are something else.
      if (!opened.entries.some((it) => /(^|\/)conversations\.json$/.test(it.name))) return null;
      const bundle = await readClaudeExport(opened);
      // Other apps' exports have a conversations.json too; theirs has none of Claude's chats in it.
      return bundle.chats.length ? bundle : null;
    } catch {
      return null;
    } finally {
      await opened.close();
    }
  };

  const status = async (owner: string): Promise<PastWork> => {
    const [apps, found, on] = await Promise.all([
      Promise.all(
        APPS.map(async (app) => {
          const [{ seen }, known] = await Promise.all([look(app), imports.known(owner, app)]);
          const fresh = seen.filter((it) => {
            const had = known.chats.get(it.id);
            return had ? !had.error && had.hash !== it.hash : !(it.place && known.projects.get(it.place.sourceId)?.skipped);
          });
          return { app, chats: seen.length, projects: new Set(seen.map((it) => it.place?.sourceId)).size, fresh: fresh.length };
        }),
      ),
      findExport(),
      auto(),
    ]);
    const claude = found ? await imports.known(owner, "claude") : null;
    return {
      apps: apps.filter((it) => it.chats > 0),
      export: found && {
        savedAt: new Date(found.at).toISOString(),
        chats: found.bundle.chats.length,
        projects: found.bundle.projects,
        fresh: found.bundle.chats.filter((it) => claude!.chats.get(it.id)?.hash !== it.hash).length,
      },
      auto: on,
    };
  };

  /**
   * New chats, on their own, once the person has imported an app: only into projects they picked, and only what was
   * said since. So nothing they left out or removed comes back by itself.
   */
  const bringNew = async () => {
    if (!(await auto())) return;
    for (const app of APPS) {
      const known = await imports.known(sub, app);
      if (!known.lastAt || known.running) continue;
      const since = known.lastAt.toISOString();
      const wanted = (it: Seen) => {
        const into = it.place && known.projects.get(it.place.sourceId);
        if (!into?.projectId || into.skipped || known.removed.has(it.id)) return false;
        const had = known.chats.get(it.id);
        return had ? had.sessionId !== null && had.hash !== it.hash : it.updatedAt > since;
      };
      if (!(await look(app)).seen.some(wanted)) continue;
      const started = await imports.bring(sub, { ...(await bundleOf(app, wanted)), broken: [] });
      if (started) await imports.settle(started.id);
    }
  };

  return {
    status,

    preview: async (owner: string, source: ImportSource): Promise<ImportPreview | null> => {
      if (source !== "claude") return imports.previewBundle(owner, await bundleOf(source));
      const found = await findExport();
      const bundle = found && (await readExport(found.path));
      return bundle ? imports.previewBundle(owner, bundle) : null;
    },

    /** What didn't come in, read again. Null when none of it is there anymore. */
    retry: async (owner: string, app: AgentApp): Promise<ImportView | null> => {
      const { chats, projects } = await imports.known(owner, app);
      const failed = new Set([...chats].filter(([id, it]) => it.error && id.startsWith(`${app}:`)).map(([id]) => id));
      const bundle = await bundleOf(app, (it) => failed.has(it.id));
      const broken = bundle.broken!.filter((it) => failed.has(it.sourceId));
      const placed = new Set(bundle.projects.filter((it) => projects.get(it.sourceId)?.projectId).map((it) => it.sourceId));
      bundle.chats = bundle.chats.filter((it) => it.projectSourceId !== null && placed.has(it.projectSourceId));
      const left = new Set([...bundle.chats, ...broken].map((it) => it.sourceId));
      await imports.forget(owner, app, [...failed].filter((it) => !left.has(it)));
      return left.size ? imports.bring(owner, { ...bundle, broken }) : null;
    },

    set: async (on: boolean) => {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.new`, JSON.stringify({ auto: on }), { mode: 0o600 });
      await rename(`${file}.new`, file);
    },

    /** One at a time: a slow one isn't joined by the next. */
    bringNew: () => (bringing ??= bringNew().finally(() => (bringing = null))),

    start() {
      const next = (ms: number) => {
        timer = setTimeout(() => {
          void this.bringNew()
            .catch((err: unknown) => console.error("bringing in new chats failed:", err instanceof Error ? err.name : "unknown"))
            .finally(() => timer && next(AGAIN_MS));
        }, ms);
        timer.unref();
      };
      next(FIRST_MS);
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
export type PastWorkHere = ReturnType<typeof createPastWork>;
