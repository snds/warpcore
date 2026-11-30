import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { CONTEXT_BUDGET, type ContextBudget, createWorkspaceContext, type PickAt, type RoutedSource, type WorkspaceContext } from "./context";

/**
 * G1, Synapse mini: when Synapse isn't installed, Warpcore still finds context for a task. It searches the
 * project's own Context folder by words (matching by meaning waits for the helper model) and hands the best
 * files to the same budget and quoting as Synapse's picks. When Synapse is there, its router wins.
 */

/** Files worth reading as text. Anything else in the folder is skipped. */
const TEXT = new Set([".md", ".markdown", ".txt", ".json", ".yaml", ".yml", ".csv", ".html", ".htm", ".toml"]);
/** Bounds so a huge folder can't stall a task: files looked at, deepest folder, biggest file read. */
export const SEARCH_LIMITS = { maxScanned: 400, maxDepth: 5, maxBytes: 200_000 };
/** Folders that hold tools, not notes. */
const SKIP = new Set(["node_modules", "__pycache__", "_archive"]);
/** Words too common to tell files apart. */
const STOP = new Set(
  "the and for with that this from into onto your you our are was were will can could should would have has had not but all any its it's about what when where which who how why then than them they their there here just also please make sure use using via per out off over under more most some such each only very".split(" "),
);

/** The words of a request that are worth searching for: lowercased, three letters or more, no common words. */
export function termsOf(request: string): string[] {
  const words = request.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter((w) => w.length >= 3 && !STOP.has(w)))];
}

function count(text: string, term: string): number {
  let n = 0;
  for (let at = text.indexOf(term); at !== -1 && n < 10; at = text.indexOf(term, at + term.length)) n++;
  return n;
}

/** A file's score: each term counts more in its path than in its text, and repeats stop adding after ten. */
export function scoreOf(path: string, text: string, terms: string[]): number {
  const name = path.toLowerCase();
  const body = text.toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (name.includes(term)) score += 5;
    score += count(body, term);
  }
  return score;
}

/** The text files in a folder, nearest first, within the limits. Dot folders and files stay out. */
async function textFiles(root: string, limits = SEARCH_LIMITS): Promise<string[]> {
  const found: string[] = [];
  let queue = [root];
  for (let depth = 0; depth <= limits.maxDepth && queue.length && found.length < limits.maxScanned; depth++) {
    const next: string[] = [];
    for (const dir of queue) {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith(".")) continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP.has(entry.name)) next.push(path);
        } else if (entry.isFile() && TEXT.has(extname(entry.name).toLowerCase()) && found.length < limits.maxScanned) {
          found.push(path);
        }
      }
    }
    queue = next;
  }
  return found;
}

/** A folder as a source: route ranks its files for the request, read gives back what was read to rank them. */
export function folderSource(root: string, limits = SEARCH_LIMITS): RoutedSource {
  const texts = new Map<string, string>();
  return {
    async route(request) {
      const terms = termsOf(request);
      if (!terms.length) return { skills: [], paths: [] };
      const scored: { path: string; score: number }[] = [];
      for (const file of await textFiles(root, limits)) {
        const info = await stat(file).catch(() => null);
        if (!info || info.size > limits.maxBytes) continue;
        const text = await readFile(file, "utf8").catch(() => null);
        if (text === null) continue;
        // Shown and stored with forward slashes, the same on every computer.
        const path = relative(root, file).split(sep).join("/");
        const score = scoreOf(path, text, terms);
        if (score <= 0) continue;
        texts.set(path, text);
        scored.push({ path, score });
      }
      scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
      return { skills: [], paths: scored.map((s) => s.path) };
    },
    async read(path) {
      const text = texts.get(path);
      if (text === undefined) throw new Error("not read");
      return text;
    },
  };
}

/**
 * Context for a task from its project's Context folder. `folderOf` finds the folder on this server for the
 * conversation a task starts in; no conversation, no project, or a folder elsewhere means null: no chip.
 */
export function createFolderContext(folderOf: (at: PickAt) => Promise<string | null>, budget: ContextBudget = CONTEXT_BUDGET): WorkspaceContext {
  return {
    async pick(request, at) {
      const dir = at ? await folderOf(at).catch(() => null) : null;
      if (!dir) return null;
      return createWorkspaceContext(folderSource(dir), budget).pick(request);
    },
  };
}
