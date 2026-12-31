import { useCallback, useEffect, useState } from "react";
import { AskRow, Banner, CommandGroup, CommandItem, CommandList, Command, Icon } from "@unicron/ui";
import type { TaskRepo } from "@warpcore/contracts";
import { GITHUB_URL, nameOfAccount, WorksAsResponse, type ConnectedAppView } from "@warpcore/contracts/connected-apps";
import { z } from "zod";
import { CameBack, Face, useAccountSignIn, WhoUses } from "../settings/connectors/parts";
import { choose, readApps, useApps, type App } from "../settings/connectors/store";
import { wordsFor } from "../settings/models/words";
import { useProjectNames } from "../shell/projects";
import { useToast } from "../shell/toasts";
import { apiRequest } from "./api";
import { githubName } from "./branches";
import { useConversation } from "./conversation-state";

/** Said after a pick, so the chip, its list, and the card all ask again. */
const CHANGED = "warpcore:works-as";
const changed = () => window.dispatchEvent(new Event(CHANGED));

export type WorksAs = WorksAsResponse & { repo: string; app: App; by: ConnectedAppView | null; /** It can't do the work: signed out, or not allowed to change the repo. */ stuck: "signed-out" | "no-access" | null };

/** Whose GitHub account this chat's changes go in as (accounts canvas, "In a chat"). Null with one account: there's nothing to tell apart. */
export function useWorksAs(repo: TaskRepo | null, all = false): WorksAs | null {
  const { session, projectId } = useConversation();
  const state = useApps();
  const app = state && "apps" in state ? state.apps.find((it) => it.url === GITHUB_URL) : undefined;
  const name = repo ? githubName(repo.remote) : null;
  const several = (app?.accounts.length ?? 0) > 1;
  const [answer, setAnswer] = useState<(WorksAsResponse & { repo: string }) | null>(null);
  const read = useCallback(() => {
    if (!name || !several) return;
    const at = new URLSearchParams({ repo: name, ...(session ? { chat: session.id } : {}), ...(projectId ? { project: projectId } : {}), ...(all ? { all: "1" } : {}) });
    return apiRequest(WorksAsResponse, `/connectors/apps/works-as?${at}`).then((it) => ({ ...it, repo: name }), () => null);
  }, [name, several, session?.id, projectId, all]);
  useEffect(() => {
    let turn = 0;
    const again = () => {
      const mine = ++turn;
      void read()?.then((it) => mine === turn && setAnswer(it));
    };
    again();
    window.addEventListener(CHANGED, again);
    // Back from giving access on GitHub.
    window.addEventListener("focus", again);
    return () => {
      turn = -1;
      window.removeEventListener(CHANGED, again);
      window.removeEventListener("focus", again);
    };
  }, [read, state]);
  if (!app || !several || !answer || answer.repo !== name) return null;
  const by = app.accounts.find((it) => it.id === answer.account) ?? null;
  return { ...answer, app, by, stuck: !by ? null : by.state === "needs_signin" ? "signed-out" : answer.can[by.id] === false ? "no-access" : null };
}

const nameIn = (at: WorksAs, account: ConnectedAppView) => nameOfAccount(account, at.app.accounts);

/** On the chip: a small picture of the account, or a warning when it can't do the work. */
export function AccountMark({ repo, onName }: { repo: TaskRepo; onName: (name: string | null) => void }) {
  const at = useWorksAs(repo);
  const name = at?.by ? nameIn(at, at.by) : null;
  const words = name && at?.stuck ? `${name}, which can't change it` : name;
  useEffect(() => {
    onName(words);
    return () => onName(null);
  }, [words, onName]);
  if (!at?.by || !name) return null;
  if (!at.stuck) return <Face account={at.by} name={name} size="sm" />;
  return (
    <span className="inline-flex shrink-0 text-needs-you-fill">
      <Icon name="warning--alt" size="sm" />
    </span>
  );
}

/** The row in the chip's list that leads to the accounts. */
export function WorksAsRow({ at, onOpen }: { at: WorksAs; onOpen: () => void }) {
  return (
    <CommandGroup>
      <CommandItem value="works-as" onSelect={onOpen}>
        {at.by ? <Face account={at.by} name={nameIn(at, at.by)} size="sm" /> : <Icon name="user" />}
        <span className="min-w-0 flex-1 truncate">{at.off ? "GitHub isn't used in this project" : at.by ? `Works as ${nameIn(at, at.by)}` : "Pick an account"}</span>
        <Icon name="chevron--right" size="sm" />
      </CommandItem>
    </CommandGroup>
  );
}

/** Picks an account for this chat, and offers it to the whole project. */
export function usePickForChat() {
  const { session, projectId } = useConversation();
  const toast = useToast();
  return async (login: string, account: string | "default") => {
    if (!session) return;
    const failed = (err: unknown) => toast("Couldn't change the account", { description: wordsFor(err) });
    try {
      await choose(GITHUB_URL, { in: "chat", id: session.id }, account);
      changed();
    } catch (err) {
      return failed(err);
    }
    if (account === "default") return;
    toast(`This chat works as ${login} from here on`, projectId ? { action: { label: "Use in the whole project", onClick: () => void choose(GITHUB_URL, { in: "project", id: projectId }, account).then(changed, failed) } } : undefined);
  };
}

