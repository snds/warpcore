import { useEffect, useRef, useState } from "react";
import { AdaptiveDialog, Avatar, AvatarFallback, Badge, Banner, Button, ConfirmDialog, ConfirmDialogConsequence, ConfirmDialogConsequences, Icon, ListRow, RadioGroup, RadioRow, SectionHeader, SegmentedToggle, SegmentedToggleItem, Skeleton, TextField } from "@unicron/ui";
import { AccountKind, AccountUse, AddAppResponse, GITHUB_URL, nameOfAccount, ReachResponse, type AccountChoice, type ConnectedAppView } from "@warpcore/contracts/connected-apps";
import { apiRequest } from "../../chat/api";
import { initialsOf } from "../../shell/profile";
import { onThisComputer, useProjectNames } from "../../shell/projects";
import { RowGroup } from "../../shell/row-group";
import { useViewer } from "../../shell/status";
import { WaitForSignIn } from "../connected-apps";
import { Choice } from "../integrations/shared";
import { openSignIn, signsInOutside } from "../../shell/open-sign-in";
import { wordsFor } from "../models/words";
import { changeAccount, choose, pickedIn, readApps, removeAccounts, usedIn, type App } from "./store";

/** Whose account it is, as a picture: a person's initials, or an agent. */
export const Face = ({ account, name, size }: { account: Pick<ConnectedAppView, "usedBy">; name: string; size?: "default" | "sm" | "lg" }) => (
  <Avatar size={size}>
    <AvatarFallback>{account.usedBy === "agents" ? <Icon name="bot" size={size === "sm" ? "sm" : undefined} /> : initialsOf(name)}</AvatarFallback>
  </Avatar>
);
export const WhoUses = ({ usedBy }: { usedBy: AccountUse }) => <Badge tone={usedBy === "agents" ? "live" : "neutral"}>{usedBy === "agents" ? "Agents" : "You"}</Badge>;
export const KIND_WORDS: Record<AccountKind, string> = { personal: "Personal", work: "Work" };

export const KindToggle = ({ value, onChange }: { value: AccountKind | null; onChange: (next: AccountKind) => void }) => (
  <SegmentedToggle aria-label="Personal or work" value={value ?? "personal"} onValueChange={(next) => onChange(AccountKind.parse(next))}>
    {AccountKind.options.map((it) => (
      <SegmentedToggleItem key={it} value={it}>
        {KIND_WORDS[it]}
      </SegmentedToggleItem>
    ))}
  </SegmentedToggle>
);

/**
 * Signs in to one more account, and gives back the one that came, or to one of them again. In the desktop app the page
 * opens in the person's browser and this waits; on a server the page goes there and comes back with `?account=`.
 */
export function useAccountSignIn(onAdded: (account: ConnectedAppView) => void, { project, chat }: { project?: string; chat?: string } = {}) {
  const here = onThisComputer(useViewer());
  const [wait, setWait] = useState<{ app: App; at: string; code?: string; again: boolean; before: Map<string, string> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const start = async (app: App, again?: ConnectedAppView) => {
    setBusy(true);
    setProblem(null);
    try {
      const answer = again ? await apiRequest(AddAppResponse, `/connectors/apps/${again.id}/sign-in`, { project, chat }) : await apiRequest(AddAppResponse, "/connectors/apps", { url: app.url, another: true, project: app.accounts.length ? project : undefined, chat });
      if ("signIn" in answer) {
        if (here || answer.code || signsInOutside()) setWait({ app, at: answer.signIn, code: answer.code, again: again !== undefined, before: new Map(app.accounts.map((it) => [it.id, it.changedAt])) });
        // With a code to type, the page opens from the dialog, beside the code.
        if (!answer.opened && !answer.code) void openSignIn(answer.signIn);
      } else {
        await readApps();
        if (!again) onAdded(answer.app);
      }
    } catch (err) {
      setProblem(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };
  const came = useRef<ConnectedAppView | undefined>(undefined);
  const waiting = wait && (
    <WaitForSignIn
      name={wait.app.name}
      code={wait.code}
      page={here || !wait.code ? undefined : wait.at}
      done={async () => {
        const now = (await readApps()).find((it) => it.url === wait.app.url);
        came.current = now?.accounts.find((it) => it.state === "connected" && wait.before.get(it.id) !== it.changedAt);
        return came.current !== undefined;
      }}
      onClose={() => setWait(null)}
      onDone={() => {
        setWait(null);
        if (came.current && !wait.again) onAdded(came.current);
      }}
      onAgain={() => void openSignIn(wait.at)}
    />
  );
  return { start, busy, problem, waiting };
}

/** The account a server's sign-in came back with. Taken out of the address, so a reload doesn't ask again. */
export function useReturned() {
  const [id, setId] = useState(() => new URLSearchParams(window.location.search).get("account"));
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("account")) return;
    url.searchParams.delete("account");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
  }, []);
  return [id, setId] as const;
}

