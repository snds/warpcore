import { BrainError, ContextAnswer, type BrainCheck } from "@warpcore/contracts";

const fail = (message: string): never => {
  throw new Error(`brain contract: ${message}`);
};

/**
 * The checks a read-only "your own" brain passes (T2.5, D20). It can't be seeded, so they read the person's own notes
 * as they are: at least one note, ids that hold still and resolve back, answers in scope, and changes refused.
 */
export const READ_ONLY_CHECKS: BrainCheck[] = [
  {
    name: "lists the person's own notes, each named the same way every time and resolving back to itself",
    async run(make) {
      const brain = await make();
      const notes = await brain.notes(null);
      if (notes.length === 0) fail("no notes to check: put at least one note in the person's own folder");
      for (const note of notes.slice(0, 20)) {
        if (note.projectId !== null) fail("the person's own notes held a project's");
        if ((await brain.nameItem(null, note.path)) !== note.itemId) fail(`${note.path} has two ids`);
        const back = await brain.resolve(note.itemId);
        if (!back || back.path !== note.path || back.hash !== note.hash) fail(`${note.path} didn't resolve back to itself`);
      }
    },
  },
  {
    name: "answers from the person's own notes only, with lines and an as-of time",
    async run(make) {
      const brain = await make();
      const [note] = await brain.notes(null);
      const word = note?.text.match(/[A-Za-z]{5,}/)?.[0] ?? fail("no note with a word to ask about");
      const answer = ContextAnswer.parse(await brain.context({ question: word, projectId: null }));
      if (answer.sources.length === 0) fail(`asking about "${word}" got no source`);
      for (const s of answer.sources) {
        if (s.projectId !== null) fail("a source came from outside the scope");
        if (s.lines.to < s.lines.from) fail("a citation's lines run backwards");
      }
    },
  },
  {
    name: "refuses a change plainly",
    async run(make) {
      const brain = await make();
      const outcome = await brain.propose({ projectId: null, path: "brain-check.md", after: "x" }).then(() => "proposed", (err: unknown) => err);
      if (!(outcome instanceof BrainError && outcome.code === "read_only")) fail("a read-only brain took a proposal");
    },
  },
];