/** "In this chat, work as": the agent picks until the person does. */
export function WorkAsList({ repo, onBack, onDone, onAdd }: { repo: TaskRepo; onBack: () => void; onDone: () => void; onAdd: (app: App) => void }) {
  const at = useWorksAs(repo, true);
  const pick = usePickForChat();
  if (!at) return null;
  const go = (login: string, account: string | "default") => {
    onDone();
    void pick(login, account);
  };
  return (
    <Command label="In this chat, work as" shouldFilter={false}>
      <CommandList>
        <CommandGroup>
          <CommandItem value="back" onSelect={onBack} aria-label="In this chat, work as. Back to repos">
            <Icon name="arrow--left" />
            <span className="min-w-0 flex-1 truncate type-ui-emphasis">In this chat, work as</span>
          </CommandItem>
          <CommandItem value="agent" onSelect={() => go("", "default")} aria-current={at.picked ? undefined : "true"}>
            <Icon name="bot" />
            <span className="min-w-0 flex-1 truncate">Agent picks</span>
            {!at.picked && <Icon name="checkmark" size="sm" />}
          </CommandItem>
          {at.app.accounts.map((it) => {
            const name = nameIn(at, it);
            const using = it.id === at.by?.id;
            const cant = it.state === "needs_signin" ? "Signed out" : at.can[it.id] === false ? `Can't change ${at.repo}` : null;
            const line = cant ?? (using ? "In use now" : null);
            return (
              <CommandItem key={it.id} value={it.id} disabled={cant !== null} onSelect={() => go(name, it.id)} aria-current={at.picked && using ? "true" : undefined}>
                <Face account={it} name={name} size="sm" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{name}</span>
                    <WhoUses usedBy={it.usedBy} />
                  </span>
                  {line && <span className="truncate type-caption text-text-secondary">{line}</span>}
                </span>
                {at.picked && using && <Icon name="checkmark" size="sm" />}
              </CommandItem>
            );
          })}
          <CommandItem value="add" onSelect={() => onAdd(at.app)}>
            <Icon name="add" />
            <span className="min-w-0 flex-1 truncate">Add account</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

/** One more account, for this chat from then on. Outside the chip's list, which closes when the dialog opens. */
export function AddForChat({ app, onClose }: { app: App; onClose: () => void }) {
  const { session, projectId } = useConversation();
  const projects = useProjectNames();
  const [came, setCame] = useState<string | null>(null);
  const signIn = useAccountSignIn((account) => setCame(account.id), { project: projectId ?? undefined, chat: session?.id });
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (started) return;
    setStarted(true);
    void signIn.start(app);
  }, [started, signIn, app]);
  const now = useApps();
  const fresh = (now && "apps" in now ? now.apps.find((it) => it.url === app.url) : undefined) ?? app;
  const name = projectId ? projects.get(projectId) : undefined;
  const close = () => {
    changed();
    onClose();
  };
  // The person gave up on GitHub's page.
  const over = started && !signIn.busy && !signIn.waiting && !signIn.problem && !came;
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (signIn.waiting) setSeen(true);
    else if (seen && over) onClose();
  }, [signIn.waiting, seen, over, onClose]);
  return (
    <>
      {signIn.problem && <Banner tone="critical" size="compact" title={`${app.name} didn't connect`} body={signIn.problem} />}
      {signIn.waiting}
      {came && <CameBack app={fresh} id={came} project={projectId && name ? { id: projectId, name } : undefined} chat={session?.id} onClose={close} onAgain={() => (setCame(null), void signIn.start(fresh))} />}
    </>
  );
}

const Ok = z.object({ ok: z.literal(true) });
const GRANT = "Give it access on GitHub";
const NOT_NOW = "Not now";
/** Chats where the person said not now, until the app is opened again. */
const quiet = new Set<string>();

/**
 * Over the message box: the account this chat works as can't do the work (accounts canvas, "SNDS-Agents can't open
 * snds/fontface"). Its changes wait, so the person shares the repo with it or has the chat work as another.
 */
export function RepoAccountAsk({ repo }: { repo: TaskRepo }) {
  const { session } = useConversation();
  const at = useWorksAs(repo, true);
  const pick = usePickForChat();
  const [, hush] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const signIn = useAccountSignIn(() => {}, { chat: session?.id });
  if (!session || !at?.by || !at.stuck) return null;
  const by = at.by;
  const key = `${session.id} ${by.id} ${at.repo}`;
  if (quiet.has(key)) return null;
  const name = nameIn(at, by);
  // The repo's own account first: it's the one that surely may.
  const other = [...at.app.accounts].sort((a, b) => Number(b.id === at.owner) - Number(a.id === at.owner)).find((it) => it.id !== by.id && at.can[it.id]);
  const share = `Share it with ${name}`;
  const instead = other && `Work as ${nameIn(at, other)} in this chat`;
  const fix = at.stuck === "signed-out" ? "Reconnect" : at.owner && at.owner !== by.id ? share : at.grant ? GRANT : null;
  const run = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await apiRequest(Ok, `/connectors/apps/${by.id}/share`, { repo: at.repo });
      await readApps();
      changed();
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  const onChoose = (label: string) => {
    if (busy || signIn.busy) return;
    if (label === NOT_NOW) {
      quiet.add(key);
      hush((n) => n + 1);
    } else if (label === GRANT) window.open(at.grant!, "_blank", "noopener");
    else if (label === share) void run();
    else if (label === "Reconnect") void signIn.start(at.app, by);
    else if (other) void pick(nameIn(at, other), other.id);
  };
  return (
    <div data-account-ask="" aria-busy={busy || undefined} className="rule-box mb-3 min-w-0 overflow-hidden rounded-lg">
      <AskRow
        question={at.stuck === "signed-out" ? `${name} is signed out of GitHub` : `${name} can't change ${at.repo}`}
        choices={[...(fix ? [{ label: fix, recommended: true }] : []), ...(instead ? [{ label: instead }] : []), { label: NOT_NOW }]}
        onChoose={onChoose}
      />
      {(problem ?? signIn.problem) && <Banner tone="critical" size="compact" title="That didn't change" body={(problem ?? signIn.problem)!} />}
      {signIn.waiting}
    </div>
  );
}