type InProject = { id: string; name: string };
/** What a sign-in came back with: a new account to say more about, or one that's here already. */
export function CameBack({ app, id, project, chat, onClose, onAgain }: { app: App; id: string; project?: InProject; /** Asked for in this chat, which uses it from then on. */ chat?: string; onClose: () => void; onAgain: () => void }) {
  const account = app.accounts.find((it) => it.id === id);
  if (!account) return null;
  if (account.addedAt === account.changedAt) return app.accounts.length > 1 ? <NewAccount app={app} account={account} project={project} chat={chat} onClose={onClose} /> : null;
  return account.state === "connected" ? (
    <SameAccount
      app={app}
      account={account}
      onClose={onClose}
      onAgain={() => {
        onClose();
        onAgain();
      }}
    />
  ) : null;
}

/** Who uses it, before anything does; from a project, whether it's for that one alone. Leaving signs out of it again. */
function NewAccount({ app, account, project, chat, onClose }: { app: App; account: ConnectedAppView; project?: InProject; chat?: string; onClose: () => void }) {
  const [everywhere, setEverywhere] = useState(false);
  const [usedBy, setUsedBy] = useState<AccountUse>("agents");
  const [kind, setKind] = useState<AccountKind>("personal");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await work();
      onClose();
    } catch (err) {
      setProblem(wordsFor(err));
      setBusy(false);
    }
  };
  const leave = () => void run(() => removeAccounts([account]));
  const add = () => {
    setAsked(true);
    if (!account.account && !name.trim()) return;
    const named = account.account ? {} : { account: name.trim() };
    void run(async () => {
      await changeAccount(account.id, project ? { usedBy: "agents", onlyProject: everywhere ? null : project.id, ...named } : { usedBy, kind, ...named });
      if (chat) await choose(app.url, { in: "chat", id: chat }, account.id);
      else if (project) await choose(app.url, { in: "project", id: project.id }, account.id);
    });
  };
  return (
    <AdaptiveDialog
      open
      size="form"
      title={account.account ? `Add ${account.account}?` : `Add this ${app.name} account?`}
      onOpenChange={(open) => !open && leave()}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={leave}>
            Cancel
          </Button>
          <Button loading={busy} onClick={add}>
            Add account
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!account.account && <TextField label="Name" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} error={asked && !name.trim() ? "Enter a name." : undefined} />}
        {project ? (
        <section aria-label="Use it in" className="flex flex-col gap-1">
          <SectionHeader title="Use it in" level={2} />
          <div className="row-group">
            <RadioGroup aria-label="Use it in" value={everywhere ? "every" : "this"} onValueChange={(next) => setEverywhere(next === "every")}>
              <RadioRow value="this" rule="none" label={project.name} />
              <RadioRow value="every" rule="none" label="Every project" />
            </RadioGroup>
          </div>
        </section>
        ) : (
        <>
        <section aria-label="Who uses it" className="flex flex-col gap-1">
          <SectionHeader title="Who uses it" level={2} />
          <div className="row-group">
          <RadioGroup aria-label="Who uses it" value={usedBy} onValueChange={(next) => setUsedBy(AccountUse.parse(next))}>
            <RadioRow value="agents" rule="none" label="Your agents" description="For the work they do in chats, threads, and automations" />
            <RadioRow value="you" rule="none" label="You" description="Only for what you need to approve yourself" />
          </RadioGroup>
          </div>
        </section>
        <RowGroup label="Kind" title="Kind">
          <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="portfolio" tone="muted" />} title="Personal or work" action={<KindToggle value={kind} onChange={setKind} />} />
        </RowGroup>
        </>
        )}
        {problem && <Banner tone="critical" size="compact" title="That didn't change" body={problem} />}
      </div>
    </AdaptiveDialog>
  );
}

