import { CONNECTED, connectVerb, GO_ON, NOT_NOW, onlyHere, USE_IT, type Question } from "@warpcore/contracts/question";
import type { ConnectNeed } from "@warpcore/contracts/question";
import { addedByHand } from "@warpcore/contracts/chat-integration";
import { appKey, pickAccount } from "@warpcore/contracts/connected-apps";
import { AskRow, Banner, Button, Icon, IconButton, ListRow, StatusOrb } from "@unicron/ui";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CameBack, useAccountSignIn, useReturned } from "../settings/connectors/parts";
import { choose, useApps, type App } from "../settings/connectors/store";
import { wordsFor } from "../settings/models/words";
import { useIntegrations } from "../settings/integrations/store";
import { useProjectNames } from "../shell/projects";
import { useConversation } from "./conversation-state";
import { giveProject, integrationIsHere } from "./tool-store";

type Props = {
  question: string;
  ask: NonNullable<Question["connect"]>;
  /** The chat it's in, which uses what's added here. */
  chat?: string;
  source?: ReactNode;
  openLabel?: string;
  onOpen?: () => void;
  onAnswer: (label: string) => void;
};

/**
 * What work can't go on without (accounts canvas, "It checks first, and asks for everything missing at once"). Each is
 * connected here, and the chat goes on by itself once none is missing, wherever the person did it.
 */
