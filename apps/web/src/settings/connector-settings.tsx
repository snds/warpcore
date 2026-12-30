import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { AdaptiveDialog, Banner, Button, ConfirmDialog, DropdownMenuItem, EmptyState, FilterChip, FilterChipGroup, Icon, type IconName, IconTile, ListRow, RadioGroup, RadioRow, SearchField, SecretField, Skeleton, StatusLabel, Switch, TextField, useAppFrame } from "@unicron/ui";
import { ConnectorsResponse, type ConnectorView, LinearSignInView } from "@warpcore/contracts";
import { AddAppResponse, ConnectedAppsResponse, GITHUB_URL, LISTED_APPS, listedApp, type ConnectedAppView, type FoundApp } from "@warpcore/contracts/connected-apps";
import { z } from "zod";
import { ApiFailure, apiRequest } from "../chat/api";
import { AddApp, AddByAddress, changeApp, RemoveApp, WaitForSignIn } from "./connected-apps";
import { useAccountSignIn } from "./connectors/parts";
import { type App, appPath, byApp } from "./connectors/store";
import { wordsFor } from "./models/words";
import { settingsPath, WORKSPACE_PATH } from "../chat/route";
import { meta } from "../shell/format";
import { connectorsChanged } from "../shell/ftu-setup";
import { useFieldCheck } from "../layout/field-check";
import { navigate } from "../shell/navigation";
import { onThisComputer } from "../shell/projects";
import { RowChevron, RowGroup } from "../shell/row-group";
import { useViewer } from "../shell/status";
import { useGlance } from "../workspace/glance";
import { useWorkspaceRepo } from "./workspace-repo";

const Ok = z.object({ ok: z.literal(true) });

/** The day a sign-in ends, on the viewer's clock (`Dec 25`). */
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** A sign-in that ends soon, or has, says so. The rest is what the app is for and whose sign-in it is. */
function linearLine(c: ConnectorView): ReactNode {
  if (c.state === "expiring" && c.expiresAt) return <StatusLabel state="needs-you">{`Signs out ${day(c.expiresAt)} · issues and projects`}</StatusLabel>;
  if (c.state === "needs_signin" && c.expiresAt) return <StatusLabel state="needs-you">{`Signed out ${day(c.expiresAt)}`}</StatusLabel>;
  if (c.state === "unknown") return <StatusLabel state="idle">Synapse isn't answering</StatusLabel>;
  return meta("Issues and projects", c.source === "synapse" ? "shared with Synapse" : null);
}

/** Only what this page reads of `ToolsHere`, which the web app doesn't download. Desktop app only. */
const GitHubHere = z.object({
  github: z.object({ state: z.enum(["ready", "signed-out", "waiting", "no-git"]), accounts: z.array(z.object({ login: z.string() })), code: z.string().nullable(), canSignIn: z.boolean(), failed: z.boolean() }),
});
type GitHubHere = z.infer<typeof GitHubHere>["github"];
/** How often a sign-in open in the browser is looked at. */
const WAIT_MS = 2_000;

function gitHubLine(it: GitHubHere): ReactNode {
  if (it.state === "ready") return meta("Repos and pull requests", it.accounts.map((a) => a.login).join(", "));
  if (it.state === "waiting") return it.code ? `Type ${it.code} on GitHub's page` : "Finish in your browser";
  if (it.state === "no-git") return "Repos and pull requests. Needs git on this computer.";
  return it.failed ? <StatusLabel state="failed">That sign-in didn't finish</StatusLabel> : "Repos and pull requests";
}

const SignInPage = z.object({ signIn: z.string() });
type LinearTeams = Extract<LinearSignInView, { state: "choose" }>["teams"];

/**
 * Connect Linear: its own sign-in page in the browser, then the team when there are several. The app's details by hand
 * only where that page can't come back (a server Linear doesn't know), or when the person asks (`manual`).
 * `pick`: this page has just come back from there, with a team still to choose.
 */
