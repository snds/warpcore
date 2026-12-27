import { z } from "zod";
import { BrainItemId, Citation } from "./citation";

/**
 * One brain interface (T2.2; D15, D16, D18). Warpcore asks the brain for context, project notes and memory, and
 * the brain names every item it holds. Three providers sit behind it: Warpcore's own lightweight workspace (Synapse's
 * blank workspace), Synapse, and the person's own system. Each passes BRAIN_CONTRACT, so Warpcore never needs to
 * know which one is answering.
 */

/** Re-exported: the id and the citation live in ./citation so a message can carry citations on their own. */
export { BrainItemId, Citation };

export const BrainItemKind = z.enum(["note", "memory", "decision", "rule", "skill", "baton"]);
export type BrainItemKind = z.infer<typeof BrainItemKind>;

/** A context answer: sources with their lines, and when they were read (TS24: every answer says "as of"). */
export const ContextAnswer = z.object({ sources: z.array(Citation), asOf: z.string().datetime() });
export type ContextAnswer = z.infer<typeof ContextAnswer>;

/** What to look in: one project, a set of items, or the person's whole workspace (null). */
export type ContextRequest = { question: string; projectId: string | null; items?: BrainItemId[]; limit?: number };

export const BrainNote = z.object({
  itemId: BrainItemId,
  projectId: z.string().nullable(),
  kind: BrainItemKind,
  path: z.string(),
  text: z.string(),
  version: z.number().int().positive(),
  hash: z.string(),
  /** When it last changed. A service that doesn't say is left out of "Recently changed". */
  changedAt: z.string().datetime({ offset: true }).optional(),
});
export type BrainNote = z.infer<typeof BrainNote>;

/** Waiting for a person; applied; or applied and then undone. Only a waiting one can be applied. */
export const BrainProposalState = z.enum(["waiting", "applied", "undone"]);
export type BrainProposalState = z.infer<typeof BrainProposalState>;

/** A proposed change to an item, or a new one. Nothing changes until it's applied, and an applied one can be undone. */
export const BrainProposal = z.object({
  id: z.string(),
  itemId: BrainItemId.nullable(),
  projectId: z.string().nullable(),
  path: z.string(),
  before: z.string().nullable(),
  after: z.string(),
  /** `lineDiff(before, after)`: one line each, marked " ", "-" or "+". */
  diff: z.string(),
  state: BrainProposalState,
  createdAt: z.string().datetime(),
  /** Set when the change moves the note: where it is until then. `path` is where it goes. */
  from: z.string().optional(),
  /** The other notes a move changes, so every link to the note still goes to it. */
  also: z.array(z.object({ itemId: BrainItemId, path: z.string(), before: z.string(), after: z.string(), diff: z.string() })).optional(),
});
export type BrainProposal = z.infer<typeof BrainProposal>;

/** Another note, as a link names it. */
const NoteRef = { itemId: BrainItemId, projectId: z.string().nullable(), path: z.string() };

/**
 * One `[[link]]` in a note, in the order they're written. `to` holds the notes its name fits: one is where it goes,
 * several means the person says which, and none is a broken link. A provider never picks for them.
 */
export const BrainLink = z.object({
  target: z.string(),
  heading: z.string().nullable(),
  block: z.string().nullable(),
  alias: z.string().nullable(),
  embed: z.boolean(),
  line: z.number().int().positive(),
  to: z.array(z.object(NoteRef)),
});
export type BrainLink = z.infer<typeof BrainLink>;

/** A note that links to this one, and the first line that does. */
export const BrainBacklink = z.object({ ...NoteRef, line: z.number().int().positive(), text: z.string() });
export type BrainBacklink = z.infer<typeof BrainBacklink>;

/** A note to link to, as `[[` offers it. `link` is what goes between the brackets; `alias` is the other name that matched. */
export const BrainSuggestion = z.object({ ...NoteRef, name: z.string(), alias: z.string().nullable(), link: z.string() });
export type BrainSuggestion = z.infer<typeof BrainSuggestion>;

