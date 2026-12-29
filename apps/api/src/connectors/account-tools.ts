import type { Session } from "@warpcore/contracts";
import type { ConnectedAppView } from "@warpcore/contracts/connected-apps";
import type { ChatTool } from "../sessions/replies";
import type { ConnectedApps } from "./apps";
import { nameOfAccount } from "./pick";

export const SEE_ACCOUNTS_TOOL = "see_accounts";
export const USE_ACCOUNT_TOOL = "use_account";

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
export async function accountTools(apps: ConnectedApps, ownerSub: string, session: Session, attended: boolean): Promise<ChatTool[]> {
  const here = () => apps.here(ownerSub, session);
  const now = (await here()).filter((it) => !it.off);
  const missing = now.some((it) => it.account?.state !== "connected");
  const several = now.some((it) => it.free.length + it.ask.length > 1 || (!it.account && it.ask.length > 0));
  if (!missing && !several) return [];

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
    here: true,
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
        signed_out_means: "Work with that account waits until the person reconnects it in Settings › Connectors. Never turn to another account to get around it unless they say so.",
      });
    },
  };
  if (!several) return [see];

  return [
    see,
    {
      name: USE_ACCOUNT_TOOL,
      does: { action: "Change which account this chat uses" },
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
        return JSON.stringify({ app: found.app, now_uses: found.name, ...(found.to.state === "needs_signin" ? { signed_out: "The person has to reconnect it in Settings › Connectors first." } : {}) });
      },
    },
  ];
}
