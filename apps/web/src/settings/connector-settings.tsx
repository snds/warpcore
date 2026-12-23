import { type ReactNode, useEffect, useId, useState } from "react";
import { AdaptiveDialog, Button, ConfirmDialog, DropdownMenuItem, EmptyState, Icon, type IconName, IconTile, ListRow, SecretField, Skeleton, StatusLabel, TextField, useAppFrame } from "@unicron/ui";
import { ConnectorsResponse, type ConnectorView } from "@warpcore/contracts";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { wordsFor } from "./models/words";
import { WORKSPACE_PATH } from "../chat/route";
import { meta } from "../shell/format";
import { connectorsChanged } from "../shell/ftu-setup";
import { useFieldCheck } from "../layout/field-check";
import { navigate } from "../shell/navigation";
import { onThisComputer } from "../shell/projects";
import { RowChevron, RowGroup } from "../shell/row-group";
import { useViewer } from "../shell/status";
import { useGlance } from "../workspace/glance";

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

/** Connect (or reconnect): a Linear OAuth app's client id and secret, and the team its tasks go to. */
export function ConnectLinear({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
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
      description="From an OAuth app in Linear's Settings › API. Its four scopes only: read, write, app:assignable, app:mentionable."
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

type Row = { id: string; name: string; icon: IconName; line: ReactNode; installed: boolean; act?: { label: string; urgent: boolean; onClick: () => void }; menu?: ReactNode };

/**
 * Settings › Connectors (Settings canvas, approved 2026-12-22): what's installed, then what isn't. Linear's sign-in,
 * wherever it lives; GitHub, as this computer or the server has it; and Synapse. The catalog of others comes next.
 */
export function ConnectorSettings() {
  const here = onThisComputer(useViewer());
  const { phone } = useAppFrame();
  const glance = useGlance();
  const [data, setData] = useState<z.infer<typeof ConnectorsResponse> | null>(null);
  const [gitHub, setGitHub] = useState<GitHubHere | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [confirming, setConfirming] = useState(false);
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
  }, []);
  useEffect(() => {
    if (here) void readGitHub();
  }, [here]);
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

  const rows: Row[] = [];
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
      act: linear.canConnect && !(installed && settled) ? { label: installed ? "Reconnect" : "Connect", urgent: installed, onClick: () => setConnecting(true) } : undefined,
      menu:
        linear.canConnect && installed ? (
          <>
            <DropdownMenuItem onClick={() => setConnecting(true)}>
              <Icon name="renew" />
              Reconnect
            </DropdownMenuItem>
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
    rows.push({ id: "github", name: "GitHub", icon: "branch", line: gitHubLine(gitHub), installed: gitHub.state === "ready", act: gitHub.state === "signed-out" && gitHub.canSignIn ? { label: "Sign in", urgent: false, onClick: signIn } : undefined });
  } else if (data.github) {
    rows.push({ id: "github", name: "GitHub", icon: "branch", line: "Repos and pull requests · the server's own sign-in", installed: true });
  }
  const synapse = data.apps.find((a) => a.id === "synapse");
  if (synapse) rows.push({ id: "synapse", name: "Synapse", icon: "chart--relationship", line: synapse.where ? meta("Your workspace", synapse.where === "this-computer" ? "on this computer" : "on another computer") : "Your workspace, shared with other agents. Warpcore works without it.", installed: synapse.where !== null, act: glance ? { label: "Open", urgent: false, onClick: () => navigate(WORKSPACE_PATH) } : undefined });

  const group = (title: string, installed: boolean) => {
    const some = rows.filter((it) => it.installed === installed);
    if (some.length === 0) return null;
    return (
      <RowGroup label={title} title={title}>
        {some.map(({ id, name, icon, line, act, menu }) => (
          <ListRow
            key={id}
            role="listitem"
            data-connector={id}
            metaStyle="plain"
            leading={<IconTile icon={icon} size="m" />}
            title={name}
            meta={line}
            onClick={phone ? act?.onClick : undefined}
            action={
              act &&
              (phone ? (
                <RowChevron />
              ) : (
                <Button variant={act.urgent ? "default" : "secondary"} size="sm" aria-label={`${act.label}${act.label === "Sign in" ? " to" : ""} ${name}`} onClick={act.onClick}>
                  {act.label}
                </Button>
              ))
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
      {group("Installed", true)}
      {group("Not installed", false)}
      {connecting && (
        <ConnectLinear
          onClose={() => setConnecting(false)}
          onDone={() => {
            connectorsChanged();
            setConnecting(false);
            void read();
          }}
        />
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Disconnect Linear?"
        description="Tasks stop showing in Linear. Issues already filed stay there."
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