export function ConnectLinear({ manual = false, pick, onClose, onDone }: { manual?: boolean; pick?: LinearTeams; onClose: () => void; onDone: () => void }) {
  const [page, setPage] = useState<string | null>(null);
  const [teams, setTeams] = useState<LinearTeams | null>(pick ?? null);
  const [at, setAt] = useState<"starting" | "waiting" | "failed" | "manual">(manual ? "manual" : pick ? "waiting" : "starting");
  const [why, setWhy] = useState<string | null>(null);
  const start = async () => {
    setAt("starting");
    setWhy(null);
    try {
      const { signIn } = await apiRequest(SignInPage, "/connectors/linear/sign-in", {});
      setPage(signIn);
      setAt("waiting");
      window.location.assign(signIn);
    } catch (err) {
      setAt(err instanceof ApiFailure && err.status === 409 ? "manual" : "failed");
    }
  };
  const started = useRef(false);
  useEffect(() => {
    if (started.current || at !== "starting") return;
    started.current = true;
    void start();
  }, []);

  if (at === "manual") return <LinearByHand onClose={onClose} onDone={onDone} />;
  if (teams) return <LinearTeam teams={teams} onClose={onClose} onDone={onDone} onOver={() => { setTeams(null); setAt("failed"); }} />;
  if (at === "failed")
    return (
      <AdaptiveDialog
        open
        size="question"
        title="Linear didn't connect"
        description={why ?? "A Linear workspace admin has to approve it."}
        onOpenChange={(open) => !open && onClose()}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void start()}>Try again</Button>
          </>
        }
      />
    );
  return (
    <WaitForSignIn
      name="Linear"
      done={async () => {
        if (at !== "waiting") return false;
        const now = await apiRequest(LinearSignInView, "/connectors/linear/sign-in");
        if (now.state === "choose") setTeams(now.teams);
        if (now.state === "failed") setWhy(now.why ?? null);
        if (now.state === "failed" || now.state === "none") setAt("failed");
        return now.state === "done";
      }}
      onClose={onClose}
      onDone={onDone}
      onAgain={() => page && window.location.assign(page)}
    />
  );
}

/** Which team tasks are filed in. */
function LinearTeam({ teams, onClose, onDone, onOver }: { teams: LinearTeams; onClose: () => void; onDone: () => void; onOver: () => void }) {
  const [team, setTeam] = useState(teams[0]!.key);
  const [busy, setBusy] = useState(false);
  const choose = () => {
    setBusy(true);
    apiRequest(Ok, "/connectors/linear/team", { teamKey: team }).then(onDone, onOver);
  };
  return (
    <AdaptiveDialog
      open
      size="form"
      title="Which team should get the issues?"
      onOpenChange={(open) => !open && !busy && onClose()}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={choose}>
            Connect
          </Button>
        </>
      }
    >
      <RadioGroup aria-label="Linear team" value={team} onValueChange={(next) => setTeam(String(next))}>
        {teams.map(({ key, name }) => (
          <RadioRow key={key} value={key} label={name} />
        ))}
      </RadioGroup>
    </AdaptiveDialog>
  );
}

/** Linear's page for a new app, filled in with what this needs. */
const NEW_LINEAR_APP =
  "https://linear.app/settings/api/applications/new?distribution=private&oauth.client_name=Warpcore&oauth.redirect_uris=http%3A%2F%2F127.0.0.1%3A47310%2Fsigned-in%2Fapp&oauth.grant_types=authorization_code&oauth.grant_types=client_credentials";

