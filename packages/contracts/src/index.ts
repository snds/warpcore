import { z } from "zod";
import { AddedTool, ChatIntegration } from "./chat-integration";
import { MessageSource } from "./citation";
import { SessionKind } from "./projects";
import { Spend } from "./spend";
import { TaskRepo } from "./tasks";
import { Question } from "./question-shape";

/** GET /api/health — liveness only; says nothing about the caller. */
export const HealthResponse = z.object({
  status: z.literal("ok"),
  service: z.literal("warpcore-api"),
  version: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

/**
 * The viewer, as Cloudflare Access proved them. The API builds this from a verified
 * Access token, never from anything the browser sends on its own.
 */
export const Identity = z.object({
  email: z.string().email(),
  /** Access's stable subject id for this person. */
  sub: z.string().min(1),
});
export type Identity = z.infer<typeof Identity>;

/**
 * What a person says about themselves (Settings, Profile): the name the app calls them by, and their photo as a
 * small data URL the app made (256 px, under 200 KB). Either may be missing; the address stands in for both.
 */
export const Profile = z.object({
  name: z.string().trim().max(80).optional(),
  image: z
    .string()
    .max(200_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
    .optional(),
});
export type Profile = z.infer<typeof Profile>;

/** GET /api/me */
export const MeResponse = z.object({
  identity: Identity,
  profile: Profile.optional(),
  /** In the desktop app: the address the person signed in to their own server with. */
  signedInAs: z.string().optional(),
});
export type MeResponse = z.infer<typeof MeResponse>;

/** Every error the API returns has this shape, so the app can show one kind of message. */
export const ApiError = z.object({
  error: z.object({
    code: z.enum(["unauthenticated", "forbidden", "not_found", "invalid_request", "conflict", "gateway_unavailable", "key_rejected", "provider_unreachable", "internal"]),
    message: z.string(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

/** Postgres can't store a NUL character in text, so it never gets that far. */
export const storableText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((v) => !v.includes("\u0000"), "contains a NUL character");

export const Partition = z.enum(["personal", "work"]);
export type Partition = z.infer<typeof Partition>;

/** A conversation. `lastSeq` is the number of its newest message. */
export const Session = z.object({
  id: z.string().uuid(),
  title: z.string().nullable(),
  projectTag: z.string().nullable(),
  /** The project it's in, or null for a conversation in no project (D17). */
  projectId: z.string().uuid().nullable().default(null),
  kind: SessionKind.default("conversation"),
  /** T1.6: the project chat it continued in, once moved; it's archived, with this link back. */
  movedToId: z.string().uuid().nullable().default(null),
  /** Who named it: a person (never renamed after), Warpcore, or nobody yet. */
  namedBy: z.enum(["person", "auto"]).nullable().default(null),
  partition: Partition,
  lastSeq: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  pinnedAt: z.string().datetime().nullable().default(null),
  archivedAt: z.string().datetime().nullable().default(null),
  /** The budget picked for this chat, or null for the first that covers it. */
  budgetId: z.string().uuid().nullable().optional(),
  /** The expert in charge of it (experts.ts). Null: nobody in particular. */
  expert: z.string().nullable().optional(),
  /** Only the list reports this: a reply under way, or a person's turn left with no answer. */
  replyState: z.enum(["running", "failed"]).nullable().default(null),
  /** One of its tasks waits on a person, with a question or changes to review. Server state, so it's the same on every device. */
  needsYou: z.boolean().default(false),
  /** Only the list reports this: its newest message is an ask form still waiting for the person's answers (audit G4). */
  asking: z.boolean().optional(),
  /** Only the list reports this: the question its newest message asks, to answer from anywhere. */
  question: Question.extend({ callId: z.string() }).nullable().optional(),
  /** Only the list reports this: what it would ask another project, waiting for the person's OK. */
  permit: z.object({ askId: z.string().uuid(), project: z.string(), words: z.string() }).nullable().optional(),
  /** Only the list reports this: a shared goal waiting for the person to start it, or to let one more part (`part`) join. */
  goalAsk: z.object({ goalId: z.string().uuid(), title: z.string(), part: z.object({ id: z.string().uuid(), project: z.string(), words: z.string() }).nullable() }).nullable().optional(),
  /** Only the list reports this: a factory waiting for the person to keep it (`run` is null), or a step of a run that's theirs. */
  factoryAsk: z
    .object({
      id: z.string().uuid(),
      factory: z.string(),
      /** `found`: what the Checker sent back once too often. Null on a step of the person's own. */
      run: z.object({ id: z.string().uuid(), step: z.string().uuid(), title: z.string(), subject: z.string(), choices: z.array(z.string()), found: z.string().nullable() }).nullable(),
    })
    .nullable()
    .optional(),
  /** Only the list reports this: the projects it waits on for an answer. */
  waitingFor: z.array(z.string()).optional(),
  /** Only the list reports these: an agent is at work on what was asked in it, and how what its project's chat asked of it last stands. */
  working: z.boolean().optional(),
  ask: z.enum(["working", "needs_you", "done", "failed", "stopped"]).nullable().optional(),
  /** pi-desktop's agent checklist: the plan this chat's model keeps (its `update_checklist` tool). Null when none. */
  checklist: z.array(z.object({ text: z.string(), done: z.boolean() })).nullable().optional(),
  /** The integrations its replies have used. */
  integrations: z.array(ChatIntegration).nullable().optional(),
  /** Tools and skills it has besides its project's. */
  added: z.array(AddedTool).optional(),
  /** Brought in from another app (import canvas, decision 2): where it came from and where it opens there. Resumable here. */
  imported: z.object({ source: z.enum(["claude", "claude-code", "codex"]), url: z.string().nullable() }).nullable().optional(),
  /** It carries a resume brief, which its replies read first (decision 20). */
  hasBrief: z.boolean().optional(),
  /** The repo and branch its messages are about. With one, an agent works on what's asked, in a copy of it. */
  repo: TaskRepo.nullable().default(null),
});
export type Session = z.infer<typeof Session>;

/** POST /api/sessions. A session's partition is set here and never changes. */
export const CreateSessionRequest = z.object({
  title: storableText(200).optional(),
  projectTag: storableText(100).optional(),
  partition: Partition.default("personal"),
  repo: TaskRepo.optional(),
});
export type CreateSessionRequest = z.infer<typeof CreateSessionRequest>;

/** A conversation that matched, and the message text that did, if it wasn't only the title. */
export const SearchResult = z.object({
  session: Session,
  snippet: z.string().nullable(),
});
export type SearchResult = z.infer<typeof SearchResult>;

/** The words of a search, split the way the stored text is: punctuation separates them, so `tsx` finds `shell.tsx`. */
export const searchWords = (text: string): string[] => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 8);

/** Runs on the desktop, so it can't reach a cloud account. The gateway names these models by the program that runs them. */
export const isLocalModel = (model: string) => model.startsWith("ollama") || model.startsWith("lmstudio/");

/** Whether a job group can answer without leaving the computer: its first model is there, or one after it is. */
export const staysHere = (alias: { model: string; local?: string | undefined }) => alias.local !== undefined || isLocalModel(alias.model);

/** A canvas is shared work, which models will read and edit (W3). A note is yours, and a model sees it only if you attach it. */
export const DocKind = z.enum(["canvas", "note"]);
export type DocKind = z.infer<typeof DocKind>;

/** A canvas or a note, without its content, which moves over the sync connection. */
export const Doc = z.object({
  id: z.string().uuid(),
  /** The conversation it belongs to, or null: it was made on its own, or that chat was deleted and the doc stayed (D17). */
  sessionId: z.string().uuid().nullable(),
  projectId: z.string().uuid().nullable().default(null),
  kind: DocKind.default("canvas"),
  title: z.string(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Doc = z.infer<typeof Doc>;

/** One row of the Library: a doc, where it lives, and what matched if it was a search. */
export const LibraryItem = Doc.extend({
  sessionTitle: z.string().nullable(),
  snippet: z.string().nullable(),
});
export type LibraryItem = z.infer<typeof LibraryItem>;

/** GET /api/docs/:id: one doc, with where it lives (Warpcore 13). The same access as the list: the owner's only. */
export const DocResponse = z.object({ doc: LibraryItem });
export type DocResponse = z.infer<typeof DocResponse>;

/** One saved sitting of a doc: what it said after it (SCR-doc, "See what changed"). */
export const DocChange = z.object({ savedAt: z.string().datetime(), text: z.string() });
export type DocChange = z.infer<typeof DocChange>;

/** GET /api/docs/:id/changes: newest first, at most DOC_CHANGES. The oldest one is where the record starts. */
export const DOC_CHANGES = 20;
export const DocChangesResponse = z.object({ changes: z.array(DocChange) });
export type DocChangesResponse = z.infer<typeof DocChangesResponse>;

/** GET /api/docs */
export const LibraryQuery = z.object({
  q: storableText(200).optional(),
  kind: DocKind.optional(),
  /** G6: the next 100, older than the last one shown. */
  before: z.string().datetime({ offset: true }).optional(),
});

/**
 * G6: an HTML page a chat's reply made, as the Library lists it. It opens beside its chat at
 * `/c/<sessionId>?beside=page:<seq>.<n>`; `n` counts the reply's html blocks from 1.
 */
export const LibraryPage = z.object({
  sessionId: z.string(),
  sessionTitle: z.string().nullable(),
  projectId: z.string().nullable(),
  seq: z.number().int(),
  n: z.number().int(),
  title: z.string(),
  lines: z.number().int(),
  createdAt: z.string(),
});
export type LibraryPage = z.infer<typeof LibraryPage>;

/** GET /api/connectors (audit G1): a server connector and how its sign-in stands. */
export const ConnectorView = z.object({
  id: z.string(),
  name: z.string(),
  usedBy: z.string(),
  state: z.enum(["connected", "expiring", "needs_signin", "unknown"]),
  expiresAt: z.string().nullable(),
  daysLeft: z.number().int().nullable(),
  /** G3: whose sign-in it is: Warpcore's own, or shared with Synapse. Null when there's none yet. */
  source: z.enum(["warpcore", "synapse"]).nullable().default(null),
  /** G3: whether this viewer may connect or disconnect it here (owners, on a server that can keep a secret). */
  canConnect: z.boolean().default(false),
  /** Whether Linear's own sign-in page can do it, with nothing to type. */
  canSignIn: z.boolean().default(false),
  /** Whether anything here relies on it. False on a new install: no sign-in then is nothing to warn about. */
  inUse: z.boolean().optional(),
});
export type ConnectorView = z.infer<typeof ConnectorView>;
/** G4: the other app, found or not. `where` is null when it isn't set up or found. */
export const ConnectedApp = z.object({ id: z.literal("synapse"), name: z.string(), where: z.enum(["this-computer", "another-computer"]).nullable() });
export type ConnectedApp = z.infer<typeof ConnectedApp>;
export const ConnectorsResponse = z.object({ connectors: z.array(ConnectorView), apps: z.array(ConnectedApp).default([]), /** The server has a GitHub token, so tasks can read repos and open pull requests. */ github: z.boolean().default(false) });
/**
 * GET /api/workspace/glance (Synapse tray design G13, D3): with Synapse too, Warpcore's phone app is the one phone app,
 * and its Workspace section shows this. Synapse sends words and counts only, never a title, file name or path.
 */
export const GlanceRow = z.object({
  tone: z.enum(["urgent", "review", "quiet"]),
  kind: z.string(),
  title: z.string(),
  detail: z.string(),
  count: z.number().int().optional(),
  endsAt: z.number().int().optional(),
  /** Where Synapse opens at it: an `sy-app://` link, and nothing else. Without one, Synapse's upkeep. */
  link: z.string().startsWith("sy-app://").max(500).optional(),
});
export type GlanceRow = z.infer<typeof GlanceRow>;
export const WorkspaceGlance = z.object({
  app: z.string(),
  workspace: z.string(),
  locked: z.boolean(),
  state: z.object({ dot: z.enum(["urgent", "review"]).nullable(), words: z.string() }),
  forYou: z.array(GlanceRow),
  handled: z.number().int(),
  devices: z.array(z.object({ name: z.string(), phone: z.boolean(), this: z.boolean() })),
});
export type WorkspaceGlance = z.infer<typeof WorkspaceGlance>;
/** Null when Synapse isn't set up for this server, or didn't answer. */
export const WorkspaceGlanceResponse = z.object({ glance: WorkspaceGlance.nullable() });
export type WorkspaceGlanceResponse = z.infer<typeof WorkspaceGlanceResponse>;
/** POST /api/connectors/linear (G3): a Linear OAuth app's client id and secret, and the team its tasks go to. */
/** GET /api/connectors/linear/sign-in: how the sign-in on Linear's own page is going. */
export const LinearSignInView = z.discriminatedUnion("state", [z.object({ state: z.enum(["none", "waiting", "done", "failed"]), /** What happened when it failed, to show as it is. */ why: z.string().optional() }), z.object({ state: z.literal("choose"), teams: z.array(z.object({ key: z.string(), name: z.string() })) })]);
export type LinearSignInView = z.infer<typeof LinearSignInView>;
export const ChooseLinearTeamRequest = z.object({ teamKey: z.string().min(1).max(10) }).strict();
export const ConnectLinearRequest = z.object({ clientId: z.string().trim().min(1).max(200), clientSecret: z.string().trim().min(1).max(500), teamKey: z.string().trim().min(1).max(10) }).strict();

/** GET /api/pages: `more` when there may be older ones, read with `before` the last one's time. */
export const PagesResponse = z.object({ items: z.array(LibraryPage), more: z.boolean() });
/** How much of a canvas or a note its picture is drawn from. */
export const MADE_TEXT = 600;
/** One thing a project made: a canvas or note with something in it, or a page a reply made. */
export const MadeItem = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["canvas", "note"]), id: z.string(), sessionId: z.string().nullable(), title: z.string(), text: z.string(), at: z.string() }),
  z.object({ kind: z.literal("page"), sessionId: z.string(), seq: z.number().int(), n: z.number().int(), title: z.string(), at: z.string() }),
]);
export type MadeItem = z.infer<typeof MadeItem>;
/** GET /api/projects/:id/made: newest first, at most 100. */
export const MadeResponse = z.object({ items: z.array(MadeItem) });
export const PagesQuery = z.object({ before: z.string().datetime({ offset: true }).optional() });

/** POST /api/sessions/:id/docs */
export const CreateDocRequest = z.object({ title: storableText(200), kind: DocKind.default("canvas") });
/** POST /api/docs: a doc made on its own. With a chat it's filed there; without one it waits in the Library until it's put in one. */
export const NewDocRequest = CreateDocRequest.extend({ sessionId: z.string().uuid().nullable().default(null) }).strict();
/** PATCH /api/docs/:id: its title, its kind, or the chat it belongs to (null: none). */
export const UpdateDocRequest = z
  .object({ title: storableText(200).optional(), kind: DocKind.optional(), sessionId: z.string().uuid().nullable().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nothing to change");
export type UpdateDocRequest = z.infer<typeof UpdateDocRequest>;

export const ToolCall = z.object({
  id: z.string(),
  name: z.string(),
  /** The model's arguments as it wrote them, which isn't always valid JSON. */
  arguments: z.string(),
});
export type ToolCall = z.infer<typeof ToolCall>;

/** One turn. The alias is what was asked for; the model is what answered. */
/** A line of a change that a person's message is about: where it is, and what it said then. */
export const LineNote = z.object({
  taskId: z.string().uuid(),
  path: storableText(1_000),
  line: z.number().int().positive(),
  /** `old`: a line the change takes out, by its number before. */
  side: z.enum(["new", "old"]),
  code: z.string().max(2_000).refine((v) => !v.includes("\u0000"), "must not contain NUL"),
});
export type LineNote = z.infer<typeof LineNote>;

/** The question a person's message answers: one of its choices, or their own words. */
export const Answered = z.object({ callId: z.string().max(200), question: z.string().max(300), how: z.enum(["chose", "said"]) });
export type Answered = z.infer<typeof Answered>;

/**
 * A thread a message is tied to: one it `started` (or gave more to), or the chat its words came `from`. The title is
 * as it was then, for when the thread is gone.
 */
export const ThreadLink = z.object({
  id: z.string().uuid(),
  way: z.enum(["started", "from", "asked"]),
  title: z.string().max(200),
  /** On `from`: it came from another project, by its name, as the ask with this id. On `asked`, `id` is the ask. */
  project: z.string().max(200).optional(),
  ask: z.string().uuid().optional(),
  /** On an ask: the shared goal it's part of, led by the project that asks. */
  goal: z.string().max(200).optional(),
});
export type ThreadLink = z.infer<typeof ThreadLink>;

export const Message = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  /** 1, 2, 3… within the session. */
  seq: z.number().int().positive(),
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string(),
  /** Anything but `complete` is a partial reply: shown, but never sent back to a model as context. */
  status: z.enum(["complete", "interrupted", "cancelled"]),
  toolCalls: z.array(ToolCall).nullable(),
  toolCallId: z.string().nullable(),
  alias: z.string().nullable(),
  model: z.string().nullable(),
  routing: z.string().nullable(),
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
  /** Decimal text, so a cost never picks up floating-point error. */
  costUsd: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .nullable(),
  /** T2.6: the notes this reply was given, each a citation of the lines it used. Null when none. */
  sources: z.array(MessageSource).nullable().default(null),
  /**
   * Reply (TH.8), as a link (pi-desktop's lesson: a pasted quote is a second copy every screen must decode):
   * the message answered and the words quoted from it. The quoted message may since have been taken back.
   */
  replyTo: z.object({ id: z.string().uuid().nullable(), excerpt: z.string() }).nullable().optional(),
  about: LineNote.nullable().optional(),
  threads: z.array(ThreadLink).nullable().optional(),
  answered: Answered.nullable().optional(),
  /** pi-desktop's suggested next steps: up to three short messages the person might send next. Fill, never send. */
  suggestions: z.array(z.string()).nullable().optional(),
  createdAt: z.string().datetime(),
});
export type Message = z.infer<typeof Message>;

/** A quote a person's message answers: the message it's from and the words. */
export const ReplyToRequest = z.object({ id: z.string().uuid(), excerpt: storableText(2_000) });
export type ReplyToRequest = z.infer<typeof ReplyToRequest>;

/** pi-desktop's agent checklist: the plan a chat's model keeps, one line each, docked above the composer. */
export const ChecklistItem = z.object({ text: z.string().min(1).max(200), done: z.boolean() });
export type ChecklistItem = z.infer<typeof ChecklistItem>;

/** GET /api/sessions/:id/context: how full the chat's memory is (an estimate) and what the last reply used. */
export const ChatContext = z.object({
  /** 0 to 1 of the prompt's budget, counted in characters: an estimate, labelled as one. */
  fill: z.number().nonnegative(),
  /** Older turns are summarised into one note past 80%. */
  summarised: z.boolean(),
  /** At what fill the oldest turns are summarised. */
  summariseAt: z.number(),
  turns: z.number().int().nonnegative(),
  last: z.object({ inputTokens: z.number().int().nullable(), outputTokens: z.number().int().nullable(), costUsd: z.string().nullable(), model: z.string().nullable() }).nullable(),
});
export type ChatContext = z.infer<typeof ChatContext>;

/** POST /api/sessions/:id/messages. A person's turn: everything else about it is the server's to record. */
export const SendMessageRequest = z.object({
  content: storableText(200_000),
  alias: storableText(100).optional(),
  replyTo: ReplyToRequest.optional(),
  about: LineNote.optional(),
  /** Notes on what the chat makes, which this message sends. */
  comments: z.array(z.string().uuid()).max(50).optional(),
});
export type SendMessageRequest = z.infer<typeof SendMessageRequest>;

/** GET /api/sessions/:id/messages */
export const MessagesQuery = z.object({
  /** The last `seq` the device saw. */
  after: z.coerce.number().int().nonnegative().optional(),
  /** For reading back: the newest `limit` messages before this `seq`, still oldest first. */
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type MessagesQuery = z.infer<typeof MessagesQuery>;

/** What can be asked for: a task, what normally answers it, and what answers when that can't. */
export const AliasInfo = z.object({
  alias: z.string(),
  description: z.string(),
  model: z.string(),
  fallback: z.string(),
  /** Connected cloud models tried before `fallback`, when the local model can't answer. */
  hosted: z.array(z.string()).optional(),
  /** The desktop app's own gateway: the model on this computer that answers what may not leave it, whatever comes first. */
  local: z.string().optional(),
});
export type AliasInfo = z.infer<typeof AliasInfo>;

/** A cloud account for open models, or any OpenAI-compatible endpoint. Its key stays in the gateway and never comes back. */
export const ProviderPlan = z.enum(["free", "paid"]);
export type ProviderPlan = z.infer<typeof ProviderPlan>;

export const ProviderInfo = z.object({
  id: z.string(),
  label: z.string(),
  keysUrl: z.string(),
  connected: z.boolean(),
  /** The aliases it backs, and the model it would run for each. */
  aliases: z.array(z.object({ alias: z.string(), model: z.string() })),
  plan: ProviderPlan.default("paid"),
  plans: z.array(ProviderPlan).default([]),
  /** Its terms let it train on prompts. Tasks never route to it. */
  trains: z.boolean().default(false),
  /** Refused a call for its limits in the last few minutes. */
  rateLimited: z.boolean().default(false),
  /** Connects through a sign-in instead of a pasted key. */
  signIn: z.literal("openrouter").nullable().default(null),
  /** Its address needs an account ID beside the key. */
  needsAccountId: z.boolean().default(false),
  custom: z.boolean().default(false),
  baseUrl: z.string().optional(),
  /** Connected on the person's own server, and asked through it from their desktop app. Its key stays there. */
  onServer: z.boolean().optional(),
});
export type ProviderInfo = z.infer<typeof ProviderInfo>;

/** GET /api/providers, and what every change returns. `hidden`: catalog providers taken off the list, to add back. */
export const ProvidersResponse = z.object({
  providers: z.array(ProviderInfo),
  hidden: z.array(z.object({ id: z.string(), label: z.string() })).default([]),
  /** Owners (WARPCORE_OWNERS) can change providers; everyone else only sees them. */
  canEdit: z.boolean().default(false),
  /** Each job group's providers in the order a person put them (Settings › Job groups). Unplaced ones follow, free before paid. */
  order: z.record(z.string(), z.array(z.string())).optional(),
});
export type ProvidersResponse = z.infer<typeof ProvidersResponse>;

/**
 * The order the gateway tries a job group's providers in: a plan that may train on prompts sits in a
 * group of its own, tried after the rest, so it always comes last; within each, the person's order,
 * then free before paid.
 */
export function tryOrder(providers: ProviderInfo[], alias: string, placed: string[]): ProviderInfo[] {
  const rank = (p: ProviderInfo) => {
    const at = placed.indexOf(p.id);
    return at >= 0 ? at : placed.length + (p.plan === "free" ? 0 : 1);
  };
  return providers
    .filter((p) => p.aliases.some((a) => a.alias === alias))
    .map((p, i) => ({ p, i }))
    .sort((x, y) => Number(x.p.trains) - Number(y.p.trains) || rank(x.p) - rank(y.p) || x.i - y.i)
    .map(({ p }) => p);
}

/** PUT /api/job-groups/:alias/order: the group's providers, first tried first. */
export const JobGroupOrderRequest = z.object({ providers: z.array(z.string().regex(/^[a-z0-9-]{1,40}$/)).max(40) }).strict();
export type JobGroupOrderRequest = z.infer<typeof JobGroupOrderRequest>;

/** PUT /api/providers/:id. */
export const ConnectProviderRequest = z.object({ apiKey: z.string().min(1).max(512), accountId: z.string().regex(/^[0-9a-f]{32}$/).optional() });
export type ConnectProviderRequest = z.infer<typeof ConnectProviderRequest>;

const ProviderModel = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/);
const ProviderLabel = z.string().trim().min(1).max(60).regex(/^[^\x00-\x1f\x7f]+$/);

/** PATCH /api/providers/:id. A model of null takes that alias off it. */
export const EditProviderRequest = z
  .object({ label: ProviderLabel.optional(), plan: ProviderPlan.optional(), models: z.record(z.string(), ProviderModel.nullable()).optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "nothing to change");
export type EditProviderRequest = z.infer<typeof EditProviderRequest>;

/** POST /api/providers: any OpenAI-compatible endpoint. Public https only, unless `allowLocal`. */
export const AddProviderRequest = z
  .object({
    label: ProviderLabel,
    baseUrl: z.string().url().max(300),
    apiKey: z.string().min(8).max(512).optional(),
    trains: z.boolean(),
    allowLocal: z.boolean(),
    models: z.record(z.string(), ProviderModel).refine((m) => Object.keys(m).length > 0, "at least one alias"),
  })
  .strict();
export type AddProviderRequest = z.infer<typeof AddProviderRequest>;

/** A model server that answered on the home network (Look for computers): Ollama or LM Studio, and its models' names. */
export const FoundComputer = z.object({
  host: z.string().max(253),
  kind: z.enum(["ollama", "lmstudio"]),
  baseUrl: z.string().url().max(300),
  models: z.array(z.string().max(200)).max(50),
});
export type FoundComputer = z.infer<typeof FoundComputer>;
/** POST /api/providers/scan: what Look for computers found, minus the computers already added. */
export const ScanResponse = z.object({ found: z.array(FoundComputer).max(200) });
export type ScanResponse = z.infer<typeof ScanResponse>;

/** GET /api/aliases. Empty until a gateway is connected. */
export const AliasesResponse = z.object({
  aliases: z.array(AliasInfo),
  /** The app on a computer has just opened and is still finding out who's signed in there, so more may come. */
  looking: z.boolean().optional(),
});
export type AliasesResponse = z.infer<typeof AliasesResponse>;

/** A reply being generated. It runs on the server, whether or not a device is listening. */
export const Reply = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  alias: z.string(),
  state: z.enum(["running", "done", "failed", "cancelled"]),
});
export type Reply = z.infer<typeof Reply>;


/**
 * One event of a reply, sent over SSE from GET /api/sessions/:id/replies/:replyId/events. Each has a
 * numeric SSE id, and a device that reconnects gets everything after the last id it saw. `done` and
 * `error` are always last.
 */
/** pi-desktop's follow-up queue: a message sent while a reply was written, waiting its turn. */
export const QueuedMessage = z.object({
  id: z.string().uuid(),
  content: z.string(),
  alias: z.string(),
  /** Sent with Option+Enter or Send now: it goes first, and into the reply between its steps. */
  steer: z.boolean(),
  replyTo: z.object({ id: z.string().uuid().nullable(), excerpt: z.string() }).nullable().optional(),
  createdAt: z.string().datetime({ offset: true }),
});
export type QueuedMessage = z.infer<typeof QueuedMessage>;

export const QueueMessageRequest = z.object({ content: storableText(100_000), alias: storableText(100), steer: z.boolean().optional(), replyTo: ReplyToRequest.optional() });
export type QueueMessageRequest = z.infer<typeof QueueMessageRequest>;

export const ReplyEvent = z.discriminatedUnion("type", [
  /** The alias asked for, what's answering, and whether that's its fallback. Comes before any text. */
  z.object({ type: z.literal("routing"), alias: z.string(), model: z.string(), routing: z.enum(["primary", "fallback"]) }),
  z.object({ type: z.literal("token"), text: z.string() }),
  /**
   * A quiet stretch, named, so a wait never reads as stuck: starting, waiting for the model, retrying,
   * compacting the chat, or preparing the next step after a tool. Words arriving end it.
   */
  /**
   * The queue changed: what's left in it, a steered message the reply has just read (now in the chat), and,
   * just before `done`, the reply the next queued message started.
   */
  z.object({ type: z.literal("queue"), items: z.array(QueuedMessage), steered: Message.optional(), next: z.object({ reply: Reply, message: Message }).nullable().optional() }),
  z.object({ type: z.literal("phase"), phase: z.enum(["starting", "model", "retrying", "compacting", "next_step"]), attempt: z.number().int().positive().optional() }),
  z.object({ type: z.literal("tool_call"), call: ToolCall }),
  z.object({ type: z.literal("tool_result"), toolCallId: z.string(), content: z.string() }),
  /** What the chat has used so far, as a reply picks up an integration. */
  z.object({ type: z.literal("integrations"), items: z.array(ChatIntegration) }),
  /** The chat's tools and skills besides its project's, once the agent has found one more. */
  z.object({ type: z.literal("added"), items: z.array(AddedTool) }),
  /** The reply waits for the person to allow this tool call: the app it goes to, and what it does there. */
  z.object({ type: z.literal("ask"), toolCallId: z.string(), app: z.string(), action: z.string() }),
  z.object({ type: z.literal("ask_answered"), toolCallId: z.string(), answer: z.enum(["allowed", "refused", "no_answer"]) }),
  /** `spend` is null if the gateway couldn't say, and can lag the newest reply by up to a minute. */
  z.object({
    type: z.literal("cost"),
    inputTokens: z.number().int().nonnegative().nullable(),
    outputTokens: z.number().int().nonnegative().nullable(),
    costUsd: z.string().nullable(),
    spend: Spend.nullable(),
  }),
  /** The stored message, or null if the reply was cancelled before any text. */
  z.object({ type: z.literal("done"), message: Message.nullable() }),
  /** `partial` is what was stored of the text so far. */
  z.object({
    type: z.literal("error"),
    /** `budget_paused`: no model was asked. GET /api/sessions/:id/budget says why, and what to go on with.
     * `models_unavailable` (T1.8): the model gateway can't be reached at all, so no fallback can answer either. */
    code: z.enum(["budget_exceeded", "budget_paused", "gateway_error", "models_unavailable", "internal"]),
    message: z.string(),
    partial: Message.nullable(),
  }),
]);
export type ReplyEvent = z.infer<typeof ReplyEvent>;

export type * from "./session-requests";
export * from "./engine";

export * from "./sources";
export * from "./skill-sources";

export * from "./tasks";
export * from "./combine";
export * from "./spend";
export * from "./usage";
export * from "./monitor";

export * from "./updates";
export * from "./glossary";
export { AddedTool, ChatIntegration } from "./chat-integration";
export { MessageSource } from "./citation";
export * from "./brain";
export * from "./brain-wire";
// note-links and note-rename have paths of their own: from here they would join the web app's first load.
export { brainOpenApi } from "./brain-openapi";
// The ask form is its own entry, "@warpcore/contracts/ask-form", so the app loads it only with a form.
export * from "./projects";
export * from "./automations";
export * from "./states";
export * from "./imports";
export * from "./experts";
export * from "./crew";
