import type { Session } from "@warpcore/contracts";
import { appKey, LISTED_APPS, type ConnectedAppView } from "@warpcore/contracts/connected-apps";
import { CONNECT_TOOL, type ConnectAsk, type ConnectNeed } from "@warpcore/contracts/question";
import type { ChatTool } from "../sessions/replies";
import type { ConnectedApps } from "./apps";
import { nameOfAccount } from "./pick";

export const SEE_ACCOUNTS_TOOL = "see_accounts";
export const USE_ACCOUNT_TOOL = "use_account";

/** The person's integrations that this chat's project doesn't have. */
export type Elsewhere = (session: Session) => Promise<{ id: string; name: string }[]>;
const INTEGRATION = "integration:";

const readArgs = (args: string): { account?: unknown } => {
  try {
    return (JSON.parse(args || "{}") as { account?: unknown } | null) ?? {};
  } catch {
    return {};
  }
};

/**
 * What a chat's agent picks accounts with (accounts canvas, approved 2026-12-28): it sees each one and what's missing,
 * and turns to another by itself, among those it may. The person's own, and a work account, need a yes first. Offered
 * only when there's something to choose or something missing.
 */
export async function accountTools(apps: ConnectedApps, ownerSub: string, session: Session, attended: boolean, elsewhere: Elsewhere | null = null): Promise<ChatTool[]> {
  const here = () => apps.here(ownerSub, session);
  const all = await here();
  const now = all.filter((it) => !it.off);
  const ask = attended && apps.available ? [askTool(all, session, session.projectId ? ((await elsewhere?.(session).catch(() => [])) ?? []) : [])] : [];
  const missing = now.some((it) => it.account?.state !== "connected");
  const several = now.some((it) => it.free.length + it.ask.length > 1 || (!it.account && it.ask.length > 0));
  if (!missing && !several) return ask;

  const find = async (args: string) => {
    const { account: id } = readArgs(args);
    for (const one of await here()) {
      const account = [...one.free, ...one.ask].find((it) => it.id === id);
      if (account) return { ...one, to: account, name: nameOfAccount(account, one.accounts), asks: one.ask.some((it) => it.id === id) };
    }
    return null;
  };
  /** What the person said yes to in this reply. */
  const allowed = new Set<string>();

  const see: ChatTool = {
    name: SEE_ACCOUNTS_TOOL,
    description: "Lists the person's accounts for each connected app: which one this chat uses, which others it can turn to, and what's signed out. Look here before work that uses an app with several accounts, and name everything that's missing at once.",
    parameters: { type: "object", properties: {} },
    async run() {
      const says = (one: Awaited<ReturnType<typeof here>>[number], it: ConnectedAppView) => ({
        id: it.id,
        name: nameOfAccount(it, one.accounts),
        ...(it.kind ? { kind: it.kind } : {}),
        ...(it.id === one.account?.id ? { in_use: true } : {}),
        ...(it.state === "needs_signin" ? { signed_out: true } : {}),
        ...(one.ask.includes(it) ? { asks_the_person_first: true } : {}),
      });
      return JSON.stringify({
        apps: (await here()).map((one) => (one.off ? { app: one.app, not_used_in_this_project: true } : { app: one.app, accounts: [...one.free, ...one.ask].map((it) => says(one, it)) })),
        signed_out_means: "Work with that account waits until the person reconnects it. Never turn to another account to get around it unless they say so.",
      });
    },
  };
  if (!several) return [see, ...ask];

  return [
    see,
    {
      name: USE_ACCOUNT_TOOL,
      description: "Changes which account this chat uses for an app, from the ids see_accounts gives. Use it when another account fits the work better, or the person names one, and say in a few words which one you use now. When two fit equally well, ask the person which.",
      parameters: { type: "object", properties: { account: { type: "string", description: "The account's id." } }, required: ["account"] },
      async askFor(args) {
        const found = attended ? await find(args) : null;
        if (!found?.asks) return null;
        allowed.add(found.to.id);
        return { app: found.app, action: `Use ${found.name} in this chat` };
      },
      async run(args) {
        const found = await find(args);
        if (!found) return JSON.stringify({ error: "There's no such account to use here." });
        if (found.asks && !allowed.delete(found.to.id)) return JSON.stringify({ error: "That account needs the person's yes, and nobody is here to give it." });
        await apps.choose(ownerSub, { place: { in: "chat", id: session.id }, app: found.url, account: found.to.id });
        return JSON.stringify({ app: found.app, now_uses: found.name, ...(found.to.state === "needs_signin" ? { signed_out: "The person has to reconnect it first." } : {}) });
      },
    },
    ...ask,
  ];
}

