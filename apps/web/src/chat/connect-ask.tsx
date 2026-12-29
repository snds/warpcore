import { CONNECTED, connectVerb, GO_ON, NOT_NOW, type Question } from "@warpcore/contracts/question";
import type { ConnectNeed } from "@warpcore/contracts/question";
import { appKey, pickAccount } from "@warpcore/contracts/connected-apps";
import { AskRow, Banner, Button, Icon, IconButton, ListRow, StatusOrb } from "@unicron/ui";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CameBack, useAccountSignIn, useReturned } from "../settings/connectors/parts";
import { choose, useApps, type App } from "../settings/connectors/store";
import { wordsFor } from "../settings/models/words";
import { useProjectNames } from "../shell/projects";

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

  const appOf = (need: ConnectNeed): App => world?.apps.find((it) => it.url === need.app) ?? { key: appKey(need.app), url: need.app, name: need.name, accounts: [] };
  const standing = (need: ConnectNeed) => {
    const picked = pickAccount(appOf(need).accounts, world?.choices ?? [], need.app, { id: chat ?? "", projectId: ask.project });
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
  const told = useRef(false);
  useEffect(() => {
    if (!done || told.current) return;
    told.current = true;
    onAnswer(CONNECTED);
  }, [done, onAnswer]);
  if (!state || done) return null;

  const verb = (need: ConnectNeed) => (standing(need).off ? "Use it here" : connectVerb(need));
  const connect = (need: ConnectNeed) => {
    const app = appOf(need);
    setTried(app);
    setProblem(null);
    if (standing(need).off && ask.project) choose(app.url, { in: "project", id: ask.project }, "default").catch((err: unknown) => setProblem(wordsFor(err)));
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
          choices={can ? [{ label: verb(only!), recommended: true }, { label: NOT_NOW }] : [{ label: NOT_NOW }]}
          onChoose={(label) => (label === NOT_NOW ? onAnswer(NOT_NOW) : connect(only!))}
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
                leading={<Icon name={ready ? "checkmark" : "plug"} tone="muted" />}
                title={need.account ? `${need.name}: ${need.account.name}` : need.name}
                detail={ready ? CONNECTED : need.why}
                action={
                  can && !ready ? (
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
