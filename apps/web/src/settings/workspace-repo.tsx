import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { AdaptiveDialog, Button, CodeBlock, ConfirmDialog, DropdownMenuItem, Icon, StatusLabel, TextField } from "@unicron/ui";
import { WorkspaceRepo, WorkspaceRepoName } from "@warpcore/contracts/workspace-repo";
import { apiRequest } from "../chat/api";
import { useFieldCheck } from "../layout/field-check";
import { meta, rowTime } from "../shell/format";
import type { ConnectorRow } from "./connector-settings";
import { wordsFor } from "./models/words";

/**
 * Settings › Connectors › Workspace repo: the server's own copy of the person's workspace, kept up to date from GitHub.
 * The desktop app connects it in one press. A server's own page has no GitHub sign-in to use, so there the person adds the key.
 */
const LOOK_MS = 3_000;
const ASK_GITHUB_MS = 5_000;

function lineFor(it: WorkspaceRepo): ReactNode {
  if (it.trouble === "not-saved") return <StatusLabel state="needs-you">This computer's integrations aren't on GitHub yet</StatusLabel>;
  if (it.trouble === "cant-add-key") return <StatusLabel state="needs-you">GitHub needs you to add the key</StatusLabel>;
  if (it.state === "off") return it.offer ? meta(it.offer, "copied to your server") : "Copied to your server";
  if (it.busy && it.state === "waiting") return <StatusLabel state="working">{`Copying ${it.repo}`}</StatusLabel>;
  if (it.trouble === "no-access") return <StatusLabel state="needs-you">{it.state === "on" ? `${it.repo} · GitHub no longer has the key` : `${it.repo} · GitHub needs the key`}</StatusLabel>;
  if (it.trouble === "failed") return <StatusLabel state="failed">{`${it.repo} · couldn't update`}</StatusLabel>;
  if (it.trouble === "unreachable") return <StatusLabel state="paused">{`${it.repo} · can't reach GitHub`}</StatusLabel>;
  return meta(it.repo, it.syncedAt && `updated ${rowTime(it.syncedAt)}`);
}

