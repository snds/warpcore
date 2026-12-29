import { z } from "zod";

/**
 * Integrations: repositories a person added so agents can use what's in them (integrations canvas, approved
 * 2026-12-27). The sources engine keeps them in the workspace; these are its own answers, so the names are its names.
 * Import it as `@warpcore/contracts/integrations`, so the first page doesn't carry it.
 */

export const PartKind = z.enum(["skill", "agent", "command", "rule", "docs", "examples", "tool", "package", "connection", "hook"]);
export type PartKind = z.infer<typeof PartKind>;

/** What using a part does, from least to most. */
export const PartGroup = z.enum(["reads", "changes", "runs", "sends"]);
export type PartGroup = z.infer<typeof PartGroup>;

export const PartRule = z.enum(["always", "ask-first", "never"]);
export type PartRule = z.infer<typeof PartRule>;

export const ReviewWhen = z.enum(["off", "once-per-project", "once-per-chat"]);
export type ReviewWhen = z.infer<typeof ReviewWhen>;

/** Every project, none, or the ones picked by id. */
export const OnInProjects = z.union([z.enum(["all", "none"]), z.array(z.string().min(1).max(200)).max(500)]);
export type OnInProjects = z.infer<typeof OnInProjects>;

const Point = z.object({ licence: z.string().optional(), version: z.string().optional(), commit: z.string().optional() });

/**
 * How a change is answered: take the new version, keep this one as a local fork, stop using it but keep its copy, or
 * delete its copy (Sean, 2026-12-27). `off` leaves a new part off.
 */
export const PartChoice = z.enum(["take", "keep", "quarantine", "remove", "off"]);
export type PartChoice = z.infer<typeof PartChoice>;

export const PartChange = z.object({
  part: z.string(),
  name: z.string(),
  kind: PartKind,
  what: z.enum(["changed", "new", "gone"]),
  now: Point.optional(),
  to: Point.optional(),
  /** Why it waits for the person; none when it updates without asking. */
  decide: z.enum(["licence", "gone"]).optional(),
  can: z.array(PartChoice),
});
export type PartChange = z.infer<typeof PartChange>;

/** Why a part starts left out, and where it was seen. `can` is whether the person may add it anyway, and `lock` whether only as a locked copy. */
export const PartFlag = z.object({ why: z.enum(["hidden", "security"]), seen: z.array(z.string()).default([]), can: z.boolean(), lock: z.boolean().default(false) });
export type PartFlag = z.infer<typeof PartFlag>;
/** Clear risk needs proof in its files or a published report; worth a look has none. */
export const PartRating = z.enum(["no-concern", "worth-a-look", "clear-risk"]);
export type PartRating = z.infer<typeof PartRating>;
/** One reason for a rating, with its proof. `what` is open, so a newer engine's reason still shows. */
export const PartReason = z.object({
  rating: PartRating,
  what: z.string(),
  file: z.string(),
  lines: z.array(z.object({ line: z.number(), text: z.string(), hit: z.boolean() })).default([]),
  bytes: z.number().optional(),
  report: z.string().startsWith("https://").optional(),
});
export type PartReason = z.infer<typeof PartReason>;

export const IntegrationPart = z.object({
  id: z.string(),
  kind: PartKind,
  name: z.string(),
  on: z.boolean(),
  group: PartGroup,
  /** Its own rule, when it isn't its group's. */
  permission: PartRule.optional(),
  /** What it may do now: never while it's paused. */
  allowed: PartRule,
  /** Its licence changed, and the person hasn't answered. */
  paused: z.boolean(),
  /** The person took it out of use, on every device. */
  held: z.enum(["quarantined", "removed"]).nullish(),
  /** The day the person kept this version: a local fork. */
  kept: z.string().optional(),
  licence: z.string(),
  version: z.string().optional(),
  /** Where a hosted connection answers; none for one that runs on the device. */
  url: z.string().nullish(),
  /** Copied into the workspace, or read from its source; none for a part that's only pinned. */
  mode: z.enum(["copy", "link"]).nullish(),
  /** The source it's in, and the commit it was read at. */
  source: z.string().optional(),
  commit: z.string().nullish(),
  /** A clear risk the person added: `locked` until they unlock it. Then only a chat with limits may read it. */
  lock: z.enum(["locked", "unlocked"]).optional(),
  /** Why it is a clear risk, with the lines. */
  reasons: z.array(PartReason).default([]),
  /** `changed`: a locked copy that isn't what was added, so nothing uses it. Open, so a newer engine's word still reads. */
  copy: z.string().nullish(),
});
export type IntegrationPart = z.infer<typeof IntegrationPart>;