/** The browser was still signed in to an account that's here already. */
function SameAccount({ app, account, onClose, onAgain }: { app: App; account: ConnectedAppView; onClose: () => void; onAgain: () => void }) {
  const name = nameOfAccount(account, app.accounts);
  return (
    <AdaptiveDialog
      open
      size="question"
      title={`${app.name} signed you in as ${name} again`}
      description={`On ${app.name}'s page, pick or add the other account.`}
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onAgain}>Try again</Button>
        </>
      }
    />
  );
}

const namesOf = (app: App) => Object.fromEntries(app.accounts.map((it) => [it.id, nameOfAccount(it, app.accounts)]));

const SHOWN = 5;
/** The repos a GitHub account can open, and which it may change. */
export function Reach({ account }: { account: ConnectedAppView }) {
  const [reach, setReach] = useState<ReachResponse | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    const read = () => apiRequest(ReachResponse, `/connectors/apps/${account.id}/repos`).then((it) => live && (setReach(it), setProblem(null)), (err: unknown) => live && setProblem(wordsFor(err)));
    void read();
    // Back from picking repos on GitHub.
    window.addEventListener("focus", read);
    return () => {
      live = false;
      window.removeEventListener("focus", read);
    };
  }, [account.id]);
  if (problem) return <Banner tone="warning" size="compact" title="Its repos couldn't be read" body={problem} />;
  if (!reach) return <Skeleton variant="row" />;
  const rest = reach.repos.length - SHOWN;
  return (
    <RowGroup label="Can reach" title="Can reach">
      {reach.repos.length === 0 && <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="git--repo" tone="muted" />} title="No repos" />}
      {(all ? reach.repos : reach.repos.slice(0, SHOWN)).map((it) => (
        <ListRow key={it.repo} role="listitem" size="compact" metaStyle="plain" leading={<Icon name="git--repo" tone="muted" />} title={it.repo} action={<span className="type-meta text-text-secondary">{it.change ? "Can change" : "Can read"}</span>} />
      ))}
      {!all && rest > 0 && <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="chevron--down" tone="muted" />} title={`Show ${rest}${reach.more ? " or more" : ""} more`} onClick={() => setAll(true)} />}
      {reach.grant && <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="launch" tone="muted" />} title="Pick repos on GitHub" onClick={() => window.open(reach.grant, "_blank", "noopener")} />}
    </RowGroup>
  );
}

