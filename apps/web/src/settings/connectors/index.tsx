import { useEffect, useState } from "react";
import { Banner, Button, EmptyState, Icon, IconTile, ListRow, SegmentedToggle, SegmentedToggleItem, Skeleton, StatusLabel, TextField, ToggleRow, useAppFrame } from "@unicron/ui";
import { AccountUse, nameOfAccount, type AccountChoice, type ConnectedAppView } from "@warpcore/contracts/connected-apps";
import { settingsPath } from "../../chat/route";
import { counted, meta } from "../../shell/format";
import { navigate } from "../../shell/navigation";
import { useProjectNames } from "../../shell/projects";
import { RowChevron, RowGroup } from "../../shell/row-group";
import { RemoveApp, Rules } from "../connected-apps";
import { Choice, Page } from "../integrations/shared";
import { wordsFor } from "../models/words";
import { Face, KIND_WORDS, KindToggle, NewAccount, ProjectPicks, RemoveAccount, SameAccount, useAccountSignIn, WhoUses } from "./parts";
import { accountPath, appPath, changeAccount, choose, pickedIn, readApps, useApps, usedIn, type App } from "./store";

const LIST = settingsPath("connectors");
const NAMED = 3;
/** "Warpcore, Synapse, and 2 more". */
const some = (names: readonly string[]) => (names.length <= NAMED ? names.join(", ") : `${names.slice(0, NAMED).join(", ")}, and ${names.length - NAMED} more`);

