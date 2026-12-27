import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { ProjectStatus, ContextFound, ContextItem, ContextReach, ProjectContextResponse } from "@warpcore/contracts";
import { personFolder } from "../brain/service";
import type { ProjectRow } from "./store";

/**
 * A project's context folder (import canvas, decisions 4, 17 and 19): its memory, handoff, artifacts and the resume
 * briefs of chats imported into it. Separate from its repos.
 *
 * Without Synapse it's Warpcore's default folder on the server, beside the person's notes (T2.3):
 *
 *   <root>/<person>/<project folder>/
 *     context.md     instructions and memory
 *     handoff.md     where things stand
 *     artifacts/     one folder per artifact (artifact.md and its latest files)
 *     briefs/        one per imported chat
 *
 * That's the lite brain's project folder, so its notes and these files are one place, and a later move into a
 * Synapse workspace (decision 19) carries everything at once. A workspace folder is kept relative to the workspace;
 * the server reads its own copy of the workspace when it has one (`workspaceDir`). A folder on a paired computer is
 * only that computer's to read.
 */
export type ContextFolderOptions = {
  /** The server's notes folder (WARPCORE_BRAIN_DIR), or null when it keeps none. */
  root: string | null;
  /** The server's copy of the person's Synapse workspace (WARPCORE_WORKSPACE_DIR), or null. */
  workspaceDir: string | null;
};

type Row = Pick<ProjectRow, "ownerSub" | "name" | "folder" | "repos" | "instructions" | "contextKind" | "contextPath" | "contextConfirmedAt" | "unsorted">;

/** The workspace's words for where a project stands, as its READMEs write them. Any other word says nothing. */
const STATUS_WORDS: Record<string, ProjectStatus> = { active: "active", building: "active", planning: "planning", paused: "paused", archived: "paused", done: "paused" };

const DEFAULT_ITEMS: { role: ContextItem["role"]; name: string }[] = [
  { role: "context", name: "context.md" },
  { role: "handoff", name: "handoff.md" },
  { role: "artifacts", name: "artifacts" },
  { role: "briefs", name: "briefs" },
];
/** A Synapse project folder: its baton and its agents' instructions, then what Warpcore adds. */
const WORKSPACE_ITEMS: { role: ContextItem["role"]; name: string }[] = [
  { role: "handoff", name: "SESSION-STATE.md" },
  { role: "agents", name: "AGENTS.md" },
  { role: "artifacts", name: "artifacts" },
  { role: "briefs", name: "briefs" },
];
/** Where Synapse keeps projects in a workspace. */
const PROJECTS_IN_WORKSPACE = "07-projects";
/** Files read to see whether a workspace folder names a project's repo. Small: a few KB each is plenty. */
const NAMING_FILES = ["AGENTS.md", "CLAUDE.md", "SESSION-STATE.md", "README.md"];
const MAX_READ = 64 * 1024;

const exists = (path: string) => stat(path).then(() => true, () => false);