const Proof = z.object({ line: z.number(), text: z.string(), hit: z.boolean() });
/** What the helper compared: what a part says it does, and where it says so. */
const Says = z.object({ text: z.string(), at: z.object({ file: z.string(), line: z.number() }).optional() });
/**
 * Something a part does that it doesn't say (Safer sources, 2026-12-28). `what` is the kind of thing it reaches for, and
 * is open, so a newer engine's still shows. The helper can point one out; it never clears anything.
 */
/** Who compares what a part says with what it does: the helper on this computer, Claude, or nobody. */
export const SourceChecker = z.enum(["helper", "claude", "nobody"]);
export type SourceChecker = z.infer<typeof SourceChecker>;
export const CheckerRequest = z.object({ by: SourceChecker }).strict();
/** Settings › Integrations › Safety. */
export const SourceSafety = z.object({ by: SourceChecker, /** `missing`: this computer can't have one. */ helper: z.enum(["on", "off", "missing"]), /** Whether Claude is connected. */ claude: z.boolean() });
export type SourceSafety = z.infer<typeof SourceSafety>;

/** `by`: left out for the helper. */
export const Noticed = z.object({ by: z.literal("claude").optional(), part: z.string(), what: z.string(), says: Says.nullable(), file: z.string(), lines: z.array(Proof).default([]) });
export type Noticed = z.infer<typeof Noticed>;
/**
 * Where a source is with the helper's check. `getting`: the helper is still downloading. `stuck`: its download can't
 * go on. `failed`: the source couldn't be read. `none`: nothing checks here, so there's nothing to say.
 */
export const SourceCheck = z.object({
  state: z.enum(["waiting", "now", "done", "getting", "stuck", "failed", "none"]),
  /** How many sources go before it. */
  ahead: z.number().int().default(0),
  /** How far the helper's download is, 0 to 1. */
  got: z.number().nullable().default(null),
  /** Who does it here. */
  by: SourceChecker.default("helper"),
  noticed: z.array(Noticed).default([]),
});
export type SourceCheck = z.infer<typeof SourceCheck>;

/** Something to know about a part that's in use: a reason for its rating, or what the helper noticed. */
export const Issue = z.object({
  id: z.string(),
  /** Who noticed it, when it was Claude. */
  by: z.literal("claude").optional(),
  part: z.string(),
  name: z.string(),
  rating: z.enum(["worth-a-look", "clear-risk"]),
  what: z.string(),
  file: z.string(),
  lines: z.array(Proof).default([]),
  bytes: z.number().optional(),
  report: z.string().startsWith("https://").optional(),
  /** Set when the helper noticed it. Null when it needed no comparing. */
  says: Says.nullish(),
  /** The person said not to show it again. It comes back when a new version changes its part. */
  hidden: z.boolean(),
});
export type Issue = z.infer<typeof Issue>;

export const Integration = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  added: z.string(),
  on: z.boolean(),
  projects: OnInProjects,
  chats: z.boolean(),
  review: ReviewWhen,
  permissions: z.object({ reads: PartRule, changes: PartRule, runs: PartRule, sends: PartRule }),
  parts: z.array(IntegrationPart),
  /** The words that bring it in. */
  phrases: z.array(z.object({ text: z.string() })).default([]),
  location: z.string().nullish(),
  update: z.object({ checked: z.string().nullish(), commit: z.string().nullish(), changes: z.array(PartChange), failed: z.string().nullish() }).optional(),
  issues: z.array(Issue).default([]),
  check: SourceCheck.optional(),
});
export type Integration = z.infer<typeof Integration>;

