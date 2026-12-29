import type { AccountChoice, AccountPlace, ConnectedAppView } from "@warpcore/contracts/connected-apps";

/** What to call an account nobody has named yet. */
export const nameOfAccount = (account: Pick<ConnectedAppView, "id" | "account">, all: readonly Pick<ConnectedAppView, "id">[]): string => account.account || `Account ${all.findIndex((it) => it.id === account.id) + 1}`;

export type Where = { id: string; projectId: string | null };
export type Account = Pick<ConnectedAppView, "id" | "account" | "usedBy" | "kind" | "onlyProject" | "enabled" | "state">;

export const placeKey = (place: AccountPlace): string => (place.in === "default" ? "default" : `${place.in}:${place.id}`);
export function placeOf(key: string): AccountPlace {
  const [kind, id] = key.split(":");
  return kind === "chat" || kind === "project" ? { in: kind, id: id! } : { in: "default" };
}

/** `account` is null when none is settled on. `off`: the project leaves this app out. */
export type Picked<A extends Account> = { off: boolean; account: A | null; /** The agent may switch to these by itself. */ free: A[]; /** It may use these once the person says yes. */ ask: A[] };

/**
 * Which account of one app a chat uses (accounts canvas, approved 2026-12-28): its own pick, then its project's, then
 * the default, then the first the agents have. A signed-out one stays the answer: work waits for it, since going on
 * as somebody else is never a fallback.
 */
export function pick<A extends Account>(accounts: readonly A[], choices: readonly AccountChoice[], app: string, where: Where): Picked<A> {
  const choice = (key: string) => choices.find((it) => it.app === app && placeKey(it.place) === key);
  const project = where.projectId ? choice(`project:${where.projectId}`) : undefined;
  if (project?.account === null) return { off: true, account: null, free: [], ask: [] };
  const here = accounts.filter((it) => it.enabled && (it.onlyProject === null || it.onlyProject === where.projectId || it.id === project?.account));
  const chosen = [choice(`chat:${where.id}`), project, choice("default")].map((it) => here.find((a) => a.id === it?.account));
  // Work accounts and the person's own need a yes, unless the person put them in this place themselves.
  const free = here.filter((it) => chosen.includes(it) || (it.usedBy === "agents" && it.kind !== "work"));
  return { off: false, account: chosen.find((it) => it !== undefined) ?? free[0] ?? null, free, ask: here.filter((it) => !free.includes(it)) };
}