/** `snds/warpcore` from `https://github.com/snds/warpcore.git`: how files name a repo. */
const repoName = (remote: string) => remote.replace(/^https?:\/\/[^/]+\//, "").replace(/\.git$/, "").toLowerCase();

/** A workspace folder's name as words to match: `32-warpcore` → `warpcore`, `40-snds-apps` → `snds-apps`. */
const bare = (name: string) => name.toLowerCase().replace(/^\d+-/, "");

/** The first lines of a starting `context.md`: what the folder is, and the project's instructions so far. */
function startingContext(row: Row): string {
  const words = row.instructions.trim();
  return `# ${row.name}\n\nThis project's context: its instructions and memory. Warpcore reads it before each chat here.\n${words ? `\n## Instructions\n\n${words}\n` : ""}`;
}
const STARTING_HANDOFF = "# Handoff\n\nWhere things stand. Nothing yet.\n";

export function createContextFolders(opts: ContextFolderOptions) {
  /** Warpcore's default folder for a project on the server, or null when the server keeps no notes. */
  const defaultDir = (row: Pick<Row, "ownerSub" | "folder">) => (opts.root ? join(opts.root, personFolder(row.ownerSub), row.folder) : null);

  /** The folder on the server, if it's one the server can read: the default, or a workspace folder in its copy. */
  function serverDir(row: Row): string | null {
    if (row.contextKind === "default") return defaultDir(row);
    if (row.contextKind === "workspace" && row.contextPath && opts.workspaceDir) return join(opts.workspaceDir, row.contextPath);
    return null;
  }

  async function reach(row: Row): Promise<ContextReach> {
    if (row.contextKind === "folder") return "elsewhere";
    if (row.contextKind === "workspace" && !opts.workspaceDir) return "no_workspace";
    const dir = serverDir(row);
    if (!dir) return "elsewhere";
    // The default folder is made when it's first needed, so not being there yet isn't missing.
    if (row.contextKind === "default") return "here";
    return (await exists(dir)) ? "here" : "missing";
  }

  /** Makes the default folder and its starting files, leaving anything already there alone. */
  async function ensureDefault(row: Row): Promise<string | null> {
    const dir = defaultDir(row);
    if (!dir) return null;
    await mkdir(join(dir, "artifacts"), { recursive: true });
    await mkdir(join(dir, "briefs"), { recursive: true });
    // `wx`: never over a file someone already wrote.
    await writeFile(join(dir, "context.md"), startingContext(row), { flag: "wx" }).catch(() => {});
    await writeFile(join(dir, "handoff.md"), STARTING_HANDOFF, { flag: "wx" }).catch(() => {});
    return dir;
  }

  async function inside(row: Row): Promise<ContextItem[]> {
    const items = row.contextKind === "default" ? DEFAULT_ITEMS : WORKSPACE_ITEMS;
    const dir = serverDir(row);
    return Promise.all(items.map(async (item) => ({ ...item, present: dir ? await exists(join(dir, item.name)) : false })));
  }

  /**
   * A workspace project folder that looks like this one's (decision 4, asked once): its AGENTS.md, CLAUDE.md or
   * handoff names one of the project's repos, or its name is the project's. The best match, or null.
   */
  async function find(row: Row): Promise<ContextFound | null> {
    if (!opts.workspaceDir || row.unsorted) return null;
    const base = join(opts.workspaceDir, PROJECTS_IN_WORKSPACE);
    const entries = await readdir(base, { withFileTypes: true }).catch(() => []);
    const repos = row.repos.map((r) => repoName(r.remote));
    const names = new Set([row.folder, bare(row.folder), row.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")]);
    let best: { path: string; why: string[]; score: number } | null = null;
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const dir = join(base, entry.name);
      const why: string[] = [];
      let score = 0;
      for (const file of NAMING_FILES) {
        const text = await readFile(join(dir, file), "utf8").then((t) => t.slice(0, MAX_READ).toLowerCase(), () => null);
        if (text === null) continue;
        const named = repos.find((r) => text.includes(r));
        if (named && score < 2) {
          why.push(`${file} names ${named}`);
          score = 2;
        } else if (file === "SESSION-STATE.md" && !why.includes("Has a handoff file")) {
          why.push("Has a handoff file");
        }
      }
      if (names.has(bare(entry.name)) || names.has(entry.name)) {
        why.unshift("Same name");
        score += 1;
      }
      if (score > 0 && (!best || score > best.score)) best = { path: `${PROJECTS_IN_WORKSPACE}/${entry.name}`, why, score };
    }
    return best && { path: best.path, why: best.why };
  }

  /**
   * Copies everything in the default folder into `to`, a folder in the server's copy of the workspace (decision 19).
   * Nothing there is overwritten: a file with the same name and other words is kept beside it as
   * `<name>.from-warpcore.<ext>`, the way an import keeps both (decision 10). The default folder stays as it was.
   */
  async function copyInto(row: Row, to: string): Promise<{ copied: number; keptBoth: string[] } | "no_workspace"> {
    if (!opts.workspaceDir) return "no_workspace";
    const from = defaultDir(row);
    const dest = join(opts.workspaceDir, to);
    await mkdir(dest, { recursive: true });
    const result = { copied: 0, keptBoth: [] as string[] };
    if (!from || !(await exists(from))) return result;
    const walk = async (rel: string): Promise<void> => {
      const entries = await readdir(join(from, rel), { withFileTypes: true });
      for (const e of entries) {
        if (e.isSymbolicLink()) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          await mkdir(join(dest, r), { recursive: true });
          await walk(r);
          continue;
        }
        if (!e.isFile()) continue;
        const target = join(dest, r);
        if (await exists(target)) {
          const [a, b] = await Promise.all([readFile(join(from, r)), readFile(target)]);
          if (a.equals(b)) continue;
          const ext = extname(r);
          const beside = `${r.slice(0, r.length - ext.length)}.from-warpcore${ext}`;
          await copyFile(join(from, r), join(dest, beside));
          result.keptBoth.push(beside);
        } else await copyFile(join(from, r), target);
        result.copied += 1;
      }
    };
    await walk("");
    return result;
  }

  /** Where the project stands by its workspace README's `status:`, or null when the README doesn't say or can't be read. */
  async function status(row: Row): Promise<ProjectStatus | null> {
    const dir = row.contextKind === "workspace" ? serverDir(row) : null;
    const text = dir && (await readFile(join(dir, "README.md"), "utf8").catch(() => null));
    const front = text && /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
    const word = front && /^status:[ \t]*["']?([a-z]+)/im.exec(front)?.[1];
    return (word && STATUS_WORDS[word.toLowerCase()]) || null;
  }

  function shown(row: Row): string {
    if (row.contextKind === "workspace") return `workspace / ${row.contextPath ?? ""}`;
    if (row.contextKind === "folder") return row.contextPath ?? "";
    return `Warpcore / projects/${row.folder}`;
  }

  return {
    /** Whether the server has a copy of the person's Synapse workspace. */
    hasWorkspace: opts.workspaceDir !== null,
    /** The project folders in the server's copy of the workspace, for picking one by hand. Empty without a copy. */
    async workspaceFolders(): Promise<string[]> {
      if (!opts.workspaceDir) return [];
      const entries = await readdir(join(opts.workspaceDir, PROJECTS_IN_WORKSPACE), { withFileTypes: true }).catch(() => []);
      return entries
        .filter((e) => e.isDirectory() && !e.name.startsWith("."))
        .map((e) => `${PROJECTS_IN_WORKSPACE}/${e.name}`)
        .sort();
    },
    defaultDir,
    serverDir,
    copyInto,
    status,
    ensureDefault,
    async view(row: Row): Promise<ProjectContextResponse> {
      // The default folder is made the first time it's looked at, so "What's in it" shows real files.
      if (row.contextKind === "default") await ensureDefault(row).catch(() => null);
      const confirmed = row.contextConfirmedAt !== null;
      return {
        context: { kind: row.contextKind, path: row.contextKind === "default" ? null : row.contextPath, confirmed },
        shown: shown(row),
        reach: await reach(row),
        inside: await inside(row),
        workspace: opts.workspaceDir !== null,
        // Asked once: after an answer, or a folder picked by hand, nothing more is offered.
        found: confirmed ? null : await find(row),
      };
    },
  };
}

export type ContextFolders = ReturnType<typeof createContextFolders>;
