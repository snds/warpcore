import type { Session } from "@warpcore/contracts";
import { addedByHand } from "@warpcore/contracts/chat-integration";
import type { AbilityRule } from "@warpcore/contracts/connected-apps";
import { CONNECT_TOOL } from "@warpcore/contracts/question";
import { QUOTED_SOURCES, quoteData } from "../prompt/quote";
import type { ChatTool } from "../sessions/replies";
import { accountTools, type Elsewhere } from "./account-tools";
import type { ConnectedApps } from "./apps";

const safe = (text: string) => text.toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");

/** `notion_search`: what models accept as a name, and no two alike. */
export function toolName(app: string, tool: string, taken: Set<string>): string {
  const base = `${safe(app).slice(0, 20) || "app"}_${safe(tool) || "tool"}`.slice(0, 60);
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
  taken.add(name);
  return name;
}

/**
 * What a chat's model may do in the person's other apps. A work chat gets none, since it stays on this server
 * (dec-08). With nobody there to ask, only what never asks.
 */
export async function appTools(apps: ConnectedApps, ownerSub: string, session: Session, attended: boolean, connections: ((session: Session) => Promise<ReadonlyMap<string, AbilityRule>>) | null = null, elsewhere: Elsewhere | null = null): Promise<ChatTool[]> {
  if (session.partition === "work") return [];
  const [all, accounts] = [await apps.usable(ownerSub, session), await accountTools(apps, ownerSub, session, attended, elsewhere)];
  if (all.length === 0) return accounts;
  const rules = (await connections?.(session)) ?? new Map<string, AbilityRule>();
  const taken = new Set<string>();
  const abilities = all
    .filter((one) => rules.get(one.url) !== "never")
    // An integration's rule stands in for the app's. Deleting stays with the app's own.
    .map((one) => ({ ...one, ask: rules.has(one.url) && one.tool.kind !== "delete" ? rules.get(one.url) === "ask" : one.ask }))
    .filter((one) => attended || !one.ask)
    .map(({ url, app, tool, ask }): ChatTool => ({
      name: toolName(app, tool.name, taken),
      // An app's own words, so they're held to a line that says whose they are.
      description: `In ${app}: ${tool.description || tool.title}`,
      parameters: tool.parameters,
      of: app,
      ...(addedByHand(session.added, "app", url) ? { byHand: true as const } : {}),
      ...(ask ? { ask: { app, action: tool.title } } : {}),
      async run(args, call) {
        let input: unknown;
        try {
          input = JSON.parse(args || "{}");
        } catch {
          input = null;
        }
        if (typeof input !== "object" || input === null || Array.isArray(input)) return JSON.stringify({ error: "The arguments must be a JSON object." });
        try {
          const now = (await connections?.(session))?.get(url);
          const off = now === "never" || (now === "ask" && !ask);
          // An integration set to always has the person's yes already.
          // Which account is asked for now, since the chat may have changed it a moment ago.
          const id = (await apps.here(call.ownerSub, session)).find((it) => it.url === url)?.account?.id;
          const answer = off || !id ? "off" : await apps.use(call.ownerSub, id, tool.name, input as Record<string, unknown>, ask || (now === "always" && tool.kind !== "delete"), call.signal);
          if (answer === "off") return JSON.stringify({ error: `${app} is turned off for this, or was removed. Tell the person.` });
          if (answer === "needs_signin") return JSON.stringify({ error: `${app} needs a new sign-in. ${attended ? `Ask for it with ${CONNECT_TOOL}.` : "Tell the person to reconnect it in Settings › Connectors."}` });
          const text = quoteData(`${QUOTED_SOURCES.connectedApp}: ${app}`, answer.text || "(nothing)");
          return answer.failed ? `${app} said this failed:\n${text}` : text;
        } catch (err) {
          console.error(`an app's tool failed: ${err instanceof Error ? err.name : "unknown"}`);
          return JSON.stringify({ error: `${app} didn't answer. It may or may not have done it, so check before trying again.` });
        }
      },
    }));
  // Asking the person comes last: after what it can do by itself.
  return [...accounts, ...abilities].sort((a, b) => Number(a.ends ?? false) - Number(b.ends ?? false));
}