export function ConnectAsk({ question, ask, chat, source, openLabel, onOpen, onAnswer }: Props) {
  const state = useApps();
  const projects = useProjectNames();
  const [came, setCame] = useReturned();
  const [tried, setTried] = useState<App | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const signIn = useAccountSignIn((account) => setCame(account.id), { project: ask.project ?? undefined, chat });
  const titleId = useId();
  const world = state && "apps" in state ? state : null;
  const { sessions, session, changeSession } = useConversation();
  const added = (session?.id === chat ? session : sessions.find((it) => it.id === chat))?.added;
  const integrations = useIntegrations().data?.integrations;
  /** Which way the person said yes, for the answer once it's done. */
  const said = useRef<string>(undefined);

  const appOf = (need: ConnectNeed): App => world?.apps.find((it) => it.url === need.app) ?? { key: appKey(need.app), url: need.app, name: need.name, accounts: [] };
  const standing = (need: ConnectNeed) => {
    if (need.integration) {
      const it = integrations?.find((one) => one.id === need.integration);
      const done = Boolean(it && (integrationIsHere(it, ask.project) || addedByHand(added, "integration", it.id)));
      return { off: !done, there: undefined, done };
    }
    const picked = pickAccount(appOf(need).accounts, world?.choices ?? [], need.app, { id: chat ?? "", projectId: ask.project, added });
    const there = need.account
      ? appOf(need).accounts.find((it) => it.id === need.account!.id)
      : need.had.length
        ? picked.free.find((it) => !need.had.includes(it.id))
        : picked.account;
    return { off: picked.off, there, done: !picked.off && there?.state === "connected" };
  };
  const back = came ? world?.apps.find((app) => app.accounts.some((it) => it.id === came)) : undefined;
  const fresh = back?.accounts.find((it) => it.id === came);
  // A new account counts once the person has said who uses it.
  const deciding = Boolean(back && fresh && (back.accounts.length > 1 || fresh.addedAt !== fresh.changedAt));
  const done = world !== null && !deciding && ask.needs.every((need) => standing(need).done);
  const lone = ask.needs.length === 1 && Boolean(ask.needs[0]!.outOf);
  const told = useRef(false);
  useEffect(() => {
    if (!done || told.current) return;
    told.current = true;
    onAnswer(lone ? (said.current ?? USE_IT) : CONNECTED);
  }, [done, lone, onAnswer]);
  if (!state || done) return null;

  /** In use here, and signed out: what's left is to sign in to it again. */
  const signedOut = (need: ConnectNeed) => (!need.integration && need.outOf && standing(need).there?.state === "needs_signin" ? standing(need).there : undefined);
  const verb = (need: ConnectNeed) => (signedOut(need) ? "Reconnect" : need.outOf ? USE_IT : standing(need).off ? "Use it here" : connectVerb(need));
  const connect = (need: ConnectNeed, here = false) => {
    const app = appOf(need);
    setTried(app);
    setProblem(null);
    const wrong = (err: unknown) => setProblem(wordsFor(err));
    const again = signedOut(need);
    if (again) {
      if (!signIn.busy) void signIn.start(app, again);
    } else if (need.outOf && ask.project) {
      const tool = need.integration ? ({ kind: "integration", id: need.integration } as const) : ({ kind: "app", id: need.app } as const);
      if (here && chat) changeSession(chat, { add: { ...tool, name: need.name } }).catch(wrong);
      else giveProject(tool, { id: ask.project, name: need.outOf }, { apps: world?.apps ?? [], choices: world?.choices ?? [], integrations: integrations ?? [] }).catch(wrong);
    } else if (standing(need).off && ask.project) choose(app.url, { in: "project", id: ask.project }, "default").catch(wrong);
    else if (!signIn.busy) void signIn.start(app, need.account && app.accounts.find((it) => it.id === need.account!.id));
  };
  // Without a list to connect to, such as on a server that can't keep a sign-in, there's nothing to press.
  const can = world?.available === true;
  const name = ask.project ? projects.get(ask.project) : undefined;
  const wrong = problem ?? signIn.problem;
  const [only] = ask.needs;
  const rest = (
    <>
      {wrong && <Banner tone="critical" size="compact" title={`${tried?.name ?? "It"} didn't connect`} body={wrong} />}
      {signIn.waiting}
      {back && came && <CameBack app={back} id={came} project={ask.project && name ? { id: ask.project, name } : undefined} chat={chat} onClose={() => setCame(null)} onAgain={() => (setTried(back), void signIn.start(back))} />}
    </>
  );
  if (ask.needs.length === 1)
    return (
      <div data-question="" aria-busy={signIn.busy || undefined} className="flex min-w-0 flex-col">
        <AskRow
          question={question}
          source={source ?? only!.why}
          choices={can || only!.integration ? [{ label: verb(only!), recommended: true }, ...(lone && chat && !signedOut(only!) ? [{ label: onlyHere(ask.thread) }] : []), { label: NOT_NOW }] : [{ label: NOT_NOW }]}
          onChoose={(label) => {
            if (label === NOT_NOW) return onAnswer(NOT_NOW);
            if (lone && !signedOut(only!)) said.current = label;
            connect(only!, label === onlyHere(ask.thread));
          }}
          openLabel={openLabel}
          onOpen={onOpen}
        />
        {rest}
      </div>
    );
  return (
    <div data-question="" role="group" aria-labelledby={titleId} aria-busy={signIn.busy || undefined} className="flex min-w-0 flex-col">
      <div className="flex min-w-0 items-start gap-2 p-3">
        <span className="flex h-5 w-3 shrink-0 items-center justify-center">
          <StatusOrb state="needs-you" size="xs" tooltip={false} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p id={titleId} className="type-ui-emphasis text-text-body">
            {question}
          </p>
          {source && <p className="type-caption text-text-secondary">{source}</p>}
        </div>
        {onOpen && <IconButton icon="launch" label={openLabel ?? "Open"} size="icon-sm" onClick={onOpen} />}
      </div>
      <div role="list" aria-label="Missing">
        {ask.needs.map((need) => {
          const ready = standing(need).done;
          return (
            <div key={`${need.app} ${need.account?.id ?? ""}`} role="listitem" className="rule-t">
              <ListRow
                size="compact"
                leading={<Icon name={ready ? "checkmark" : need.integration ? "cube" : "plug"} tone="muted" />}
                title={need.account ? `${need.name}: ${need.account.name}` : need.name}
                detail={ready ? CONNECTED : need.why}
                action={
                  (can || need.integration) && !ready ? (
                    <Button size="sm" variant="secondary" aria-label={`${verb(need)}: ${need.name}`} disabled={signIn.busy} onClick={() => connect(need)}>
                      {verb(need)}
                    </Button>
                  ) : undefined
                }
              />
            </div>
          );
        })}
      </div>
      <div className="rule-t flex flex-wrap gap-2 p-3">
        <Button size="sm" variant="secondary" onClick={() => onAnswer(GO_ON)}>
          {GO_ON}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onAnswer(NOT_NOW)}>
          {NOT_NOW}
        </Button>
      </div>
      {rest}
    </div>
  );
}
