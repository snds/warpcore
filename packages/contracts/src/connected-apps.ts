import { z } from "zod";
import { addedByHand, type AddedTool } from "./chat-integration";
import { parseSourceUrl } from "./sources";

/**
 * Settings › Connectors: other apps a person's chats can use, over the Model Context Protocol. Each person adds,
 * signs in to, and removes their own.
 */

/** What an app's abilities do, from what it says about each. An app that doesn't say is treated as changing things. */
export const AbilityKind = z.enum(["read", "change", "delete"]);
export type AbilityKind = z.infer<typeof AbilityKind>;

export const AbilityRule = z.enum(["always", "ask", "never"]);
export type AbilityRule = z.infer<typeof AbilityRule>;

export const AbilityRules = z.object({ read: AbilityRule, change: AbilityRule, delete: AbilityRule }).strict();
export type AbilityRules = z.infer<typeof AbilityRules>;

/** An app from the list may read without asking. One added by address asks first, since nobody has checked it. */
export const startingRules = (listed: boolean): AbilityRules => ({ read: listed ? "always" : "ask", change: "ask", delete: "never" });

export type ListedApp = { id: string; name: string; does: string; kind: "docs" | "code"; url: string };

/** Apps whose own help pages give this address and let any app sign in. */
export const LISTED_APPS: readonly ListedApp[] = [
  { id: "notion", name: "Notion", does: "Pages and databases", kind: "docs", url: "https://mcp.notion.com/mcp" },
  { id: "sentry", name: "Sentry", does: "Errors and crashes", kind: "code", url: "https://mcp.sentry.dev/mcp" },
];

/** GitHub has accounts like any app here, but gh and git on this computer keep the sign-ins, and chats get no abilities from it. */
export const GITHUB_URL = "https://github.com";

export const listedApp = (url: string): ListedApp | null => LISTED_APPS.find((app) => app.url === url) ?? null;

/** Https, a named host outside this server, and nothing secret in the address. */
export const AppAddress = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    const parsed = parseSourceUrl(value);
    return parsed !== null && parsed.scheme === "https" && !/^[\d.]+$/.test(parsed.host);
  }, "must be an https address outside this server, with no login or query in it");

export const LookAtAppRequest = z.object({ url: AppAddress }).strict();
/** Who an account works for: agents pick from theirs by themselves, and use the person's own only with a yes. */
export const AccountUse = z.enum(["agents", "you"]);
export type AccountUse = z.infer<typeof AccountUse>;
export const AccountKind = z.enum(["personal", "work"]);
export type AccountKind = z.infer<typeof AccountKind>;
const AccountName = z.string().trim().min(1).max(80);

/** `integration` or `chat` is where the sign-in was started from, so a server's sign-in page goes back there. */
export const AddAppRequest = z.object({ url: AppAddress, rules: AbilityRules.optional(), integration: z.string().regex(/^[a-z0-9-]{1,64}$/).optional(), chat: z.uuid().optional(), /** A second account of an app that has one already, instead of signing in to that one again. */ another: z.boolean().optional(), /** Only for this project, which uses it from then on. */ project: z.uuid().optional() }).strict();
/** `chat` or `project`: where it was started from, so a server's sign-in page goes back there. */
export const SignInAgainRequest = z.object({ chat: z.uuid().optional(), project: z.uuid().optional() }).strict();
export const ChangeAppRequest = z.object({ enabled: z.boolean().optional(), rules: AbilityRules.optional(), account: AccountName.optional(), usedBy: AccountUse.optional(), kind: AccountKind.nullable().optional(), /** Null: every project. */ onlyProject: z.uuid().nullable().optional() }).strict();

export const AppAbility = z.object({ name: z.string(), title: z.string(), kind: AbilityKind });
export type AppAbility = z.infer<typeof AppAbility>;

export const ConnectedAppView = z.object({
  id: z.string().uuid(),
  name: z.string(),
  url: z.string(),
  /** Whose it is, in the app's words or the person's. Empty: nobody has said. */
  account: z.string().default(""),
  usedBy: AccountUse.default("agents"),
  kind: AccountKind.nullable().default(null),
  /** The one project it was added for. Null: every project. */
  onlyProject: z.uuid().nullable().default(null),
  /** In Warpcore's own list, so its address was checked. */
  listed: z.boolean(),
  enabled: z.boolean(),
  state: z.enum(["connected", "needs_signin"]),
  rules: AbilityRules,
  abilities: z.array(AppAbility),
  addedAt: z.string().datetime(),
  /** Moves when it's signed in to again, so a page waiting for that can tell. */
  changedAt: z.string().datetime(),
});
export type ConnectedAppView = z.infer<typeof ConnectedAppView>;

/**
 * Which account of an app is used where (accounts canvas, approved 2026-12-28). The nearest answer wins: this chat's,
 * its project's, then the default. A project's `null` means the app isn't used there.
 */
export const AccountPlace = z.discriminatedUnion("in", [z.object({ in: z.literal("chat"), id: z.uuid() }).strict(), z.object({ in: z.literal("project"), id: z.uuid() }).strict(), z.object({ in: z.literal("default") }).strict()]);
export type AccountPlace = z.infer<typeof AccountPlace>;
export const AccountChoice = z.object({ place: AccountPlace, app: z.string().max(2048), account: z.uuid().nullable() }).strict();
export type AccountChoice = z.infer<typeof AccountChoice>;
/** Without `account`, the choice is dropped and the next place decides. */
export const ChooseAccountRequest = AccountChoice.partial({ account: true }).strict().refine((it) => it.account !== null || it.place.in === "project", "Only a project can leave an app out.");
export const AccountChoicesResponse = z.object({ choices: z.array(AccountChoice) });
export type AccountChoicesResponse = z.infer<typeof AccountChoicesResponse>;

