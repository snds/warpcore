import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { blake3 } from "@noble/hashes/blake3";
import { BrainError, lineDiff, type BrainItemId, type BrainItemKind, type BrainNote, type BrainProposal, type BrainProvider, type Citation, type ContextRequest } from "@warpcore/contracts";
import { noteLinks } from "@warpcore/contracts/note-links";
import { renameNote } from "@warpcore/contracts/note-rename";

/**
 * The lite brain (T2.3; D15, D18, D19): Warpcore's own workspace, in plain files, laid out as Synapse's blank
 * workspace so a person who adds Synapse later keeps every note and every id.
 *
 *   <root>/workspace/            the person's own workspace (projectId null): memory, decisions, skills, preferences
 *   <root>/<project folder>/     each project's own notes, beside its cloned repos (D17)
 *
 * `root` is the Projects folder on a computer, or the server's copy of it (D19). Ids work as Synapse's do: a
 * permanent `n-` id in each file's frontmatter, minted the way Synapse's Create mints one (BLAKE3 of the seed and the
 * item's path in the workspace). A project's notes sit at `07-projects/<folder>/…` in that path, which is where
 * Synapse keeps them, so the id is the same in both. Warpcore's own history (versions and proposals, for exact Undo)
 * lives in `workspace/.warpcore/brain/`, out of the way of every other tool.
 */
export type LiteProject = { id: string; folder: string };
export type LiteOptions = {
  root: string;
  /** The person's projects and their folders (D17). */
  projects: () => Promise<LiteProject[]>;
  /** The workspace's seed when there's no workspace.json yet: Synapse's spec id, `<handle>-blank`. */
  seed?: string;
  clock?: () => number;
};

const WORKSPACE = "workspace";
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
/** Folders never walked for notes: tools' own, and anything hidden. A folder holding `.git` is a repo, not notes. */
const SKIP = new Set(["node_modules", "target", "dist", "build"]);
const MAX_DEPTH = 6;
const MAX_FILE_BYTES = 512 * 1024;
/** Words too common to say what a question is about: matching on them would cite every note. */
const COMMON = new Set(
  "the and for are but not you all any can had her was one our out has him his how its may new now old see two who did get let say she too use way what when where which while with this that than then them they there their these those from have into just like make more most much must only over some such very will would your about after again also been before being both could does doing down each even ever every here hers just made many might mine more once other ought same should since still them then through under until upon want well were whom why yes yet".split(" "),
);

/** Synapse's permanent id for a path (sy-plan create.rs `node_id`): `n-` and 8 letters from BLAKE3(seed \0 path). */
export function nodeId(seed: string, path: string): string {
  const digest = blake3(new TextEncoder().encode(`${seed}\0${path}`));
  return `n-${[...digest.slice(0, 8)].map((b) => ALPHABET[b % ALPHABET.length]).join("")}`;
}

/** Synapse's content hash (sy-model `content_hash`): `sha256:` and the hex of the file's bytes. */
const contentHash = (bytes: string) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** The id in a file's frontmatter, as Synapse's index reads it: `id:`, else `metadata.id`. */
function idIn(file: string): string | null {
  if (!file.startsWith("---\n")) return null;
  const end = file.indexOf("\n---", 4);
  if (end === -1) return null;
  const top = file.slice(4, end).match(/^id:\s*(n-[0-9a-z]{8})\s*$/m);
  return top?.[1] ?? file.slice(4, end).match(/^ {2}id:\s*(n-[0-9a-z]{8})\s*$/m)?.[1] ?? null;
}

/** Adds an id the way Synapse's `with_id` does: first line of existing frontmatter, or a new block. */
function withId(text: string, id: string): string {
  if (text.startsWith("---\n")) return `---\nid: ${id}\n${text.slice(4)}`;
  return `---\nid: ${id}\n---\n\n${text}`;
}

/** The text a person wrote: the file without the id line `withId` added, so Undo gives back exactly what they had. */
function textOf(file: string): string {
  const block = file.match(/^---\nid: n-[0-9a-z]{8}\n---\n\n/);
  if (block) return file.slice(block[0].length);
  const line = file.match(/^---\nid: n-[0-9a-z]{8}\n/);
  return line ? `---\n${file.slice(line[0].length)}` : file;
}

/** A file with new text, keeping the id line `withId` added when it has one. */
const rewritten = (raw: string, text: string, itemId: string) => (textOf(raw) === raw ? text : withId(text, itemId));

