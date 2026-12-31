import { useEffect, useState, useSyncExternalStore } from "react";
import { Banner, Button, Icon, ListRow } from "@unicron/ui";
import { AddAppResponse, appKey, ConnectedAppsResponse, type ConnectedAppView } from "@warpcore/contracts/connected-apps";
import type { Integration, IntegrationPart } from "@warpcore/contracts/integrations";
import { z } from "zod";
import { apiRequest } from "../../chat/api";
import { settingsPath } from "../../chat/route";
import { openSignIn, signsInOutside } from "../../shell/open-sign-in";
import { navigate } from "../../shell/navigation";
import { onThisComputer } from "../../shell/projects";
import { RowGroup } from "../../shell/row-group";
import { useViewer } from "../../shell/status";
import { WaitForSignIn } from "../connected-apps";
import { wordsFor } from "../models/words";

/**
 * The accounts integrations use (canvas approved 2026-12-27, "Signing in"). A hosted connection is one of the person's
 * connected apps, matched by its address, so it's signed in to once and shows in Connectors too.
 */
type Accounts = { available: boolean; apps: ConnectedAppView[] };
let accounts: Accounts | null = null;
const listeners = new Set<() => void>();
const set = (next: Accounts) => {
  accounts = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
async function read(): Promise<ConnectedAppView[]> {
  const next = await apiRequest(ConnectedAppsResponse, "/connectors/apps");
  set(next);
  return next.apps;
}
/** One read, however many rows ask at once. */
let reading: Promise<unknown> | null = null;
export function useAccounts(needed: boolean): Accounts | null {
  const now = useSyncExternalStore(subscribe, () => accounts, () => accounts);
  useEffect(() => {
    // It may have been signed in to, or out of, on another page.
    if (needed)
      reading ??= read()
        .catch(() => undefined)
        .finally(() => (reading = null));
  }, [needed]);
  return now;
}

/** The connections an integration signs in for. */
export const hosted = (i: Integration): IntegrationPart[] => i.parts.filter((p) => p.kind === "connection" && p.url && p.on && !p.held);
/** Several accounts are kept in Connectors, where each has its own page. */
export const severalOf = (part: IntegrationPart, all: Accounts | null) => (all?.apps.filter((a) => a.url === part.url).length ?? 0) > 1;
export type AccountState = "in" | "out" | "none";
export function accountOf(part: IntegrationPart, all: Accounts | null): AccountState | null {
  if (!part.url || !all?.available) return null;
  const mine = all.apps.filter((a) => a.url === part.url);
  return !mine.length ? "none" : mine.some((a) => a.state === "connected") ? "in" : "out";
}

const Ok = z.object({ ok: z.literal(true) });
const signOut = async (url: string) => {
  const mine = accounts?.apps.filter((a) => a.url === url) ?? [];
  // Several were put there by the person, for more than this.
  const app = mine.length === 1 ? mine[0] : undefined;
  if (app) await apiRequest(Ok, `/connectors/apps/${app.id}`, undefined, "DELETE");
  await read();
};
/** Removing an integration signs out of what only it used. */
export async function signOutOf(gone: Integration, rest: readonly Integration[]): Promise<void> {
  const kept = new Set(rest.filter((i) => i.id !== gone.id).flatMap((i) => i.parts.map((p) => p.url)));
  for (const part of gone.parts) if (part.url && !kept.has(part.url)) await signOut(part.url);
}

/** Starts a sign-in and waits for it. On a server it goes to the page itself, and comes back here. */
export function useSignIn(i: Integration | undefined, chat?: string) {
  const here = onThisComputer(useViewer());
  const [wait, setWait] = useState<{ part: IntegrationPart; at: string; before: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const start = async (part: IntegrationPart) => {
    setBusy(part.id);
    setProblem(null);
    try {
      const answer = await apiRequest(AddAppResponse, "/connectors/apps", { url: part.url, integration: i?.id, chat });
      if ("signIn" in answer) {
        if (here || signsInOutside()) setWait({ part, at: answer.signIn, before: (accounts?.apps ?? []).filter((a) => a.url === part.url).map((a) => a.changedAt) });
        void openSignIn(answer.signIn);
      } else await read();
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(null);
    }
  };
  const waiting = wait && (
    <WaitForSignIn
      name={i?.name ?? wait.part.name}
      done={async () => (await read()).some((a) => a.url === wait.part.url && a.state === "connected" && !wait.before.includes(a.changedAt))}
      onClose={() => setWait(null)}
      onDone={() => setWait(null)}
      onAgain={() => void openSignIn(wait.at)}
    />
  );
  return { start, busy, problem, waiting };
}

/** Its account: signed in, signed out, or not yet. */
export function Account({ i, all }: { i: Integration; all: Accounts | null }) {
  const { start, busy, problem, waiting } = useSignIn(i);
  const [leaving, setLeaving] = useState(false);
  const [stuck, setStuck] = useState<string | null>(null);
  const parts = hosted(i).filter((p) => accountOf(p, all) !== null);
  if (parts.length === 0) return null;
  const leave = async (url: string) => {
    setLeaving(true);
    setStuck(null);
    try {
      await signOut(url);
    } catch (err) {
      setStuck(wordsFor(err));
    } finally {
      setLeaving(false);
    }
  };
  return (
    <>
      <RowGroup label="Account" title="Account">
        {parts.map((p) => {
          const state = accountOf(p, all)!;
          const several = parts.length > 1;
          const name = several ? ` ${p.name}` : "";
          return (
            <ListRow
              key={p.id}
              role="listitem"
              size="compact" metaStyle="plain"
              leading={<Icon name="user" tone="muted" />}
              title={several ? p.name : { in: "Connected", out: "Signed out", none: "Not connected" }[state]}
              status={several ? { in: "Connected", out: "Signed out", none: "Not connected" }[state] : undefined}
              action={
                severalOf(p, all) ? (
                  <Button size="sm" variant="secondary" aria-label={`Accounts${name}`} onClick={() => navigate(settingsPath("connectors", appKey(p.url!)))}>
                    Accounts
                  </Button>
                ) : state === "in" ? (
                  <Button size="sm" variant="secondary" aria-label={`Sign out${name}`} loading={leaving} onClick={() => void leave(p.url!)}>
                    Sign out
                  </Button>
                ) : (
                  <Button size="sm" aria-label={`${state === "out" ? "Reconnect" : "Connect"}${name}`} loading={busy === p.id} onClick={() => void start(p)}>
                    {state === "out" ? "Reconnect" : "Connect"}
                  </Button>
                )
              }
            />
          );
        })}
      </RowGroup>
      {(problem ?? stuck) && <Banner tone="critical" size="compact" title={problem ? `${i.name} didn't connect` : "That didn't change"} body={problem ?? stuck!} />}
      {waiting}
    </>
  );
}
