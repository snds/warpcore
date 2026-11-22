import { z } from "zod";

/**
 * One brain interface (T2.2; D15, D16, D18). Warpcore asks the brain for context, project notes and memory, and
 * the brain names every item it holds. Three providers sit behind it: Warpcore's own lightweight workspace (Synapse's
 * blank workspace), Synapse, and the person's own system. Each passes BRAIN_CONTRACT, so Warpcore never needs to
 * know which one is answering.
 */

/** A stable id the brain gives an item (a note, a rule, a decision): the same item always has the same id (D16). */
export const BrainItemId = z.string().min(1).max(200);
export type BrainItemId = z.infer<typeof BrainItemId>;

export const BrainItemKind = z.enum(["note", "memory", "decision", "rule", "skill", "baton"]);
export type BrainItemKind = z.infer<typeof BrainItemKind>;

/** One cited stretch of an item: where it is, its text, and a hash of the item as it was read. */
export const Citation = z.object({
  itemId: BrainItemId,
  /** The project it belongs to, or null for the person's own memory outside any project. */
  projectId: z.string().nullable(),
  path: z.string(),
  lines: z.object({ from: z.number().int().positive(), to: z.number().int().positive() }),
  text: z.string(),
  /** The item's content hash when it was read, so a later change can be seen (TS24). */
  hash: z.string(),
});
export type Citation = z.infer<typeof Citation>;

/** A context answer: sources with their lines, and when they were read (TS24: every answer says "as of"). */
export const ContextAnswer = z.object({ sources: z.array(Citation), asOf: z.string().datetime() });
export type ContextAnswer = z.infer<typeof ContextAnswer>;

/** What to look in: one project, a set of items, or the person's whole workspace (null). */
export type ContextRequest = { question: string; projectId: string | null; items?: BrainItemId[]; limit?: number };

export type BrainNote = { itemId: BrainItemId; projectId: string | null; kind: BrainItemKind; path: string; text: string; version: number; hash: string };

/** A proposed change to an item, or a new one. Nothing changes until it's applied, and an applied one can be undone. */
export type BrainProposal = { id: string; itemId: BrainItemId | null; projectId: string | null; path: string; before: string | null; after: string; diff: string };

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
  propose(change: { projectId: string | null; path: string; after: string }): Promise<BrainProposal>;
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
];