/** Kinds by where a file sits, following Synapse's layout map for the blank workspace. */
function kindOf(path: string, text: string): BrainItemKind {
  if (/^type:\s*decision\s*$/m.test(text.split("\n---")[0] ?? "") || /(^|\/)decisions\/[^/]+\.md$/.test(path)) return "decision";
  if (/(^|\/)SESSION-STATE\.md$/.test(path)) return "baton";
  if (/^03-skills\/[^/]+\/SKILL\.md$/.test(path)) return "skill";
  if (/(^|\/)rules\/[^/]+\.md$/.test(path)) return "rule";
  if (/^(06-context\/)?memory\/(?!MEMORY\.md$)[^/]+\.md$/.test(path)) return "memory";
  return "note";
}

/**
 * A path inside a folder, or an error. Only relative Markdown paths of plain names: no `..`, no hidden folders, no
 * backslashes, so a note can never write outside its folder or into a tool's own.
 */
function cleanPath(path: string): string {
  const parts = path.split("/");
  const bad = path.includes("\\") || path.includes("\0") || parts.some((p) => p === "" || p === "." || p === ".." || p.startsWith("."));
  if (bad || !path.endsWith(".md") || path.length > 300) throw new BrainError("bad_path");
  return path;
}

export function createLiteBrain(options: LiteOptions): BrainProvider {
  const { root } = options;
  const clock = options.clock ?? Date.now;
  const home = join(root, WORKSPACE);
  const store = join(home, ".warpcore", "brain");

  type Entry = { version: number; hash: string; text: string; at: string };
  /** What's kept of a proposal: what's shown, and whether applying it made the file (so Undo removes it). */
  type Stored = BrainProposal & { createdFile: boolean; /** The rename gave the file its id line, so Undo takes it out again. */ addedId?: boolean };

  let seedCache: string | null = null;
  async function seed(): Promise<string> {
    if (seedCache) return seedCache;
    const file = join(home, "workspace.json");
    const found = await readFile(file, "utf8").then((t) => (JSON.parse(t) as { seed?: string }).seed ?? null, () => null);
    seedCache = found ?? options.seed ?? "me-blank";
    if (!found) {
      await mkdir(home, { recursive: true });
      await writeFile(file, `${JSON.stringify({ id: nodeId(seedCache, "workspace.json"), name: "Workspace", seed: seedCache }, null, 2)}\n`, { flag: "wx" }).catch(() => undefined);
    }
    return seedCache;
  }

  async function folderOf(projectId: string | null): Promise<string> {
    if (projectId === null) return home;
    const project = (await options.projects()).find((p) => p.id === projectId);
    if (!project || project.folder === WORKSPACE || project.folder.includes("/") || project.folder.startsWith(".")) throw new BrainError("not_found");
    return join(root, project.folder);
  }

  /** The item's path in the workspace, which its id is made from: a project's notes sit under 07-projects/. */
  async function workspacePath(projectId: string | null, path: string): Promise<string> {
    if (projectId === null) return path;
    const project = (await options.projects()).find((p) => p.id === projectId)!;
    return `07-projects/${project.folder}/${path}`;
  }

  /** The file for a note, checked to resolve inside its folder even through links. */
  async function fileFor(projectId: string | null, path: string): Promise<string> {
    const folder = await folderOf(projectId);
    const file = join(folder, cleanPath(path));
    await mkdir(folder, { recursive: true });
    const realFolder = await realpath(folder);
    let parent = dirname(file);
    while (!(await stat(parent).then(() => true, () => false))) parent = dirname(parent);
    const realParent = await realpath(parent);
    if (realParent !== realFolder && !realParent.startsWith(realFolder + sep)) throw new BrainError("bad_path");
    return file;
  }

  const readNote = (file: string) => readFile(file, "utf8").catch(() => null);

  async function atomicWrite(file: string, content: string) {
    await mkdir(dirname(file), { recursive: true });
    const temp = `${file}.${randomUUID()}.tmp`;
    await writeFile(temp, content);
    await rename(temp, file);
  }

  // Warpcore's history of each item: every version's exact text, so a version count and Undo survive a restart.
  const historyFile = (itemId: string) => join(store, "history", `${itemId}.json`);
  const historyOf = async (itemId: string): Promise<Entry[]> => readFile(historyFile(itemId), "utf8").then((t) => JSON.parse(t) as Entry[], () => []);

  /** The history up to the file as it is now. An edit made outside Warpcore (by hand, or by Synapse) is a version too. */
  async function settle(itemId: string, text: string): Promise<Entry[]> {
    const history = await historyOf(itemId);
    const hash = contentHash(text);
    if (history.at(-1)?.hash !== hash) {
      history.push({ version: (history.at(-1)?.version ?? 0) + 1, hash, text, at: new Date(clock()).toISOString() });
      await atomicWrite(historyFile(itemId), JSON.stringify(history));
    }
    return history;
  }

  async function noteAt(projectId: string | null, path: string): Promise<BrainNote | null> {
    const file = await fileFor(projectId, path);
    const raw = await readNote(file);
    if (raw === null) return null;
    const itemId = idIn(raw) ?? nodeId(await seed(), await workspacePath(projectId, path));
    const text = textOf(raw);
    const history = await settle(itemId, text);
    const changedAt = await stat(file).then((s) => s.mtime.toISOString(), () => undefined);
    return { itemId, projectId, kind: kindOf(path, text), path, text, version: history.at(-1)!.version, hash: contentHash(text), changedAt };
  }

  /** Every note in a folder: Markdown only, skipping hidden folders, tools' folders and cloned repos. */
  async function walk(folder: string, depth = 0, prefix = ""): Promise<string[]> {
    const entries = await readdir(join(folder, prefix), { withFileTypes: true }).catch(() => []);
    if (depth > 0 && entries.some((e) => e.name === ".git")) return [];
    const found: string[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith(".") || SKIP.has(entry.name)) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory() && depth < MAX_DEPTH) found.push(...(await walk(folder, depth + 1, rel)));
      else if (entry.isFile() && entry.name.endsWith(".md")) found.push(rel);
    }
    return found;
  }

  async function notesIn(projectId: string | null): Promise<BrainNote[]> {
    const folder = await folderOf(projectId);
    const notes: BrainNote[] = [];
    for (const path of (await walk(folder)).sort()) {
      const size = await stat(join(folder, path)).then((s) => s.size, () => Infinity);
      if (size > MAX_FILE_BYTES) continue;
      const note = await noteAt(projectId, path).catch(() => null);
      if (note) notes.push(note);
    }
    return notes;
  }

  const proposalFile = (id: string) => join(store, "proposals", `${id}.json`);
  /** A stored proposal. Ones written before proposals had a state carry `applied` instead. */
  const parseProposal = (text: string): Stored => {
    const raw = JSON.parse(text) as Stored & { applied?: boolean; previous?: string | null };
    const { applied, previous: _previous, ...rest } = raw;
    return { ...rest, state: rest.state ?? (applied ? "applied" : "waiting"), createdAt: rest.createdAt ?? new Date(0).toISOString() };
  };
  const proposalOf = (id: string) =>
    /^[0-9a-f-]{36}$/.test(id) ? readFile(proposalFile(id), "utf8").then(parseProposal, () => null) : Promise.resolve(null);
  const shown = ({ createdFile: _c, addedId: _a, ...proposal }: Stored): BrainProposal => proposal;

  const words = (text: string) => new Set(text.toLowerCase().split(/[^a-z0-9$]+/).filter((w) => w.length > 2 && !COMMON.has(w)));

  /** The best-matching paragraph of a note, with its lines, so a citation points at the part that answers. */
  function bestBlock(text: string, asked: Set<string>): { from: number; to: number; text: string; shared: number } | null {
    const lines = text.split("\n");
    let best: { from: number; to: number; text: string; shared: number } | null = null;
    let start = 0;
    for (let i = 0; i <= lines.length; i++) {
      if (i < lines.length && lines[i]!.trim() !== "") continue;
      if (i > start) {
        const block = lines.slice(start, i).join("\n");
        const shared = [...words(block)].filter((w) => asked.has(w)).length;
        if (shared > 0 && (!best || shared > best.shared)) best = { from: start + 1, to: i, text: block, shared };
      }
      start = i + 1;
    }
    return best;
  }

  async function resolve(itemId: BrainItemId): Promise<BrainNote | null> {
    if (!/^n-[0-9a-z]{8}$/.test(itemId)) return null;
    for (const scope of [null, ...(await options.projects()).map((p) => p.id)]) {
      const found = (await notesIn(scope).catch(() => [])).find((n) => n.itemId === itemId);
      if (found) return found;
    }
    return null;
  }

  /** The id a new note at a path gets. A note that moved away keeps the id that path gave it, so this one gets the next. */
  async function newId(projectId: string | null, path: string): Promise<string> {
    const at = await workspacePath(projectId, path);
    for (let n = 1; ; n++) {
      const id = nodeId(await seed(), n === 1 ? at : `${at}\0${n}`);
      const holder = await resolve(id);
      if (!holder || (holder.projectId === projectId && holder.path === path)) return id;
    }
  }

  /** A note with its scope's links, which are the only ones it can reach. */
  async function linked(itemId: BrainItemId) {
    const note = await resolve(itemId);
    if (!note) throw new BrainError("not_found");
    return { note, scope: noteLinks(await notesIn(note.projectId)) };
  }

  /**
   * Makes a rename, or takes it back. Every note is checked first, so an edit made since stops all of it. The new file
   * is written before the old one goes, so a stop part way never loses a note; a failed write puts the others back.
   */
  async function move(proposal: Stored, state: "applied" | "undone"): Promise<BrainNote> {
    const on = state === "applied";
    const [source, target] = on ? [proposal.from!, proposal.path] : [proposal.path, proposal.from!];
    const now = (n: { before: string | null; after: string }) => (on ? n.before! : n.after);
    const next = (n: { before: string | null; after: string }) => (on ? n.after : n.before!);
    const [sourceFile, targetFile] = [await fileFor(proposal.projectId, source), await fileFor(proposal.projectId, target)];
    if (await stat(targetFile).then(() => true, () => false)) throw new BrainError(on ? "taken" : "changed");
    const raw = await readNote(sourceFile);
    if (raw === null || textOf(raw) !== now(proposal)) throw new BrainError("changed");
    const others: { itemId: string; file: string; raw: string; text: string; next: string }[] = [];
    for (const n of proposal.also ?? []) {
      const file = await fileFor(proposal.projectId, n.path);
      const found = await readNote(file);
      if (found === null || textOf(found) !== now(n)) throw new BrainError("changed");
      others.push({ itemId: n.itemId, file, raw: found, text: textOf(found), next: next(n) });
    }
    const itemId = proposal.itemId!;
    // Ids without a line come from the path, so a note that moves carries its own from here.
    const addedId = on ? idIn(raw) === null : proposal.addedId;
    const content = on && addedId ? withId(next(proposal), itemId) : !on && addedId ? next(proposal) : rewritten(raw, next(proposal), itemId);
    await settle(itemId, now(proposal));
    for (const o of others) await settle(o.itemId, o.text);
    const written: typeof others = [];
    try {
      await atomicWrite(targetFile, content);
      for (const o of others) {
        await atomicWrite(o.file, rewritten(o.raw, o.next, o.itemId));
        written.push(o);
      }
      await atomicWrite(proposalFile(proposal.id), JSON.stringify({ ...proposal, state, addedId }));
    } catch (err) {
      for (const o of written) await atomicWrite(o.file, o.raw).catch(() => undefined);
      await rm(targetFile, { force: true }).catch(() => undefined);
      throw err;
    }
    await rm(sourceFile);
    return (await noteAt(proposal.projectId, target))!;
  }

  return {
    kind: "lite",

    async context(request: ContextRequest) {
      const asked = words(request.question);
      const scopes = request.projectId === null && !request.items ? [null, ...(await options.projects()).map((p) => p.id)] : [request.projectId];
      let pool: BrainNote[] = [];
      for (const scope of scopes) pool.push(...(await notesIn(scope).catch(() => [])));
      if (request.items) {
        // Named items: only those, and only inside the asked scope when there is one.
        const all = request.projectId === null ? [null, ...(await options.projects()).map((p) => p.id)] : [request.projectId];
        pool = [];
        for (const scope of all) pool.push(...(await notesIn(scope).catch(() => [])).filter((n) => request.items!.includes(n.itemId)));
      }
      const sources: Citation[] = pool
        .map((note) => ({ note, block: bestBlock(note.text, asked) }))
        .filter((s): s is { note: BrainNote; block: NonNullable<ReturnType<typeof bestBlock>> } => s.block !== null)
        .sort((a, b) => b.block.shared - a.block.shared)
        .slice(0, request.limit ?? 5)
        .map(({ note, block }) => ({ itemId: note.itemId, projectId: note.projectId, path: note.path, lines: { from: block.from, to: block.to }, text: block.text, hash: note.hash }));
      return { sources, asOf: new Date(clock()).toISOString() };
    },

    notes: notesIn,

    async nameItem(projectId, path) {
      const raw = await readNote(await fileFor(projectId, path));
      return (raw && idIn(raw)) ?? newId(projectId, path);
    },

    resolve,

    async links(itemId) {
      const { note, scope } = await linked(itemId);
      return scope.links(note);
    },

    async backlinks(itemId) {
      const { note, scope } = await linked(itemId);
      return scope.backlinks(note);
    },

    async suggest(projectId, prefix) {
      return noteLinks(await notesIn(projectId)).suggest(prefix);
    },

    async propose({ projectId, path, after }) {
      const current = await noteAt(projectId, path);
      const before = current?.text ?? null;
      const proposal: Stored = {
        id: randomUUID(), itemId: current?.itemId ?? null, projectId, path, before, after, diff: lineDiff(before, after),
        state: "waiting", createdAt: new Date(clock()).toISOString(), createdFile: false,
      };
      await atomicWrite(proposalFile(proposal.id), JSON.stringify(proposal));
      return shown(proposal);
    },

    async renames() {
      return true;
    },

    async rename(itemId, path) {
      const { note } = await linked(itemId);
      cleanPath(path);
      const plan = renameNote(await notesIn(note.projectId), itemId, path);
      if (await stat(await fileFor(note.projectId, path)).then(() => true, () => false)) throw new BrainError("taken");
      const [own, ...also] = plan.notes;
      const proposal: Stored = {
        id: randomUUID(), itemId, projectId: note.projectId, path, from: plan.from, before: own!.before, after: own!.after, diff: own!.diff, also,
        state: "waiting", createdAt: new Date(clock()).toISOString(), createdFile: false,
      };
      await atomicWrite(proposalFile(proposal.id), JSON.stringify(proposal));
      return shown(proposal);
    },

    async proposals(projectId) {
      const names = await readdir(join(store, "proposals")).catch(() => [] as string[]);
      const all: Stored[] = [];
      for (const name of names) {
        if (!/^[0-9a-f-]{36}\.json$/.test(name)) continue;
        const proposal = await readFile(join(store, "proposals", name), "utf8").then(parseProposal, () => null);
        if (proposal && proposal.projectId === projectId) all.push(proposal);
      }
      return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(shown);
    },

    async apply(proposalId) {
      const proposal = await proposalOf(proposalId);
      if (!proposal) throw new BrainError("not_found");
      if (proposal.state !== "waiting") throw new BrainError("not_waiting");
      if (proposal.from !== undefined) return move(proposal, "applied");
      const file = await fileFor(proposal.projectId, proposal.path);
      const raw = await readNote(file);
      // Made against another text: applying it now would lose the edit made since.
      if ((raw === null ? null : textOf(raw)) !== proposal.before) throw new BrainError("changed");
      const itemId = (raw && idIn(raw)) ?? (await newId(proposal.projectId, proposal.path));
      if (raw !== null) await settle(itemId, textOf(raw));
      // Keep the file's own id line where it was; a new note gets one the way Synapse's Create adds it.
      await atomicWrite(file, raw !== null && idIn(raw) ? withId(proposal.after, itemId) : raw !== null ? proposal.after : withId(proposal.after, itemId));
      await atomicWrite(proposalFile(proposalId), JSON.stringify({ ...proposal, itemId, state: "applied", createdFile: raw === null }));
      return (await noteAt(proposal.projectId, proposal.path))!;
    },

    async undo(proposalId) {
      const proposal = await proposalOf(proposalId);
      if (proposal?.state !== "applied") return null;
      if (proposal.from !== undefined) return move(proposal, "undone");
      const file = await fileFor(proposal.projectId, proposal.path);
      await atomicWrite(proposalFile(proposalId), JSON.stringify({ ...proposal, state: "undone" }));
      if (proposal.before === null) {
        // The proposal made this note, so Undo takes it away again.
        if (proposal.createdFile) await rm(file, { force: true });
        return null;
      }
      const raw = await readNote(file);
      const itemId = proposal.itemId ?? (raw && idIn(raw)) ?? nodeId(await seed(), await workspacePath(proposal.projectId, proposal.path));
      // A new version with the old text: the history keeps every step, and the text is exactly as it was.
      await atomicWrite(file, raw !== null && idIn(raw) ? withId(proposal.before, itemId) : proposal.before);
      return noteAt(proposal.projectId, proposal.path);
    },
  };
}
