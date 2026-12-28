import { z } from "zod";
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
/** `integration` or `chat` is where the sign-in was started from, so a server's sign-in page goes back there. */
export const AddAppRequest = z.object({ url: AppAddress, rules: AbilityRules.optional(), integration: z.string().regex(/^[a-z0-9-]{1,64}$/).optional(), chat: z.uuid().optional() }).strict();
export const ChangeAppRequest = z.object({ enabled: z.boolean().optional(), rules: AbilityRules.optional() }).strict();

export const AppAbility = z.object({ name: z.string(), title: z.string(), kind: AbilityKind });
export type AppAbility = z.infer<typeof AppAbility>;

export const ConnectedAppView = z.object({
  id: z.string().uuid(),
  name: z.string(),
  url: z.string(),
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

/** `available` is false when the server can't keep a sign-in (no SOURCES_KEY). */
export const ConnectedAppsResponse = z.object({ available: z.boolean(), apps: z.array(ConnectedAppView) });
export type ConnectedAppsResponse = z.infer<typeof ConnectedAppsResponse>;

/** What answers at an address. An app that needs a sign-in tells what it can do only after it. */
export const FoundApp = z.object({ name: z.string(), url: z.string(), listed: z.boolean(), needsSignIn: z.boolean(), abilities: z.array(AppAbility) });
export type FoundApp = z.infer<typeof FoundApp>;

/** Either it's added, or here is where to sign in; it's added once that finishes. */
export const AddAppResponse = z.union([z.object({ app: ConnectedAppView }), z.object({ signIn: z.string().url() })]);
export type AddAppResponse = z.infer<typeof AddAppResponse>;

/** A chat asks before it uses an app. */
export const AnswerAskRequest = z.object({ allow: z.boolean() }).strict();