/** The account a server's sign-in came back with. Taken out of the address, so a reload doesn't ask again. */
function useReturned() {
  const [id, setId] = useState(() => new URLSearchParams(window.location.search).get("account"));
  useEffect(() => {
    if (window.location.search) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);
  return [id, setId] as const;
}

/** One app: its accounts, which is used where, and what chats may do with it (accounts canvas, approved 2026-12-28). */
function AppPage({ app, choices }: { app: App; choices: readonly AccountChoice[] }) {
  const { phone } = useAppFrame();
  const projects = useProjectNames();
  const [came, setCame] = useReturned();
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<"projects" | "remove" | null>(null);
  const signIn = useAccountSignIn(app, (account) => setCame(account.id));
  const several = app.accounts.length > 1;
  const first = app.accounts[0]!;
  const usual = usedIn(app, choices, null);
  const other = [...projects].filter(([id]) => pickedIn(choices, app.url, id) !== "default");
  const back = came ? app.accounts.find((it) => it.id === came) : undefined;
  const isNew = back !== undefined && back.addedAt === back.changedAt && several;
  const watch = (work: Promise<unknown>) => {
    setProblem(null);
    work.catch((err: unknown) => setProblem(wordsFor(err)));
  };
  const nameIn = (id: string) => {
    const at = pickedIn(choices, app.url, id);
    return at === "none" ? "none" : nameOfAccount(app.accounts.find((it) => it.id === at)!, app.accounts);
  };
  return (
    <Page title={app.name} back={{ href: LIST, label: "Connectors" }}>
      <div className="flex items-center gap-4">
        <IconTile icon="plug" size="m" />
        <h1 className="min-w-0 flex-1 type-title text-text-body">{app.name}</h1>
        <Button variant="secondary" loading={signIn.busy} onClick={() => void signIn.start()}>
          <Icon name="add" />
          Add account
        </Button>
      </div>
      {(signIn.problem ?? problem) && <Banner tone="critical" size="compact" title={signIn.problem ? `${app.name} didn't connect` : "That didn't change"} body={signIn.problem ?? problem!} />}
      {/* The list's own switch isn't on a phone's rows. */}
      {phone && <ToggleRow label="On" checked={first.enabled} onCheckedChange={(enabled) => watch(changeAccount(first.id, { enabled }))} />}
      <RowGroup label={several ? "Accounts" : "Account"} title={several ? "Accounts" : "Account"}>
        {app.accounts.map((it) => {
          const name = several || it.account ? nameOfAccount(it, app.accounts) : "Connected";
          const out = it.state === "needs_signin";
          return (
            <ListRow
              key={it.id}
              role="listitem"
              data-account={it.id}
              metaStyle="plain"
              leading={<Face account={it} name={name} />}
              title={name}
              marks={several ? <WhoUses usedBy={it.usedBy} /> : undefined}
              meta={out ? <StatusLabel state="needs-you">Signed out</StatusLabel> : several ? meta(KIND_WORDS[it.kind ?? "personal"], it.onlyProject && `only in ${projects.get(it.onlyProject) ?? "one project"}`) : undefined}
              onClick={() => navigate(accountPath(it))}
              action={
                out && !phone ? (
                  <Button size="sm" aria-label={`Reconnect ${name}`} onClick={() => void signIn.start(it)}>
                    Reconnect
                  </Button>
                ) : (
                  <RowChevron />
                )
              }
            />
          );
        })}
      </RowGroup>
      {several && (
        <RowGroup label="Which one to use" title="Which one to use">
          <ListRow
            role="listitem"
            size="compact" metaStyle="plain"
            leading={<Icon name="bot" tone="muted" />}
            title="Work your agents do"
            action={
              <Choice
                label="Work your agents do"
                value={usual?.id ?? "none"}
                words={{ ...(usual ? {} : { none: "None" }), ...Object.fromEntries(app.accounts.filter((it) => it.onlyProject === null).map((it) => [it.id, nameOfAccount(it, app.accounts)])) }}
                onChange={(id) => id !== "none" && watch(choose(app.url, { in: "default" }, id))}
              />
            }
          />
          {projects.size > 0 && (
            <ListRow
              role="listitem"
              size="compact" metaStyle="plain"
              leading={<Icon name="folder" tone="muted" />}
              title={other.length ? `Different in ${counted(other.length, "project")}` : "The same in every project"}
              meta={other.length ? some(other.map(([id, name]) => `${name}: ${nameIn(id)}`)) : undefined}
              action={
                <Button size="sm" variant="secondary" aria-label="Change projects" onClick={() => setOpen("projects")}>
                  Change
                </Button>
              }
            />
          )}
        </RowGroup>
      )}
      <Rules title="Chats may" abilities={app.accounts.flatMap((it) => it.abilities).filter((it, n, all) => all.findIndex((one) => one.name === it.name) === n)} rules={first.rules} onChange={(rules) => watch(changeAccount(first.id, { rules }))} />
      <div className="flex">
        <Button variant="ghost-destructive" onClick={() => setOpen("remove")}>
          {`Remove ${app.name}…`}
        </Button>
      </div>
      {signIn.waiting}
      {back && isNew && <NewAccount app={app} account={back} onClose={() => setCame(null)} />}
      {back && !isNew && back.state === "connected" && <SameAccount app={app} account={back} onClose={() => setCame(null)} onAgain={() => (setCame(null), void signIn.start())} />}
      {open === "projects" && <ProjectPicks app={app} choices={choices} onClose={() => setOpen(null)} />}
      {open === "remove" && <RemoveApp name={app.name} accounts={app.accounts} onClose={() => setOpen(null)} onRemoved={() => (navigate(LIST, { replace: true }), void readApps())} />}
    </Page>
  );
}

/** One account: what it's called, who uses it, and where. */
function AccountPage({ app, account, choices }: { app: App; account: ConnectedAppView; choices: readonly AccountChoice[] }) {
  const projects = useProjectNames();
  const several = app.accounts.length > 1;
  const name = nameOfAccount(account, app.accounts);
  const [draft, setDraft] = useState(account.account);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<"projects" | "remove" | null>(null);
  const signIn = useAccountSignIn(app, () => {});
  const watch = (work: Promise<unknown>) => {
    setProblem(null);
    work.catch((err: unknown) => setProblem(wordsFor(err)));
  };
  const rename = () => {
    const next = draft.trim();
    if (!next) return setDraft(account.account);
    if (next !== account.account) watch(changeAccount(account.id, { account: next }));
  };
  const using = [...projects].filter(([id]) => usedIn(app, choices, id)?.id === account.id).map(([, it]) => it);
  const out = account.state === "needs_signin";
  const gone = () => (navigate(several ? appPath(app) : LIST, { replace: true }), void readApps());
  return (
    <Page title={name} back={{ href: appPath(app), label: app.name }}>
      <div className="flex items-center gap-4">
        <Face account={account} name={name} size="lg" />
        <h1 className="min-w-0 flex-1 truncate type-title text-text-body">{name}</h1>
        {several && (
          <SegmentedToggle aria-label="Who uses it" value={account.usedBy} onValueChange={(next) => watch(changeAccount(account.id, { usedBy: AccountUse.parse(next) }))}>
            <SegmentedToggleItem value="you">You</SegmentedToggleItem>
            <SegmentedToggleItem value="agents">Agents</SegmentedToggleItem>
          </SegmentedToggle>
        )}
      </div>
      {(signIn.problem ?? problem) && <Banner tone="critical" size="compact" title={signIn.problem ? `${app.name} didn't connect` : "That didn't change"} body={signIn.problem ?? problem!} />}
      <TextField label="Name" maxLength={80} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === "Enter" && rename()} />
      <RowGroup label="Sign-in" title="Sign-in">
        <ListRow
          role="listitem"
          size="compact" metaStyle="plain"
          leading={<Icon name="user" tone="muted" />}
          title={out ? "Signed out" : "Connected"}
          meta={out ? <StatusLabel state="needs-you">Chats can't use it</StatusLabel> : `Since ${new Date(account.addedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
          action={
            <Button size="sm" variant={out ? "default" : "secondary"} loading={signIn.busy} onClick={() => void signIn.start(account)}>
              Reconnect
            </Button>
          }
        />
        {several && <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="portfolio" tone="muted" />} title="Personal or work" action={<KindToggle value={account.kind} onChange={(kind) => watch(changeAccount(account.id, { kind }))} />} />}
      </RowGroup>
      {several && projects.size > 0 && (
        <RowGroup label="Used by" title="Used by">
          <ListRow
            role="listitem"
            size="compact" metaStyle="plain"
            leading={<Icon name="folder" tone="muted" />}
            title={using.length === projects.size ? "Every project" : using.length ? some(using) : "No projects"}
            action={
              <Button size="sm" variant="secondary" aria-label="Change projects" onClick={() => setOpen("projects")}>
                Change
              </Button>
            }
          />
        </RowGroup>
      )}
      <div className="flex">
        <Button variant="ghost-destructive" onClick={() => setOpen("remove")}>
          Remove account…
        </Button>
      </div>
      {signIn.waiting}
      {open === "projects" && <ProjectPicks app={app} choices={choices} onClose={() => setOpen(null)} />}
      {open === "remove" && (several ? <RemoveAccount app={app} account={account} choices={choices} onClose={() => setOpen(null)} onRemoved={gone} /> : <RemoveApp name={app.name} accounts={app.accounts} onClose={() => setOpen(null)} onRemoved={gone} />)}
    </Page>
  );
}

/** `/settings/connectors/<app or account>`. */
export default function ConnectorPages({ item }: { item: string }) {
  const state = useApps();
  const app = state && "apps" in state ? state.apps.find((it) => it.key === item || it.accounts.some((a) => a.id === item)) : undefined;
  if (app && state && "choices" in state) {
    const account = app.accounts.find((it) => it.id === item);
    return account ? <AccountPage key={item} app={app} account={account} choices={state.choices} /> : <AppPage key={item} app={app} choices={state.choices} />;
  }
  return (
    <Page title="Connector" back={{ href: LIST, label: "Connectors" }}>
      {!state ? (
        <div role="status" aria-label="Loading" className="flex flex-col gap-2">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      ) : "failed" in state ? (
        <EmptyState icon="warning--alt" title="Connectors couldn't be loaded" body={state.failed} actionLabel="Try again" onAction={() => void readApps()} />
      ) : (
        <EmptyState icon="plug" title="This connector isn't here" actionLabel="See your connectors" onAction={() => navigate(LIST)} />
      )}
    </Page>
  );
}