/** Which account each project uses. A pick applies as it's made. */
export function ProjectPicks({ app, choices, onClose }: { app: App; choices: readonly AccountChoice[]; onClose: () => void }) {
  const projects = useProjectNames();
  const [problem, setProblem] = useState<string | null>(null);
  const usual = usedIn(app, choices, null);
  return (
    <AdaptiveDialog open size="form" title={`${app.name} in your projects`} onOpenChange={(open) => !open && onClose()} footer={<Button onClick={onClose}>Done</Button>}>
      <div className="flex flex-col gap-4">
        <RowGroup label="Projects">
          {[...projects].map(([id, name]) => {
            const at = pickedIn(choices, app.url, id);
            // One kept for another project can't be picked here.
            const offered = app.accounts.filter((it) => it.onlyProject === null || it.onlyProject === id || it.id === at);
            return (
              <ListRow
                key={id}
                role="listitem"
                size="compact" metaStyle="plain"
                leading={<Icon name="folder" tone="muted" />}
                title={name}
                action={
                  <Choice
                    label={`Account in ${name}`}
                    value={at}
                    words={{ default: usual ? `Default: ${nameOfAccount(usual, app.accounts)}` : "Default", ...Object.fromEntries(offered.map((it) => [it.id, nameOfAccount(it, app.accounts)])), none: "None" }}
                    onChange={(next) => {
                      setProblem(null);
                      choose(app.url, { in: "project", id }, next).catch((err: unknown) => setProblem(wordsFor(err)));
                    }}
                  />
                }
              />
            );
          })}
        </RowGroup>
        {problem && <Banner tone="critical" size="compact" title="That didn't change" body={problem} />}
      </div>
    </AdaptiveDialog>
  );
}

/** Removing one of several: whatever uses it is shown, and gets another or none. */
export function RemoveAccount({ app, account, choices, onClose, onRemoved }: { app: App; account: ConnectedAppView; choices: readonly AccountChoice[]; onClose: () => void; onRemoved: () => void }) {
  const here = onThisComputer(useViewer());
  const projects = useProjectNames();
  const rest = app.accounts.filter((it) => it.id !== account.id);
  const using = [...projects].filter(([id]) => pickedIn(choices, app.url, id) === account.id);
  const usual = usedIn(app, choices, null)?.id === account.id;
  const [instead, setInstead] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  // Asked for by name: a default never moves to somebody else unseen.
  const next = usedIn({ ...app, accounts: rest }, choices, null);
  const names = namesOf(app);
  const words = (id: string | null) => Object.fromEntries(rest.filter((it) => it.onlyProject === null || it.onlyProject === id).map((it) => [it.id, names[it.id]!]));
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Remove ${names[account.id]}?`}
      confirmLabel="Remove"
      tone="destructive"
      error={error ?? undefined}
      onConfirm={async () => {
        setError(null);
        try {
          for (const [id] of using) if (instead[id]) await choose(app.url, { in: "project", id }, instead[id]);
          const usually = instead.default ?? next?.id;
          if (usual && usually) await choose(app.url, { in: "default" }, usually);
          await removeAccounts([account]);
        } catch (err) {
          setError(wordsFor(err));
          throw err;
        }
        onRemoved();
      }}
    >
      <div className="flex flex-col gap-4">
        {(using.length > 0 || (usual && next)) && (
          <RowGroup label="Instead, use" title="Instead, use">
            {usual && next && <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="plug" tone="muted" />} title="By default" action={<Choice label="By default, instead" value={instead.default ?? next.id} words={words(null)} onChange={(id) => setInstead({ ...instead, default: id })} />} />}
            {using.map(([id, name]) => (
              <ListRow
                key={id}
                role="listitem"
                size="compact" metaStyle="plain"
                leading={<Icon name="folder" tone="muted" />}
                title={name}
                action={<Choice label={`In ${name}, instead`} value={instead[id] ?? "none"} words={{ none: "None", ...words(id) }} onChange={(to) => setInstead({ ...instead, [id]: to === "none" ? "" : to })} />}
              />
            ))}
          </RowGroup>
        )}
        <ConfirmDialogConsequences>
          {app.url === GITHUB_URL && here ? (
            <ConfirmDialogConsequence icon="checkmark">Git on this computer stays signed in.</ConfirmDialogConsequence>
          ) : (
            <>
              <ConfirmDialogConsequence icon="logout">Warpcore signs out and forgets the account.</ConfirmDialogConsequence>
              <ConfirmDialogConsequence icon="checkmark">{`What's in ${app.name} stays.`}</ConfirmDialogConsequence>
            </>
          )}
        </ConfirmDialogConsequences>
      </div>
    </ConfirmDialog>
  );
}