/** `available` is false when this server has no sources engine. */
export const IntegrationsResponse = z.object({ available: z.boolean(), integrations: z.array(Integration) });
export type IntegrationsResponse = z.infer<typeof IntegrationsResponse>;

export const ListingKind = z.enum(["skill", "tool", "connection", "package"]);
export type ListingKind = z.infer<typeof ListingKind>;

export const ListingFrom = z.enum(["github", "npm", "mcp-registry", "marketplace"]);
export type ListingFrom = z.infer<typeof ListingFrom>;

const Failed = z.object({ why: z.enum(["busy", "unreached", "broken"]), again: z.string() });

/** One version of a repository: its commit, and what its maker calls it. */
export const SourcePin = z.object({ commit: z.string(), version: z.string().optional() });
export type SourcePin = z.infer<typeof SourcePin>;

export const Listing = z.object({
  id: z.string(),
  name: z.string(),
  location: z.string(),
  description: z.string().optional(),
  kinds: z.array(ListingKind),
  from: z.array(ListingFrom),
  topics: z.array(z.string()).default([]),
  stars: z.number().optional(),
  downloads: z.number().optional(),
  created: z.string().optional(),
  licence: z.string().optional(),
  added: z.boolean(),
  /** The version the person approved; null when they haven't. Left out by an engine that doesn't know approvals. */
  approved: SourcePin.nullish(),
  /** Why it isn't suggested; only a search returns one that isn't. */
  out: z.union([z.enum(["unread", "nothing-usable", "left-alone"]), z.object({ "looks-like": z.string() })]).optional(),
});
export type Listing = z.infer<typeof Listing>;

export const GalleryResponse = z.object({
  listings: z.array(Listing),
  sources: z.array(z.object({ id: ListingFrom, updated: z.string().nullable(), failed: Failed.nullish() })),
  updated: z.string().nullable(),
  /** A day old, or never asked: refresh it without being told to. */
  stale: z.boolean(),
  search_failed: Failed.nullish(),
});
export type GalleryResponse = z.infer<typeof GalleryResponse>;

export const LookCheck = z.object({
  id: z.enum(["usable", "maker", "alive", "licence", "complete", "works-here", "hidden", "security", "runs-by-itself", "account", "tracking"]),
  state: z.enum(["ok", "warn", "stop", "unknown"]),
  seen: z.array(z.string()).default([]),
});
export type LookCheck = z.infer<typeof LookCheck>;

/** Words that bring an integration in, from its own files. A weak one is too common to be a clear sign. */
export const Phrase = z.object({ text: z.string(), parts: z.array(z.string()).default([]), strength: z.enum(["strong", "weak"]) });
export type Phrase = z.infer<typeof Phrase>;

/** The yes for a flagged part, in `consent`. */
export const anyway = (part: string) => `${part}/anyway`;
/** The yes that adds a clear risk, as a copy nothing can change. */
export const lockedCopy = (part: string) => `${part}/locked`;

export const Look = z.object({
  location: z.string(),
  commit: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  licence: z.string(),
  parts: z.array(z.object({ id: z.string(), kind: PartKind, group: PartGroup, name: z.string(), description: z.string().optional(), licence: z.string(), from: z.string().optional(), rating: PartRating.optional(), reasons: z.array(PartReason).default([]), flag: PartFlag.optional() })),
  checks: z.array(LookCheck),
  phrases: z.array(Phrase).default([]),
});
export type Look = z.infer<typeof Look>;

/** A script, hook, or server inside a part, waiting for the person's yes. */
export const PartAsk = z.object({ id: z.string(), part: z.string(), tool: z.object({ name: z.string().optional() }).loose() });
export type PartAsk = z.infer<typeof PartAsk>;

/** A change that was made, and what undoes it. `asks` says what needs a yes first: then nothing changed. */
export const IntegrationChanged = z.object({ undo: z.string().nullable(), asks: z.array(PartAsk), kept: z.array(z.string()), /** Lessons the helper keeps from what was added. */ learned: z.array(z.string()).optional() });
export type IntegrationChanged = z.infer<typeof IntegrationChanged>;