/** The person's own Linear OAuth app: its client id and secret, and the team its tasks go to. */
function LinearByHand({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const formId = useId();
  const [draft, setDraft] = useState({ clientId: "", clientSecret: "", teamKey: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { asked, pass } = useFieldCheck(formId);
  const connect = async () => {
    if (busy || !pass(Boolean(draft.clientId.trim() && draft.clientSecret.trim() && draft.teamKey.trim()))) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(Ok, "/connectors/linear", draft);
      onDone();
    } catch (err) {
      setError(wordsFor(err));
      setBusy(false);
    }
  };
  return (
    <AdaptiveDialog
      open
      size="form"
      title="Connect Linear"
      onOpenChange={(open) => !open && !busy && onClose()}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            Connect
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label="Connect Linear"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
      >
        <p className="type-body text-text-secondary">
          <a className="underline" href={NEW_LINEAR_APP} target="_blank" rel="noreferrer noopener">
            Make an app in Linear
          </a>
          , then paste its details here.
        </p>
        <TextField label="Client ID" autoFocus spellCheck={false} autoComplete="off" value={draft.clientId} onChange={(e) => setDraft({ ...draft, clientId: e.target.value })} disabled={busy} required error={asked && !draft.clientId.trim() ? "Enter the client ID." : undefined} />
        <SecretField mode="edit" label="Client secret" value={draft.clientSecret} onChange={(clientSecret) => setDraft({ ...draft, clientSecret })} disabled={busy} required error={asked && !draft.clientSecret.trim() ? "Enter the client secret." : undefined} />
        <TextField label="Team key" placeholder="The letters before each issue number, like ENG" spellCheck={false} autoComplete="off" maxLength={10} value={draft.teamKey} onChange={(e) => setDraft({ ...draft, teamKey: e.target.value.toUpperCase() })} disabled={busy} required error={asked && !draft.teamKey.trim() ? "Enter the team key." : undefined} />
        {error && (
          <p role="alert" className="type-caption text-critical-text">
            {error}
          </p>
        )}
      </form>
    </AdaptiveDialog>
  );
}

export type ConnectorRow = {
  id: string;
  name: string;
  icon: IconName;
  line: ReactNode;
  installed: boolean;
  act?: { label: string; urgent: boolean; busy?: boolean; onClick: () => void };
  /** On or off, for an app that can be paused. */
  power?: { on: boolean; onChange: (on: boolean) => void };
  /** Its own dialog. */
  onOpen?: () => void;
  menu?: ReactNode;
};
/** The dialog that's open for another app. */
type Doing = { at: "address" } | { at: "add"; found: FoundApp } | { at: "wait"; name: string; url: string; signIn: string; before: string[] } | { at: "remove"; url: string };
const SHOWS = { all: "All", installed: "Installed", not: "Not installed" } as const;
type Shows = keyof typeof SHOWS;

/**
 * Settings › Connectors (Settings canvas, approved 2026-12-22): what's installed, then what isn't. Linear's sign-in,
 * wherever it lives; GitHub, as this computer or the server has it; Synapse; and the person's other apps.
 */
export function ConnectorSettings() {
  const here = onThisComputer(useViewer());
  const { phone } = useAppFrame();
  const glance = useGlance();
  const workspaceRepo = useWorkspaceRepo(here);
  const [data, setData] = useState<z.infer<typeof ConnectorsResponse> | null>(null);
  const [gitHub, setGitHub] = useState<GitHubHere | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<null | "sign-in" | "manual" | LinearTeams>(null);
  const [confirming, setConfirming] = useState(false);
  /** The GitHub accounts of a server that signs in to them itself. */
  const [hubs, setHubs] = useState<App | null>(null);
  const [apps, setApps] = useState<ConnectedAppView[] | null>(null);
  const [doing, setDoing] = useState<Doing | null>(null);
  const [appProblem, setAppProblem] = useState<string | null>(null);
  const [words, setWords] = useState("");
  const [shows, setShows] = useState<Shows>("all");
  // Null where they can't be added: someone who isn't an owner, or a server that can't keep a sign-in.
  const readApps = async () => {
    const answer = await apiRequest(ConnectedAppsResponse, "/connectors/apps").catch(() => null);
    // GitHub has its own row, which also says when git isn't here.
    const now = answer?.available ? answer.apps.filter((it) => it.url !== GITHUB_URL) : null;
    setApps(now);
    setHubs(answer?.gitHub ? { key: "github", url: GITHUB_URL, name: "GitHub", accounts: answer.apps.filter((it) => it.url === GITHUB_URL) } : null);
    return now ?? [];
  };
  const read = () =>
    apiRequest(ConnectorsResponse, "/connectors").then(
      (r) => {
        setData(r);
        setProblem(null);
      },
      (err) => setProblem(wordsFor(err)),
    );
  const readGitHub = () =>
    apiRequest(GitHubHere, "/this-computer/tools").then(
      (r) => setGitHub(r.github),
      () => {},
    );
  useEffect(() => {
    void read();
    void readApps();
  }, []);
  useEffect(() => {
    if (here) void readGitHub();
  }, [here]);
  // A server's own page has just come back from Linear's, and there's a team to pick.
  const canSignIn = !here && data?.connectors.some((c) => c.id === "linear" && c.canSignIn) === true;
  useEffect(() => {
    if (canSignIn) void apiRequest(LinearSignInView, "/connectors/linear/sign-in").then((now) => now.state === "choose" && setConnecting(now.teams), () => {});
  }, [canSignIn]);
  const hubSignIn = useAccountSignIn(() => void readApps());
  const waiting = gitHub?.state === "waiting";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void readGitHub(), WAIT_MS);
    return () => clearInterval(timer);
  }, [waiting]);

  if (!data) {
    return problem ? (
      <EmptyState size="sm" tone="critical" title="Connectors couldn't be loaded" body={problem} actionLabel="Try again" onAction={() => void read()} />
    ) : (
      <div role="status" aria-label="Loading connectors" className="flex flex-col gap-2">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  }

  const rows: ConnectorRow[] = [];
  const linear = data.connectors.find((c) => c.id === "linear");
  if (linear) {
    // Once signed in, even if that has ended: it stays where the person looks for it.
    const installed = linear.source !== null || linear.state !== "needs_signin" || linear.expiresAt !== null;
    const settled = linear.state === "connected" || linear.state === "unknown";
    rows.push({
      id: "linear",
      name: "Linear",
      icon: "task",
      line: linearLine(linear),
      installed,
      act: linear.canConnect && !(installed && settled) ? { label: installed ? "Reconnect" : "Connect", urgent: installed, onClick: () => setConnecting("sign-in") } : undefined,
      // Reconnect is here only while it isn't the row's own button.
      menu:
        linear.canConnect && ((installed && settled) || linear.canSignIn || linear.source === "warpcore") ? (
          <>
            {installed && settled && (
              <DropdownMenuItem onClick={() => setConnecting("sign-in")}>
                <Icon name="renew" />
                Reconnect
              </DropdownMenuItem>
            )}
            {linear.canSignIn && (
              <DropdownMenuItem onClick={() => setConnecting("manual")}>
                <Icon name="password" />
                Use your own Linear app
              </DropdownMenuItem>
            )}
            {linear.source === "warpcore" && (
              <DropdownMenuItem variant="destructive" onClick={() => setConfirming(true)}>
                <Icon name="trash-can" />
                Disconnect
              </DropdownMenuItem>
            )}
          </>
        ) : undefined,
    });
  }
  if (gitHub) {
    const signIn = () => void apiRequest(GitHubHere, "/this-computer/tools/github/sign-in", {}).then((r) => setGitHub(r.github), () => void readGitHub());
    rows.push({ id: "github", name: "GitHub", icon: "branch", line: gitHubLine(gitHub), installed: gitHub.state === "ready", onOpen: gitHub.state === "ready" ? () => navigate(settingsPath("connectors", "github")) : undefined, act: gitHub.state === "signed-out" && gitHub.canSignIn ? { label: "Sign in", urgent: false, onClick: signIn } : undefined });
  } else if (hubs?.accounts.length) {
    const out = hubs.accounts.find((it) => it.state === "needs_signin");
    rows.push({ id: "github", name: "GitHub", icon: "branch", line: out ? <StatusLabel state="needs-you">{hubs.accounts.length > 1 ? `${out.account} is signed out` : "Signed out"}</StatusLabel> : meta("Repos and pull requests", hubs.accounts.length > 1 ? `${hubs.accounts.length} accounts` : hubs.accounts[0]!.account), installed: true, onOpen: () => navigate(settingsPath("connectors", "github")), act: out ? { label: "Reconnect", urgent: true, busy: hubSignIn.busy, onClick: () => void hubSignIn.start(hubs, out) } : undefined });
  } else if (hubs) {
    rows.push({ id: "github", name: "GitHub", icon: "branch", line: data.github ? "Repos and pull requests · the server's own sign-in" : "Repos and pull requests", installed: data.github, act: { label: "Sign in", urgent: false, busy: hubSignIn.busy, onClick: () => void hubSignIn.start(hubs) } });
  } else if (data.github) {
    rows.push({ id: "github", name: "GitHub", icon: "branch", line: "Repos and pull requests · the server's own sign-in", installed: true });
  }
  if (workspaceRepo.row) rows.push(workspaceRepo.row);
  const synapse = data.apps.find((a) => a.id === "synapse");
  if (synapse) rows.push({ id: "synapse", name: "Synapse", icon: "chart--relationship", line: synapse.where ? meta("Your workspace", synapse.where === "this-computer" ? "on this computer" : "on another computer") : "Your workspace, shared with other agents. Warpcore works without it.", installed: synapse.where !== null, act: glance ? { label: "Open", urgent: false, onClick: () => navigate(WORKSPACE_PATH) } : undefined });

  // On or off is the app's, so each of its accounts follows.
  const swap = (app: ConnectedAppView) => setApps((all) => all?.map((one) => (one.id === app.id ? app : one.url === app.url ? { ...one, enabled: app.enabled } : one)) ?? null);
  // A desktop app hands the page to the person's browser and waits; a server's own page goes there and comes back.
  const signIn = (name: string, url: string, at: string) => {
    if (here) setDoing({ at: "wait", name, url, signIn: at, before: (apps ?? []).filter((app) => app.url === url).map((app) => app.changedAt) });
    window.location.assign(at);
  };
  const reconnect = async (app: ConnectedAppView) => {
    setAppProblem(null);
    try {
      const answer = await apiRequest(AddAppResponse, `/connectors/apps/${app.id}/sign-in`, {});
      if ("signIn" in answer) return signIn(app.name, app.url, answer.signIn);
      swap(answer.app);
      setDoing(null);
    } catch (err) {
      setDoing(null);
      setAppProblem(`${app.name}: ${wordsFor(err)}`);
    }
  };
  const turn = (app: ConnectedAppView, enabled: boolean) => {
    swap({ ...app, enabled });
    setAppProblem(null);
    changeApp(app.id, { enabled }).then(swap, (err) => {
      swap(app);
      setAppProblem(`${app.name}: ${wordsFor(err)}`);
    });
  };
  for (const it of byApp(apps ?? [])) {
    const [first] = it.accounts;
    const app = first!;
    const gone = it.accounts.find((one) => one.state === "needs_signin");
    const several = it.accounts.length > 1;
    const out = gone && !several;
    rows.push({
      id: it.key,
      name: it.name,
      icon: "plug",
      line: gone ? <StatusLabel state="needs-you">{several ? `${gone.account || "One account"} is signed out` : "Signed out"}</StatusLabel> : meta(listedApp(app.url)?.does ?? new URL(app.url).host, several ? `${it.accounts.length} accounts` : app.account || null, app.enabled ? null : "off"),
      installed: true,
      act: gone ? { label: "Reconnect", urgent: true, onClick: () => void reconnect(gone) } : undefined,
      power: gone ? undefined : { on: app.enabled, onChange: (on) => turn(app, on) },
      onOpen: () => navigate(appPath(it)),
      // A phone's row opens its page, which has both.
      menu: phone ? undefined : (
        <>
          {!out && !several && (
            <DropdownMenuItem onClick={() => void reconnect(app)}>
              <Icon name="renew" />
              Reconnect
            </DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" onClick={() => setDoing({ at: "remove", url: app.url })}>
            <Icon name="trash-can" />
            Remove
          </DropdownMenuItem>
        </>
      ),
    });
  }
  for (const app of apps ? LISTED_APPS : []) {
    if (apps!.some((one) => one.url === app.url)) continue;
    rows.push({ id: app.id, name: app.name, icon: "plug", line: app.does, installed: false, act: { label: "Add", urgent: false, onClick: () => setDoing({ at: "add", found: { name: app.name, url: app.url, listed: true, needsSignIn: true, abilities: [] } }) } });
  }
  const wanted = words.trim().toLowerCase();
  const matching = rows.filter((it) => (shows === "all" || it.installed === (shows === "installed")) && it.name.toLowerCase().includes(wanted));
  const removing = doing?.at === "remove" ? apps?.filter((app) => app.url === doing.url) : undefined;
  const added = () => {
    setDoing(null);
    void readApps();
  };

  const group = (title: string, installed: boolean) => {
    const some = matching.filter((it) => it.installed === installed);
    if (some.length === 0) return null;
    return (
      <RowGroup label={title} title={title}>
        {some.map(({ id, name, icon, line, act, power, onOpen, menu }) => (
          <ListRow
            key={id}
            role="listitem"
            data-connector={id}
            metaStyle="plain"
            leading={<IconTile icon={icon} size="m" />}
            title={name}
            meta={line}
            onClick={onOpen ?? (phone && !act?.busy ? act?.onClick : undefined)}
            action={
              phone ? (
                (act || onOpen) && <RowChevron />
              ) : power ? (
                <Switch aria-label={name} checked={power.on} onCheckedChange={power.onChange} />
              ) : act && (
                <Button variant={act.urgent ? "default" : "secondary"} size="sm" loading={act.busy} aria-label={`${act.label}${act.label === "Sign in" ? " to" : ""} ${name}`} onClick={act.onClick}>
                  {act.label}
                </Button>
              )
            }
            menuLabel="More"
            menu={menu}
          />
        ))}
      </RowGroup>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {rows.length === 0 && <EmptyState size="sm" icon="plug" title="No connectors here yet" body="This server isn't set up to keep a sign-in." />}
      {apps && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <SearchField aria-label="Search connectors" placeholder="Search connectors" value={words} onValueChange={setWords} />
            </div>
            <Button variant="secondary" onClick={() => setDoing({ at: "address" })}>
              <Icon name="add" />
              Add by address
            </Button>
          </div>
          <FilterChipGroup aria-label="Show" value={shows} onValueChange={(next) => setShows(next as Shows)}>
            {(Object.keys(SHOWS) as Shows[]).map((it) => (
              <FilterChip key={it} value={it}>
                {SHOWS[it]}
              </FilterChip>
            ))}
          </FilterChipGroup>
        </div>
      )}
      {appProblem && <Banner tone="critical" title={appProblem} />}
      {rows.length > 0 && matching.length === 0 && <EmptyState size="sm" icon="search" title="Nothing matches" body="If the app has an MCP address, add it by address." />}
      {group("Installed", true)}
      {group("Not installed", false)}
      {hubSignIn.problem && <Banner tone="critical" size="compact" title="GitHub didn't connect" body={hubSignIn.problem} />}
      {hubSignIn.waiting}
      {doing?.at === "address" && <AddByAddress onClose={() => setDoing(null)} onFound={(found) => setDoing({ at: "add", found })} />}
      {doing?.at === "add" && <AddApp found={doing.found} onClose={() => setDoing(null)} onAdded={added} onSignIn={(at) => signIn(doing.found.name, doing.found.url, at)} />}
      {doing?.at === "wait" && (
        <WaitForSignIn
          name={doing.name}
          done={async () => (await readApps()).some((app) => app.url === doing.url && app.state === "connected" && !doing.before.includes(app.changedAt))}
          onClose={() => setDoing(null)}
          onDone={() => setDoing(null)}
          onAgain={() => window.location.assign(doing.signIn)}
        />
      )}
      {removing?.[0] && <RemoveApp name={removing[0].name} accounts={removing} onClose={() => setDoing(null)} onRemoved={added} />}
      {workspaceRepo.dialogs}
      {connecting && (
        <ConnectLinear
          manual={connecting === "manual"}
          pick={typeof connecting === "string" ? undefined : connecting}
          onClose={() => setConnecting(null)}
          onDone={() => {
            connectorsChanged();
            setConnecting(null);
            void read();
          }}
        />
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Disconnect Linear?"
        description="Your work stops showing in Linear. Issues already filed stay there."
        confirmLabel="Disconnect"
        tone="destructive"
        onConfirm={async () => {
          await apiRequest(Ok, "/connectors/linear", undefined, "DELETE");
          setConfirming(false);
          connectorsChanged();
          void read();
        }}
      />
    </div>
  );
}