/** Its row, and whatever dialog is open. No row where the server can't keep one, or for someone who isn't an owner. */
export function useWorkspaceRepo(here: boolean): { row: ConnectorRow | null; dialogs: ReactNode } {
  const path = here ? "/this-computer/workspace-repo" : "/workspace-repo";
  const [it, setIt] = useState<WorkspaceRepo | null>(null);
  const [open, setOpen] = useState<null | "repo" | "key" | "disconnect">(null);
  const [pressed, setPressed] = useState(false);
  const read = () => apiRequest(WorkspaceRepo, path).then(setIt, () => {});
  useEffect(() => {
    void read();
  }, [path]);
  const busy = it?.busy === true;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void read(), LOOK_MS);
    return () => clearInterval(timer);
  }, [busy, path]);

  if (!it) return { row: null, dialogs: null };
  const act = async (work: Promise<WorkspaceRepo>) => {
    setPressed(true);
    await work.then(setIt, () => read()).finally(() => setPressed(false));
  };
  const sync = () => void act(apiRequest(WorkspaceRepo, `${path}/sync`, {}));
  const connect = (repo: string) => void act(apiRequest(WorkspaceRepo, path, { repo }));

  // What this computer can connect by itself, or what the person finishes on GitHub.
  const one = it.offer ?? (here ? it.repo : null);
  const byHand = it.trouble === "cant-add-key" || !here;
  const button = (): ConnectorRow["act"] => {
    const working = pressed || it.busy;
    const urgent = it.state !== "off";
    if (it.trouble === "not-saved" && one) return { label: "Try again", urgent: true, busy: working, onClick: () => connect(one) };
    if (it.key && it.busy) return undefined;
    if (it.key && byHand) return { label: "Add key", urgent: true, onClick: () => setOpen("key") };
    if ((it.state === "off" || it.key) && one) return { label: urgent ? "Reconnect" : "Connect", urgent, busy: working, onClick: () => connect(one) };
    if (it.state === "off" && !here) return { label: "Connect", urgent: false, onClick: () => setOpen("repo") };
    if (it.trouble === "failed" || (it.trouble === "unreachable" && it.state === "waiting")) return { label: "Try again", urgent: true, busy: working, onClick: sync };
    return undefined;
  };
  // A computer with no workspace of its own has nothing to connect.
  if (it.state === "off" && here && !one) return { row: null, dialogs: null };

  const row: ConnectorRow = {
    id: "workspace-repo",
    name: "Workspace repo",
    icon: "git--repo",
    line: lineFor(it),
    installed: it.state !== "off",
    act: button(),
    menu:
      it.state === "off" ? undefined : (
        <>
          {it.state === "on" && it.trouble !== "failed" && (
            <DropdownMenuItem onClick={sync}>
              <Icon name="renew" />
              Update now
            </DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" onClick={() => setOpen("disconnect")}>
            <Icon name="trash-can" />
            Disconnect
          </DropdownMenuItem>
        </>
      ),
  };
  const dialogs = (
    <>
      {open === "repo" && (
        <PickRepo
          onClose={() => setOpen(null)}
          onPicked={async (repo) => {
            const now = await apiRequest(WorkspaceRepo, path, { repo });
            setIt(now);
            setOpen(now.key && !now.busy ? "key" : null);
          }}
        />
      )}
      {open === "key" && it.key && it.repo && (
        <AddKey
          repo={it.repo}
          publicKey={it.key}
          look={async () => {
            const now = await apiRequest(WorkspaceRepo, `${path}/sync`, {});
            setIt(now);
            // Taken, once the copying starts.
            if (now.busy || !now.key) setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
      <ConfirmDialog
        open={open === "disconnect"}
        onOpenChange={(next) => !next && setOpen(null)}
        title="Disconnect your workspace repo?"
        description="Your server keeps its copy, and stops updating it."
        confirmLabel="Disconnect"
        tone="destructive"
        onConfirm={async () => {
          setIt(await apiRequest(WorkspaceRepo, path, undefined, "DELETE"));
          setOpen(null);
        }}
      />
    </>
  );
  return { row, dialogs };
}

function PickRepo({ onClose, onPicked }: { onClose: () => void; onPicked: (repo: string) => Promise<void> }) {
  const formId = useId();
  const [repo, setRepo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { asked, pass } = useFieldCheck(formId);
  // Pasted from the address bar, it's the same repo.
  const name = repo.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "").replace(/(\.git)?\/?$/, "");
  const fits = WorkspaceRepoName.safeParse(name).success;
  const next = async () => {
    if (busy || !pass(fits)) return;
    setBusy(true);
    setError(null);
    try {
      await onPicked(name);
    } catch (err) {
      setError(wordsFor(err));
      setBusy(false);
    }
  };
  return (
    <AdaptiveDialog
      open
      size="form"
      title="Connect your workspace repo"
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            Continue
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label="Connect your workspace repo"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void next();
        }}
      >
        <TextField label="Repo on GitHub" autoFocus spellCheck={false} autoCapitalize="none" autoComplete="off" placeholder="owner/name" value={repo} error={error ?? (asked && !fits ? "Use owner/name, like ana/notes." : undefined)} onChange={(e) => { setRepo(e.target.value); setError(null); }} readOnly={busy} />
      </form>
    </AdaptiveDialog>
  );
}

/** The one step GitHub keeps for the person. It closes by itself once GitHub has the key. */
function AddKey({ repo, publicKey, look, onClose }: { repo: string; publicKey: string; look: () => Promise<void>; onClose: () => void }) {
  const latest = useRef(look);
  latest.current = look;
  useEffect(() => {
    let looking = false;
    const timer = setInterval(() => {
      if (looking) return;
      looking = true;
      void latest.current().catch(() => {}).finally(() => (looking = false));
    }, ASK_GITHUB_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <AdaptiveDialog
      open
      size="form"
      title="Add this key on GitHub"
      description="Leave write access off. Your server only reads."
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button render={<a href={`https://github.com/${repo}/settings/keys/new`} target="_blank" rel="noreferrer noopener" />} nativeButton={false}>
            Open GitHub
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <CodeBlock code={publicKey} label="Key" copyLabel="Copy key" wrap />
        <StatusLabel state="working">Waiting for GitHub</StatusLabel>
      </div>
    </AdaptiveDialog>
  );
}