/** An address on the internet over https. A server never reads its own files for whoever asks. */
const Location = z
  .string()
  .trim()
  .max(2048)
  .regex(/^https:\/\/[^\s/@?#]+\/[^\s?#]+$/, "must be an https link to a repository");
const Commit = z.string().max(100);
const Id = z.string().min(1).max(200);
/** The most parts one repository can bring. The biggest seen has 566, and a phrase for nearly each. */
const MOST = 2_000;

/** A whole commit, never a branch: what was approved can't move. */
const Whole = z.string().regex(/^([0-9a-f]{40}|[0-9a-f]{64})$/);
/** `commit` looks at that version; without it, the newest. */
export const LookRequest = z.object({ location: Location, commit: Whole.optional() }).strict();
export const AddIntegrationRequest = z.object({ location: Location, commit: Commit.optional(), /** Stays at `commit` until a newer version is approved. */ approved: z.boolean().optional(), parts: z.array(Id).max(MOST).optional(), consent: z.array(z.string().max(500)).max(MOST).optional(), phrases: z.array(z.object({ text: z.string().min(1).max(200), parts: z.array(Id).max(MOST) }).strict()).max(MOST).optional() }).strict();
/** Asks how the helper's check of a source is going. `first` moves it to the front. */
export const SourceCheckRequest = z.object({ location: Location, commit: z.string().regex(/^[0-9a-f]{7,64}$/).optional(), first: z.boolean().default(false) }).strict();
export const IssuesRequest = z.object({ ids: z.array(z.string().regex(/^[0-9a-f]{16}$/)).min(1).max(MOST), hidden: z.boolean() }).strict();
export type AddIntegrationRequest = z.infer<typeof AddIntegrationRequest>;
export const IntegrationSettings = z
  .object({
    on: z.boolean(),
    projects: OnInProjects,
    chats: z.boolean(),
    review: ReviewWhen,
    permissions: z.object({ reads: PartRule, changes: PartRule, runs: PartRule, sends: PartRule }).partial().strict(),
    parts: z.record(Id, z.object({ on: z.boolean(), permission: PartRule.nullable() }).partial().strict()),
  })
  .partial()
  .strict();
export type IntegrationSettings = z.infer<typeof IntegrationSettings>;
export const UpdateIntegrationRequest = z.object({ commit: Commit.optional(), choices: z.record(Id, PartChoice).optional(), consent: z.array(z.string().max(500)).max(MOST).optional() }).strict();
/** Take parts out of use, or bring them back with null. */
export const HoldPartsRequest = z.object({ parts: z.record(Id, z.enum(["quarantined", "removed"]).nullable()) }).strict();

/** The part a locked copy is of, to unlock it or to get a clean one. */
export const LockedPartRequest = z.object({ part: Id }).strict();

/** One version the nightly scan read, waiting for the person's approval. */
export const WaitingSource = z.object({
  id: z.string(),
  name: z.string(),
  location: z.string(),
  description: z.string().optional(),
  licence: z.string().optional(),
  commit: z.string(),
  version: z.string().optional(),
  parts: z.array(z.object({ id: z.string(), kind: PartKind, group: PartGroup, name: z.string(), rating: PartRating, reasons: z.array(PartReason).default([]) })),
  /** What changed since the approved version, when there is one. */
  changes: z.array(z.object({ name: z.string(), kind: PartKind, group: PartGroup, what: z.enum(["changed", "new", "gone"]) })).default([]),
  approved: SourcePin.nullish(),
  /** Whether this workspace has it as an integration, so approving also updates it. */
  used: z.boolean(),
});
export type WaitingSource = z.infer<typeof WaitingSource>;

/** `available` is false when the sources engine is too old to scan. */
export const ApprovalsResponse = z.object({ available: z.boolean(), waiting: z.array(WaitingSource), scanned: z.string().nullable(), scanning: z.boolean() });
export type ApprovalsResponse = z.infer<typeof ApprovalsResponse>;
export const ApproveRequest = z.object({ id: Id, commit: Whole, skip: z.boolean().optional() }).strict();
export type ApproveRequest = z.infer<typeof ApproveRequest>;
/** `undo` takes the approval back; none once it also updated an integration. */
export const Approved = z.object({ undo: z.string().nullable(), updated: z.boolean() });
export type Approved = z.infer<typeof Approved>;
