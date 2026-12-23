import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, relative } from "node:path";
import type { WorkspaceProject } from "@warpcore/contracts/this-computer";
import type { ContextFolders } from "../projects/context-folder";
import type { ProjectRow, ProjectStore } from "../projects/store";
import type { SeenRepo } from "./tools/tools";

/** Files that say what a workspace project is about, read for the repo they name. */
const NAMING_FILES = ["AGENTS.md", "CLAUDE.md", "SESSION-STATE.md", "README.md"];
const MAX_READ = 64 * 1024;

/** `07-projects/32-warpcore` → `warpcore`. */
const bare = (folder: string) => basename(folder).replace(/^\d+-/, "");
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The branch a clone starts from: what its remote called the main one. */
export async function mainBranch(dir: string): Promise<string> {
  const head = await readFile(join(dir, ".git", "refs", "remotes", "origin", "HEAD"), "utf8").catch(() => "");
  const branch = /^ref: refs\/remotes\/origin\/([A-Za-z0-9._/-]+)\s*$/.exec(head)?.[1];
  return branch && !branch.startsWith("-") && !branch.includes("..") ? branch : "main";
}

/** Home's offer to someone who already has a workspace: its projects, each with its repo and notes, added in one step. */
export function createWorkspaceProjects({ store, contexts, workspaceDir, repos, home = homedir() }: {
  store: ProjectStore;
  contexts: Pick<ContextFolders, "workspaceFolders">;
  workspaceDir: string | null;
  repos: () => Promise<SeenRepo[]>;
  home?: string;
}) {
  type Found = WorkspaceProject & { at: SeenRepo | null };

  /** The one repo here a project is about: the one with its name, else the only one its own files name. Two is no answer. */
  const repoOf = async (folder: string, here: SeenRepo[]): Promise<SeenRepo | null> => {
    const one = (list: SeenRepo[]) => (new Set(list.map((it) => it.repo.toLowerCase())).size === 1 ? list[0]! : null);
    const named = here.filter((it) => plain(it.repo.split("/")[1]!) === plain(bare(folder)));
    if (named.length > 0) return one(named);
    const texts = await Promise.all(NAMING_FILES.map((file) => readFile(join(workspaceDir!, folder, file), "utf8").then((text) => text.slice(0, MAX_READ).toLowerCase(), () => "")));
    const text = texts.join("\n");
    return one(here.filter((it) => new RegExp(`(^|[^a-z0-9._-])${it.repo.toLowerCase().replace(/\./g, "\\.")}(?![a-z0-9_-]|\\.[a-z0-9])`).test(text.replaceAll(".git", ""))));
  };

  const find = async (sub: string): Promise<Found[]> => {
    if (!workspaceDir) return [];
    const [folders, mine, here] = await Promise.all([contexts.workspaceFolders(), store.list(sub, { archived: true }), repos()]);
    const taken = (it: ProjectRow, folder: string) => (it.contextKind === "workspace" && it.contextPath === folder) || plain(it.name) === plain(bare(folder));
    const left = folders.filter((folder) => /^[^_.]/.test(basename(folder)) && plain(bare(folder)) !== "" && !mine.some((it) => taken(it, folder)));
    return Promise.all(
      left.map(async (folder) => {
        const at = await repoOf(folder, here);
        const inHome = at ? relative(home, at.dir) : "";
        return {
          folder,
          name: bare(folder).slice(0, 120),
          repo: at ? { name: at.repo, folder: inHome.startsWith("..") ? at.dir : join("~", inHome) } : null,
          notes: await stat(join(workspaceDir, folder, "SESSION-STATE.md")).then(() => true, () => false),
          work: at?.kind === "work",
          at,
        };
      }),
    );
  };
  const shown = ({ at: _, ...it }: Found): WorkspaceProject => it;

  return {
    list: async (sub: string) => (await find(sub)).map(shown),
    /** Adds the ones asked for that are still there to add, so asking twice is harmless. */
    add: async (sub: string, folders: readonly string[]) => {
      for (const it of await find(sub)) {
        if (!folders.includes(it.folder)) continue;
        const made = await store.create(sub, it.name, it.work ? "work" : "personal");
        if ("taken" in made) continue;
        const remote = it.at && `https://github.com/${it.at.repo}`;
        await store.update(sub, made.id, {
          context: { kind: "workspace", path: it.folder },
          contextConfirmed: true,
          ...(remote ? { repos: [{ remote, baseRef: await mainBranch(it.at!.dir) }], defaultRepo: remote } : {}),
        });
      }
      return (await find(sub)).map(shown);
    },
  };
}
export type WorkspaceProjects = ReturnType<typeof createWorkspaceProjects>;
