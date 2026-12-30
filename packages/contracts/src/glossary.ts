/**
 * The words people see (T0.3; teardown design-and-journeys A.1, K23). Screens use the term; the
 * meaning is what a hover or help line says; `behind` is what the system does, shown only behind
 * Details. `newcomer` is the word for someone new to agents (persona P1), where it differs.
 *
 * Rule for every screen: a person never has to decide about a mechanism (which engine, server,
 * claim or model). The system decides, shows the choice as a small chip, and puts the control
 * behind Details. `scripts/lint-words.mjs` keeps MECHANISM_WORDS out of on-screen text.
 */
export type GlossaryEntry = { term: string; meaning: string; behind: string; newcomer?: string };

export const GLOSSARY: readonly GlossaryEntry[] = [
  { term: "Project", meaning: "The place for one goal. Everything about it lives here.", behind: "A project row with its own folder in your Projects folder (D17), its repos, rules and notes" },
  { term: "Project chat", meaning: "Talk to the project. It answers, or starts tasks.", behind: "The project's coordinator conversation, with its own tools" },
  { term: "Conversation", meaning: "A chat that belongs to no project. Named for you, kept, findable.", behind: "A thread of kind conversation with no project, given a title by the model unless you name it" },
  { term: "Ask", meaning: "The quick way to start a conversation, from anywhere.", behind: "The hotkey, the phone's first tab, or another app opening a new conversation" },
  { term: "Continue in project", meaning: "This looks like work for one of your projects. Take it there?", behind: "A match against your projects, a handoff packet to the project chat, and the conversation archived with a link" },
  { term: "Task", meaning: "One thing to get done.", behind: "A task record, mirrored to a Linear issue" },
  { term: "Worker", meaning: "The helper doing a task.", behind: "An engine (Claude Code, Codex…) running in a sandbox, a worktree or a local folder", newcomer: "Helper" },
  { term: "Split the work", meaning: "Do a task with several workers at once.", behind: "A parent run with child runs, a claim for each, and a progress checklist" },
  { term: "In use by", meaning: "Another worker is changing this part right now.", behind: "A claim on files, a branch or a context item, and the rule for who waits" },
  { term: "Continue elsewhere", meaning: "Keep going on another computer or helper.", behind: "A handoff: a checkpoint written to the notes, and a new session from it" },
  { term: "What the project knows", meaning: "The project's memory, readable and fixable.", behind: "The project's notes, asks and decisions, written through the brain's proposals" },
  { term: "Computers", meaning: "This Mac, the PC, the home server.", behind: "Devices, their coordinators, servers and model lanes" },
  { term: "Needs you", meaning: "It needs your answer or OK.", behind: "A question, an approval, or a start that failed" },
  { term: "Working", meaning: "It's running.", behind: "Queued or running" },
  { term: "Waiting", meaning: "It's waiting on something that isn't you.", behind: "Held by a claim, a linked project, a computer asleep, or paused" },
  { term: "To review", meaning: "There's a result or a pull request to look at.", behind: "A finished answer, a review, or an open pull request" },
  { term: "Finishing", meaning: "It's approved, and its changes are being added.", behind: "An approved pull request or the merge queue" },
  { term: "Quiet", meaning: "Nothing happening, nothing needed.", behind: "Idle, a draft, or snoozed" },
  { term: "Done", meaning: "Finished and put away, still findable.", behind: "Resolved and archived" },
  { term: "Linked project", meaning: "Another project this one works with.", behind: "A typed project link, and requests and deliveries between the two" },
  { term: "Factory", meaning: "Steps a project repeats, the same way every time.", behind: "Kept steps, each a thread with its expert or a stop for the person, and a record of what each was given and made" },
  { term: "Plugins", meaning: "Things you add to Warpcore.", behind: "Plugin packages with manifests, pins and grants", newcomer: "Connections" },
];

/**
 * System words that never appear in on-screen text: the system's own names for the mechanisms
 * behind the terms above. "Thread" is left out on purpose: a comment thread is the reader's own word.
 * Behind Details (`data-details`), they're allowed.
 */
export const MECHANISM_WORDS = [
  "coordinator",
  "session",
  "swarm",
  "claim",
  "lease",
  "engine",
  "baton",
  "harness",
  "load set",
  "fan-out",
  "subagent",
  "worktree",
  "checkpoint",
  "elicitation",
] as const;

/** The term for a reader, by persona: P1 (newcomer) gets the plainer word where there is one. */
export const termFor = (term: string, persona: "newcomer" | "practitioner" | "expert" = "practitioner"): string => {
  const entry = GLOSSARY.find((e) => e.term === term);
  if (!entry) throw new Error(`"${term}" isn't in the glossary`);
  return persona === "newcomer" && entry.newcomer ? entry.newcomer : entry.term;
};