type Here = Awaited<ReturnType<ConnectedApps["here"]>>;
/**
 * Asks for the accounts the work can't go on without, all at once and in the chat. Which app and whose account come
 * from the person's own list, never from the model's words. Nothing is signed in to until the person does it.
 */
export function askTool(all: Here, { projectId: project, projectTag, kind }: Pick<Session, "projectId" | "projectTag" | "kind">, elsewhere: { id: string; name: string }[] = []): ChatTool {
  const thread = project !== null && kind !== "project_chat";
  const known = new Map([...LISTED_APPS.map(({ url, name }) => ({ url, app: name, accounts: [], off: false }) as Pick<Here[number], "url" | "app" | "accounts" | "off"> & Partial<Pick<Here[number], "free" | "ask">>), ...all].map((it) => [appKey(it.url), it]));
  // One the person turned off stays off.
  for (const it of all) if (!it.accounts.some((a) => a.enabled)) known.delete(appKey(it.url));
  const read = (args: string): ConnectAsk | null => {
    const { needs } = readArgs(args) as { needs?: unknown };
    const kept: ConnectNeed[] = [];
    for (const raw of Array.isArray(needs) ? needs : []) {
      const { app, account, why } = (raw ?? {}) as Record<string, unknown>;
      if (typeof why !== "string" || !why.trim()) continue;
      const theirs = elsewhere.find((it) => app === `${INTEGRATION}${it.id}`);
      if (theirs) {
        if (!kept.some((it) => it.integration === theirs.id)) kept.push({ app: `${INTEGRATION}${theirs.id}`, name: theirs.name, why: why.trim().slice(0, 120), had: [], integration: theirs.id, ...(projectTag && { outOf: projectTag }) });
        continue;
      }
      const one = typeof app === "string" ? known.get(app) : undefined;
      if (!one) continue;
      const again = one.accounts.find((it) => it.id === account);
      if (kept.some((it) => it.app === one.url && it.account?.id === again?.id)) continue;
      // One the project leaves out, or that was added for another, has its accounts already: it only has to be used here.
      const outOf = !again && project && one.accounts.length > 0 && (one.off || (one.free?.length === 0 && one.ask?.length === 0)) ? projectTag : null;
      kept.push({ app: one.url, name: one.app, why: why.trim().slice(0, 120), ...(again ? { account: { id: again.id, name: nameOfAccount(again, one.accounts) } } : {}), had: one.off || outOf ? [] : one.accounts.map((it) => it.id), ...(outOf && { outOf }) });
    }
    return kept.length ? { needs: kept.slice(0, 4), project, thread } : null;
  };
  return {
    name: CONNECT_TOOL,
    description:
      "Asks the person to connect what this work can't go on without: an app that isn't connected, an app or integration they have that isn't used in this project, an account that's signed out, or one more account when none of theirs can do it. Ask only when the next step of what they asked for needs it, and for everything missing in one call. Say in a sentence what's ready first, then call it, then stop: you go on when they answer. If they said \"Not now\" in this conversation, don't ask again unless they bring it up.",
    parameters: {
      type: "object",
      properties: {
        needs: {
          type: "array",
          minItems: 1,
          maxItems: 4,
          items: {
            type: "object",
            properties: {
              app: { type: "string", enum: [...known.keys(), ...elsewhere.map((it) => `${INTEGRATION}${it.id}`)] },
              account: { type: "string", description: "A signed-out account's id, to sign in to that one again. Leave it out for a new one." },
              why: { type: "string", description: "What needs it, in under ten words, like \"None of your accounts can open the Acme workspace\"." },
            },
            required: ["app", "why"],
          },
        },
      },
      required: ["needs"],
    },
    ends: true,
    keepCall: (args) => read(args) !== null,
    keepAs: (args) => JSON.stringify(read(args)),
    async run(args) {
      return JSON.stringify(read(args) ? { shown: true, next: "Stop here. You go on once they've answered." } : { shown: false, reason: "It needs at least one of the listed apps, and why." });
    },
  };
}
