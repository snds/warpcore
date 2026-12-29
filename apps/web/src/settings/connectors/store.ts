import { useEffect, useSyncExternalStore } from "react";
import { AccountChoicesResponse, appKey, ConnectedAppsResponse, nameOfAccount, pickAccount, type AccountChoice, type AccountPlace, type ChangeAppRequest, ConnectedAppView } from "@warpcore/contracts/connected-apps";
import { z } from "zod";
import { apiRequest } from "../../chat/api";
import { settingsPath } from "../../chat/route";
import { namePlaces } from "../integrations/names";
import { wordsFor } from "../models/words";

/** The person's apps, each one's accounts, and which account is used where, for the pages under Connectors. */
export type App = { key: string; url: string; name: string; accounts: ConnectedAppView[] };
type State = { available: boolean; apps: App[]; choices: AccountChoice[] } | { failed: string } | null;
let state: State = null;
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** One app for each address, with its accounts in the order they came. */
export function byApp(all: readonly ConnectedAppView[]): App[] {
  return [...new Set(all.map((it) => it.url))].map((url) => {
    const accounts = all.filter((it) => it.url === url);
    return { key: appKey(url), url, name: accounts[0]!.name, accounts };
  });
}
export const appPath = (app: Pick<App, "key">) => settingsPath("connectors", app.key);
export const accountPath = (account: Pick<ConnectedAppView, "id">) => settingsPath("connectors", account.id);

export async function readApps(): Promise<App[]> {
  try {
    const [{ available, apps: all }, { choices }] = await Promise.all([apiRequest(ConnectedAppsResponse, "/connectors/apps"), apiRequest(AccountChoicesResponse, "/connectors/apps/choices")]);
    const apps = byApp(all);
    namePlaces(apps.flatMap((app) => [[app.key, { name: app.name }] as const, ...app.accounts.map((it) => [it.id, { name: nameOfAccount(it, app.accounts), parent: { label: app.name, href: appPath(app) } }] as const)]));
    set({ available, apps, choices });
    return apps;
  } catch (err) {
    // A list that's there stays; the next read may answer.
    if (!state || "failed" in state) set({ failed: wordsFor(err) });
    return state && "apps" in state ? state.apps : [];
  }
}
export function useApps(): State {
  const now = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => void readApps(), []);
  return now;
}

const Changed = z.object({ app: ConnectedAppView });
const Ok = z.object({ ok: z.literal(true) });
export async function changeAccount(id: string, change: z.infer<typeof ChangeAppRequest>): Promise<void> {
  await apiRequest(Changed, `/connectors/apps/${id}`, change, "PATCH");
  await readApps();
}
export async function removeAccounts(accounts: readonly Pick<ConnectedAppView, "id">[]): Promise<void> {
  try {
    for (const { id } of accounts) await apiRequest(Ok, `/connectors/apps/${id}`, undefined, "DELETE");
  } finally {
    await readApps();
  }
}

/** `default`: whatever it is by default. `none`: the app isn't used there. */
export type Pick_ = string | "default" | "none";
export const pickedIn = (choices: readonly AccountChoice[], url: string, projectId: string): Pick_ => {
  const one = choices.find((it) => it.app === url && it.place.in === "project" && it.place.id === projectId);
  return one ? (one.account ?? "none") : "default";
};
export async function choose(url: string, place: AccountPlace, pick: Pick_): Promise<void> {
  await apiRequest(AccountChoicesResponse, "/connectors/apps/choices", { app: url, place, ...(pick === "default" ? {} : { account: pick === "none" ? null : pick }) }, "PUT");
  await readApps();
}
/** The account a project uses, or with no project, the default. */
export const usedIn = (app: App, choices: readonly AccountChoice[], projectId: string | null) => pickAccount(app.accounts.map((it) => ({ ...it, enabled: true })), choices, app.url, { id: "", projectId }).account;