/** What a provider refuses with. Routes turn the code into a status; the message is never shown as is. */
export class BrainError extends Error {
  override name = "BrainError";
  constructor(
    /** `changed`: the note isn't what the proposal was made against any more, so applying it would lose an edit. */
    readonly code: "not_found" | "bad_path" | "not_waiting" | "changed"
      /** `taken`: another note already has the name a rename asked for. */
      | "taken"
      /** `read_only`: a "your own" brain that takes no changes (T2.5). `unavailable`: it didn't answer, or answered oddly. */
      | "read_only"
      | "unavailable",
  ) {
    super(`brain: ${code}`);
  }
}

/** Past this many line pairs a diff shows the whole note replaced, so a huge note can't stall the server. */
const DIFF_LIMIT = 4_000_000;

/**
 * A line diff from `before` to `after`, one line each: " " kept, "-" removed, "+" added (the longest common run of
 * lines kept). Null `before` is a new note: every line added.
 */
export function lineDiff(before: string | null, after: string): string {
  const a = before === null ? [] : before.split("\n");
  const b = after.split("\n");
  if (a.length * b.length > DIFF_LIMIT) return [...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`)].join("\n");
  // The longest common run of lines from each pair of positions, filled from the end.
  const width = b.length + 1;
  const runs = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      runs[i * width + j] = a[i] === b[j] ? runs[(i + 1) * width + j + 1]! + 1 : Math.max(runs[(i + 1) * width + j]!, runs[i * width + j + 1]!);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(` ${a[i++]}`);
      j++;
    } else if (i < a.length && (j === b.length || runs[(i + 1) * width + j]! >= runs[i * width + j + 1]!)) out.push(`-${a[i++]}`);
    else out.push(`+${b[j++]}`);
  }
  return out.join("\n");
}

export interface BrainProvider {
  readonly kind: "lite" | "synapse" | "own";
  /** Scoped context with citations: never a source from outside the scope (TX11). */
  context(request: ContextRequest): Promise<ContextAnswer>;
  /** "What the project knows": a project's notes, or the person's own with null. */
  notes(projectId: string | null): Promise<BrainNote[]>;
  /** The stable id for the item at `path` (D16). Ids come only from the brain; Warpcore never mints one. */
  nameItem(projectId: string | null, path: string): Promise<BrainItemId>;
  /** Where an id points now, or null once the item is gone (a claim on it is then freed, LS27). */
  resolve(itemId: BrainItemId): Promise<BrainNote | null>;
  /** The links in a note, and where each goes, inside its own scope. Refuses with `not_found` once the note is gone. */
  links(itemId: BrainItemId): Promise<BrainLink[]>;
  /** The notes in its scope that link to it. A link that could mean two notes counts for neither. */
  backlinks(itemId: BrainItemId): Promise<BrainBacklink[]>;
  /** Notes in a scope to link to, by name, alias or path, best first. */
  suggest(projectId: string | null, prefix: string): Promise<BrainSuggestion[]>;
  propose(change: { projectId: string | null; path: string; after: string }): Promise<BrainProposal>;
  /** Whether it can rename a note. When it can't, Warpcore never offers to. */
  renames(): Promise<boolean>;
  /**
   * Proposes moving a note to `path` in its own scope, with every link to it (`renameNote`'s rules). Nothing moves until
   * it's applied; the note keeps its id. Refuses with `taken`, or `read_only` from a brain that can't rename.
   */
  rename(itemId: BrainItemId, path: string): Promise<BrainProposal>;
  /** A project's proposals, or the person's own with null, newest first. */
  proposals(projectId: string | null): Promise<BrainProposal[]>;
  /** Applies a waiting proposal. Refuses with `changed` when the note was edited since it was proposed. */
  apply(proposalId: string): Promise<BrainNote>;
  /** Puts the item back to the exact text it had before the proposal was applied. */
  undo(proposalId: string): Promise<BrainNote | null>;
}

/** A citation read before the item last changed is stale (TS24). */
export async function isStale(provider: Pick<BrainProvider, "resolve">, citation: Citation): Promise<boolean> {
  const now = await provider.resolve(citation.itemId);
  return now === null || now.hash !== citation.hash;
}

/** One check in the contract suite. It throws with a plain message when the provider breaks the contract. */
export type BrainCheck = { name: string; run: (make: () => Promise<BrainProvider>) => Promise<void> };

const fail = (message: string): never => {
  throw new Error(`brain contract: ${message}`);
};

/**
 * The one contract every provider passes (T2.2, TX11): lite, Synapse, and the "your own" example. Each check makes a
 * fresh provider and seeds it through proposals, so the suite uses only the interface.
 */
export const BRAIN_CONTRACT: BrainCheck[] = [
  {
    name: "names an item the same way every time, and the id resolves back to it",
    async run(make) {
      const brain = await make();
      await brain.apply((await brain.propose({ projectId: "p1", path: "notes/plan.md", after: "# Plan\nShip the board." })).id);
      const a = await brain.nameItem("p1", "notes/plan.md");
      const b = await brain.nameItem("p1", "notes/plan.md");
      if (a !== b) fail("the same item got two ids");
      if ((await brain.nameItem("p1", "notes/other.md")) === a) fail("two items got one id");
      const back = await brain.resolve(a);
      if (!back || back.path !== "notes/plan.md") fail("an id didn't resolve to its item");
    },
  },
  {
    name: "answers a scoped question only from its scope, with lines and an as-of time",
    async run(make) {
      const brain = await make();
      await brain.apply((await brain.propose({ projectId: "p1", path: "notes/deploy.md", after: "Deploys go through the helper on Unraid." })).id);
      await brain.apply((await brain.propose({ projectId: "p2", path: "notes/deploy.md", after: "Deploys go to the phone build lane." })).id);
      const answer = await brain.context({ question: "how do deploys go", projectId: "p1" });
      ContextAnswer.parse(answer);
      if (answer.sources.length === 0) fail("a question its notes answer got no source");
      if (answer.sources.some((s) => s.projectId !== "p1")) fail("a source came from outside the scope");
      for (const s of answer.sources) if (s.lines.to < s.lines.from) fail("a citation's lines run backwards");
    },
  },
  {
    name: "marks a source stale once its item changes after the answer",
    async run(make) {
      const brain = await make();
      await brain.apply((await brain.propose({ projectId: "p1", path: "notes/cap.md", after: "The spend cap is $10 a day." })).id);
      const answer = await brain.context({ question: "what is the spend cap", projectId: "p1" });
      const cited = answer.sources[0] ?? fail("no source to check");
      if (await isStale(brain, cited)) fail("a fresh source read as stale");
      await brain.apply((await brain.propose({ projectId: "p1", path: "notes/cap.md", after: "The spend cap is $20 a day." })).id);
      if (!(await isStale(brain, cited))) fail("a changed source didn't read as stale");
    },
  },
  {
    name: "applies a proposal with a version step, and undoes it to the exact text",
    async run(make) {
      const brain = await make();
      const first = await brain.apply((await brain.propose({ projectId: "p1", path: "notes/rule.md", after: "Run the tests first." })).id);
      const proposal = await brain.propose({ projectId: "p1", path: "notes/rule.md", after: "Run the tests and the lint first." });
      if (proposal.before !== "Run the tests first.") fail("a proposal didn't show what it replaces");
      if (!proposal.diff.includes("lint")) fail("a proposal's diff didn't show the change");
      const after = await brain.apply(proposal.id);
      if (after.version !== first.version + 1) fail("applying didn't step the version once");
      const back = (await brain.undo(proposal.id)) ?? fail("undo lost the item");
      if (back.text !== "Run the tests first.") fail("undo didn't restore the exact text");
      if (back.itemId !== first.itemId) fail("undo changed the item's id");
    },
  },
  {
    name: "keeps a project's notes apart, and the person's own apart from every project",
    async run(make) {
      const brain = await make();
      await brain.apply((await brain.propose({ projectId: "p1", path: "notes/a.md", after: "A" })).id);
      await brain.apply((await brain.propose({ projectId: null, path: "memory/me.md", after: "Prefers short answers." })).id);
      const p1 = await brain.notes("p1");
      const mine = await brain.notes(null);
      if (p1.some((n) => n.projectId !== "p1")) fail("a project's notes held another's");
      if (mine.some((n) => n.projectId !== null)) fail("the person's own notes held a project's");
      if (!mine.some((n) => n.path === "memory/me.md")) fail("the person's own note went missing");
    },
  },
  {
    name: "lists proposals with their state, and applies one only while it waits",
    async run(make) {
      const brain = await make();
      const first = await brain.propose({ projectId: "p1", path: "notes/list.md", after: "One" });
      if ((await brain.proposals("p1")).find((p) => p.id === first.id)?.state !== "waiting") fail("a new proposal wasn't waiting");
      if ((await brain.proposals("p2")).some((p) => p.id === first.id)) fail("another project listed a proposal");
      await brain.apply(first.id);
      if ((await brain.proposals("p1")).find((p) => p.id === first.id)?.state !== "applied") fail("an applied proposal wasn't marked applied");
      const again = await brain.apply(first.id).then(() => "applied", (err: unknown) => err);
      if (!(again instanceof BrainError)) fail("a second apply didn't refuse plainly");
      await brain.undo(first.id);
      if ((await brain.proposals("p1")).find((p) => p.id === first.id)?.state !== "undone") fail("an undone proposal wasn't marked undone");
    },
  },
  {
    name: "refuses a proposal whose note changed after it was made",
    async run(make) {
      const brain = await make();
      await brain.apply((await brain.propose({ projectId: "p1", path: "notes/race.md", after: "Start" })).id);
      const late = await brain.propose({ projectId: "p1", path: "notes/race.md", after: "Start, then the agent's line" });
      await brain.apply((await brain.propose({ projectId: "p1", path: "notes/race.md", after: "Start, then the person's line" })).id);
      const outcome = await brain.apply(late.id).then(() => "applied", (err: unknown) => err);
      if (!(outcome instanceof BrainError && outcome.code === "changed")) fail("a proposal applied over a newer edit");
      if ((await brain.notes("p1")).find((n) => n.path === "notes/race.md")?.text !== "Start, then the person's line") fail("the newer edit was lost");
    },
  },
  {
    name: "follows a link by path, name or alias, and says when it's broken or could be two notes",
    async run(make) {
      const brain = await make();
      const add = async (projectId: string | null, path: string, after: string) => brain.apply((await brain.propose({ projectId, path, after })).id);
      const home = await add("p1", "notes/home.md", "See [[deploy#Steps|how we ship]], [[shipping]] and [[notes/deploy]].\n`[[code]]`\n[[gone]] [[twin]] [[elsewhere]]");
      const deploy = await add("p1", "notes/deploy.md", "---\naliases: [shipping]\n---\n# Deploy\n## Steps\nRun it.");
      await add("p1", "a/twin.md", "One");
      await add("p1", "b/twin.md", "Two");
      await add("p2", "notes/elsewhere.md", "Another project's");
      const links = await brain.links(home.itemId);
      if (links.map((l) => l.target).join() !== "deploy,shipping,notes/deploy,gone,twin,elsewhere") fail("the links in a note weren't read in order, or one in code was");
      if (links.slice(0, 3).some((l) => l.to.length !== 1 || l.to[0]!.itemId !== deploy.itemId)) fail("a name, an alias or a path didn't reach its note");
      if (links[0]!.heading !== "Steps" || links[0]!.alias !== "how we ship" || links[0]!.line !== 1) fail("a link lost its heading, words or line");
      if (links[3]!.to.length !== 0 || links[3]!.line !== 3) fail("a broken link wasn't said to be, at its line");
      if (links[4]!.to.length !== 2) fail("a name two notes share was guessed at");
      if (links[5]!.to.length !== 0) fail("a link reached another project's note");
      const back = await brain.backlinks(deploy.itemId);
      if (back.length !== 1 || back[0]!.itemId !== home.itemId || back[0]!.line !== 1) fail("a note's backlinks weren't the notes that link to it");
      const gone = await brain.links("n-00000000").then(() => null, (err: unknown) => err);
      if (!(gone instanceof BrainError && gone.code === "not_found")) fail("links of a note that isn't there didn't refuse plainly");
    },
  },
  {
    name: "renames a note with every link to it, keeps its id, and undoes the whole of it",
    async run(make) {
      const brain = await make();
      if (!(await brain.renames())) return; // Warpcore hides renaming for this one.
      const add = async (path: string, after: string) => brain.apply((await brain.propose({ projectId: "p1", path, after })).id);
      const home = await add("notes/home.md", "See [[deploy#Steps|how we ship]], [[notes/deploy]] and [[shipping]].");
      const deploy = await add("notes/deploy.md", "---\naliases: [shipping]\n---\n## Steps\nRun it.");
      await add("notes/plan.md", "Nothing here.");
      const taken = await brain.rename(deploy.itemId, "notes/plan.md").then(() => null, (err: unknown) => err);
      if (!(taken instanceof BrainError && taken.code === "taken")) fail("a name another note has was given away");
      const proposal = await brain.rename(deploy.itemId, "runbooks/release.md");
      if (proposal.from !== "notes/deploy.md" || proposal.path !== "runbooks/release.md") fail("a rename didn't say where from and where to");
      if (proposal.also?.map((n) => n.path).join() !== "notes/home.md") fail("a rename didn't show the other notes it changes");
      if ((await brain.resolve(deploy.itemId))?.path !== "notes/deploy.md") fail("a rename moved the note before it was applied");
      const moved = await brain.apply(proposal.id);
      if (moved.itemId !== deploy.itemId || moved.path !== "runbooks/release.md") fail("the note lost its id, or didn't move");
      if ((await brain.nameItem("p1", "runbooks/release.md")) !== deploy.itemId) fail("the new path doesn't name the note");
      if ((await brain.resolve(home.itemId))?.text !== "See [[release#Steps|how we ship]], [[runbooks/release]] and [[shipping]].") fail("a link wasn't rewritten in its own style");
      if ((await brain.links(home.itemId)).some((l) => l.to[0]?.itemId !== deploy.itemId)) fail("a link stopped reaching the note");
      if ((await brain.notes("p1")).some((n) => n.path === "notes/deploy.md")) fail("the old note was left behind");
      const back = await brain.undo(proposal.id);
      if (back?.itemId !== deploy.itemId || back.path !== "notes/deploy.md" || back.text !== deploy.text) fail("undo didn't put the note back");
      if ((await brain.resolve(home.itemId))?.text !== home.text) fail("undo didn't put the links back");
      if ((await brain.notes("p1")).length !== 3) fail("undo left a note behind");
      const late = await brain.rename(deploy.itemId, "notes/late.md");
      await add("notes/home.md", "See [[deploy]], and a line added since.");
      const outcome = await brain.apply(late.id).then(() => null, (err: unknown) => err);
      if (!(outcome instanceof BrainError && outcome.code === "changed")) fail("a rename applied over a newer edit");
      await brain.apply((await brain.rename(deploy.itemId, "notes/final.md")).id);
      if ((await add("notes/deploy.md", "A new one.")).itemId === deploy.itemId) fail("a new note at the old path took the moved note's id");
    },
  },
  {
    name: "suggests notes to link to, by name and by alias, only from the scope",
    async run(make) {
      const brain = await make();
      const add = async (projectId: string | null, path: string, after: string) => brain.apply((await brain.propose({ projectId, path, after })).id);
      await add("p1", "notes/plan.md", "The plan");
      await add("p1", "notes/colour.md", "---\naliases: [palette]\n---\nBlue");
      await add("p1", "a/twin.md", "One");
      await add("p1", "b/twin.md", "Two");
      await add("p2", "notes/planet.md", "Not this project's");
      const plan = await brain.suggest("p1", "PLA");
      if (plan.map((s) => s.link).join() !== "plan") fail("a name's start didn't find just its note");
      const palette = await brain.suggest("p1", "pal");
      if (palette[0]?.alias !== "palette" || palette[0].link !== "colour|palette") fail("an alias didn't find its note, or wasn't said");
      if ((await brain.suggest("p1", "twin")).map((s) => s.link).sort().join() !== "a/twin,b/twin") fail("a shared name wasn't offered by its path");
    },
  },
];

/** Whose notes a request means: the person's own (`me`) or one of their projects. */
export const BrainScope = z.union([z.literal("me"), z.string().uuid()]);
export type BrainScope = z.infer<typeof BrainScope>;
/** Notes are plain files of at most this many bytes (the lite brain skips bigger ones). */
export const NOTE_MAX_CHARS = 512 * 1024;

/** GET /api/brain/notes?project=me|<id>: "What the project knows", and the changes waiting on it. `renames`: a note can be renamed. */
export const BrainNotesResponse = z.object({ notes: z.array(BrainNote), proposals: z.array(BrainProposal), renames: z.boolean().optional(), asOf: z.string().datetime() });
export type BrainNotesResponse = z.infer<typeof BrainNotesResponse>;

/** GET /api/recent: the person's notes and docs, the newest change first. `itemId` is a note's; `docId` a doc's. */
export const RecentItem = z.object({ title: z.string(), projectId: z.string().nullable(), itemId: BrainItemId.nullable(), docId: z.string().uuid().nullable(), changedAt: z.string().datetime({ offset: true }) });
export type RecentItem = z.infer<typeof RecentItem>;
export const RecentResponse = z.object({ items: z.array(RecentItem) });
export type RecentResponse = z.infer<typeof RecentResponse>;

/** GET /api/brain/items/:id, and what apply and undo return (null when undo took a new note away again). */
export const BrainNoteResponse = z.object({ note: BrainNote.nullable() });
export type BrainNoteResponse = z.infer<typeof BrainNoteResponse>;

/** GET /api/brain/items/:id/links: where a note's links go, and what links to it. */
export const BrainLinksResponse = z.object({ links: z.array(BrainLink), backlinks: z.array(BrainBacklink) });
export type BrainLinksResponse = z.infer<typeof BrainLinksResponse>;

/** GET /api/brain/suggest?project=me|<id>&prefix=: notes to offer after `[[`. */
export const BrainSuggestResponse = z.object({ suggestions: z.array(BrainSuggestion) });
export type BrainSuggestResponse = z.infer<typeof BrainSuggestResponse>;

/** POST /api/brain/proposals. `apply` makes it in one step, for a person's own edit; an agent's waits. */
export const ProposeRequest = z.object({
  project: BrainScope,
  path: z.string().min(1).max(300),
  text: z.string().max(NOTE_MAX_CHARS),
  apply: z.boolean().optional(),
});
export type ProposeRequest = z.infer<typeof ProposeRequest>;
export const ProposeResponse = z.object({ proposal: BrainProposal, note: BrainNote.nullable() });
export type ProposeResponse = z.infer<typeof ProposeResponse>;

/** POST /api/brain/items/:id/rename: a waiting proposal that moves the note, with every link to it (ProposeResponse back). */
export const RenameRequest = z.object({ path: z.string().min(1).max(300) });

/** POST /api/brain/context: scoped context with citations (ContextAnswer back). */
export const BrainContextRequest = z.object({ project: BrainScope, question: z.string().min(1).max(4000) });
export type BrainContextRequest = z.infer<typeof BrainContextRequest>;

/** POST /api/brain/stale: which of these citations no longer match their item (TS24), in the same order. */
export const StaleRequest = z.object({ citations: z.array(Citation).max(50) });
export const StaleResponse = z.object({ stale: z.array(z.boolean()) });
export type StaleResponse = z.infer<typeof StaleResponse>;