/** An app's part of an address: `notion`, or for one added by address `tools-example-com-mcp`. */
export const appKey = (url: string): string => (url === GITHUB_URL ? "github" : listedApp(url)?.id) ?? url.replace(/^https:\/\//i, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();

/** What to call an account nobody has named yet. */
export const nameOfAccount = (account: Pick<ConnectedAppView, "id" | "account">, all: readonly Pick<ConnectedAppView, "id">[]): string => account.account || `Account ${all.findIndex((it) => it.id === account.id) + 1}`;

export type AccountWhere = { id: string; projectId: string | null; /** What the person put in this chat by hand. */ added?: readonly AddedTool[] | null };
export type PickableAccount = Pick<ConnectedAppView, "id" | "account" | "usedBy" | "kind" | "onlyProject" | "enabled" | "state">;

export const placeKey = (place: AccountPlace): string => (place.in === "default" ? "default" : `${place.in}:${place.id}`);
export function placeOf(key: string): AccountPlace {
  const [kind, id] = key.split(":");
  return kind === "chat" || kind === "project" ? { in: kind, id: id! } : { in: "default" };
}

/** `account` is null when none is settled on. `off`: the project leaves this app out. */
export type PickedAccount<A extends PickableAccount> = { off: boolean; account: A | null; /** The agent may switch to these by itself. */ free: A[]; /** It may use these once the person says yes. */ ask: A[] };

/**
 * Which account of one app a chat uses (accounts canvas, approved 2026-12-28): its own pick, then its project's, then
 * the default, then the first the agents have. A signed-out one stays the answer: work waits for it, since going on
 * as somebody else is never a fallback.
 */
export function pickAccount<A extends PickableAccount>(accounts: readonly A[], choices: readonly AccountChoice[], app: string, where: AccountWhere): PickedAccount<A> {
  const choice = (key: string) => choices.find((it) => it.app === app && placeKey(it.place) === key);
  const project = where.projectId ? choice(`project:${where.projectId}`) : undefined;
  // Put in this chat by hand, it's used here whatever the project leaves out.
  const added = addedByHand(where.added, "app", app);
  if (project?.account === null && !added) return { off: true, account: null, free: [], ask: [] };
  const on = accounts.filter((it) => it.enabled);
  const usual = on.filter((it) => it.onlyProject === null || it.onlyProject === where.projectId || it.id === project?.account);
  const here = usual.length || !added ? usual : on;
  const chosen: (A | undefined)[] = [choice(`chat:${where.id}`), project, choice("default")].map((it) => here.find((a) => a.id === it?.account));
  // With one account there's nothing to ask: adding the app was the yes.
  if (added && here.length === 1) chosen.push(here[0]);
  // Work accounts and the person's own need a yes, unless the person put them in this place themselves.
  const free = here.filter((it) => chosen.includes(it) || (it.usedBy === "agents" && it.kind !== "work"));
  return { off: false, account: chosen.find((it) => it !== undefined) ?? free[0] ?? null, free, ask: here.filter((it) => !free.includes(it)) };
}

/** `available` is false when the server can't keep a sign-in (no SOURCES_KEY). */
export const ConnectedAppsResponse = z.object({ available: z.boolean(), apps: z.array(ConnectedAppView), /** A server that can sign in to GitHub accounts itself. */ gitHub: z.boolean().default(false) });
export type ConnectedAppsResponse = z.input<typeof ConnectedAppsResponse>;

/** What answers at an address. An app that needs a sign-in tells what it can do only after it. */
export const FoundApp = z.object({ name: z.string(), url: z.string(), listed: z.boolean(), needsSignIn: z.boolean(), abilities: z.array(AppAbility) });
export type FoundApp = z.infer<typeof FoundApp>;

/** Either it's added, or here is where to sign in; it's added once that finishes. */
export const AddAppResponse = z.union([z.object({ app: ConnectedAppView }), z.object({ signIn: z.string().url(), /** To type on that page. */ code: z.string().optional(), /** It's open in the person's browser already. */ opened: z.boolean().optional() })]);
export type AddAppResponse = z.infer<typeof AddAppResponse>;

/** GET /api/connectors/apps/:id/repos: the repos a GitHub account can open, and whether it may change each. */
export const ReachResponse = z.object({ repos: z.array(z.object({ repo: z.string(), change: z.boolean() })), more: z.boolean(), /** Where on GitHub the person picks its repos. */ grant: z.url().optional() });
export type ReachResponse = z.infer<typeof ReachResponse>;

/**
 * GET /api/connectors/apps/works-as: whose GitHub account changes to a repo go in as, from this chat. `picked`: the
 * chat has its own pick. `can`: whether each account may change the repo; one that's missing wasn't asked about, and null means GitHub didn't say.
 */
export const WorksAsResponse = z.object({ account: z.string().nullable(), picked: z.boolean(), off: z.boolean(), can: z.record(z.string(), z.boolean().nullable()), /** The account that can share the repo with another. */ owner: z.string().nullable(), /** Where on GitHub the person lets the account change it. */ grant: z.url().nullable().default(null) });
export type WorksAsResponse = z.infer<typeof WorksAsResponse>;
/** POST /api/connectors/apps/:id/share: lets this account change a repo another of the person's accounts has. */
export const ShareRepoRequest = z.object({ repo: z.string().regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/) }).strict();

/** A chat asks before it uses an app. */
export const AnswerAskRequest = z.object({ allow: z.boolean() }).strict();
