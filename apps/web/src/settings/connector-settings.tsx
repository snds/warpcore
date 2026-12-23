import { useEffect, useId, useState } from "react";
import { AdaptiveDialog, Button, ConfirmDialog, FieldRow, FieldRowAction, HoverCard, HoverCardContent, HoverCardTrigger, Icon, SecretField, SectionHeader, Skeleton, TextField } from "@unicron/ui";
import { ConnectorsResponse, type ConnectedApp, type ConnectorView } from "@warpcore/contracts";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { wordsFor } from "./models/words";
import { connectorsChanged } from "../shell/ftu-setup";
import { useFieldCheck } from "../layout/field-check";

const Ok = z.object({ ok: z.literal(true) });

/** The day a sign-in ends, on the viewer's clock (`Dec 25`). */
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Whose sign-in it is, in the row's second line (Synapse tray design, Warpcore board). */
function whose(c: ConnectorView): string {
  if (c.state === "needs_signin" && c.source !== "synapse") return "Not connected";
  if (c.source === "synapse") return "Shared with Synapse";
  if (c.source === "warpcore") return "Signed in from Warpcore";
  return c.usedBy;
}

/** The sign-out date: in a hovercard while it's far off, in the row itself once it's near (touch never opens a hovercard). */
function Ends({ c }: { c: ConnectorView }) {
  if (!c.expiresAt || c.state !== "connected") return null;
  const where = c.source === "synapse" ? " Kept by Synapse; reconnect here or there." : "";
  return (
    <HoverCard>
      <HoverCardTrigger render={<button type="button" aria-label="Sign-in details" className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-accent" />}>
        <Icon name="information" />
      </HoverCardTrigger>
      <HoverCardContent>
        Signs out {day(c.expiresAt)}.{where}
      </HoverCardContent>
    </HoverCard>
  );
}

function detail(c: ConnectorView): string {
  if (c.state === "expiring" && c.expiresAt) return `${whose(c)} · signs out ${day(c.expiresAt)}`;
  if (c.state === "needs_signin" && c.expiresAt) return `Signed out ${day(c.expiresAt)}`;
  if (c.state === "unknown") return "Synapse isn't answering";
  return whose(c);
}

/** G4: where Synapse is. Found on its own when it runs on this computer; nothing breaks without it. */
const APP_WHERE: Record<NonNullable<ConnectedApp["where"]> | "none", string> = {
  "this-computer": "On this computer · workspace context for tasks",
  "another-computer": "On another computer · workspace context for tasks",
  none: "Not on this computer. Tasks work without it.",
};

/** Connect (or reconnect): a Linear OAuth app's client id and secret, and the team its tasks go to. */
function ConnectLinear({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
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

/**
 * Settings › Connectors (G3, Synapse tray design approved 2026-11-28): Linear's sign-in, wherever it lives.
 * Warpcore alone signs in here; beside Synapse the row says the sign-in is shared. Actions sit on the right,
 * the sign-out date in a hovercard until it's near (Sean, canvas comments).
 */
export function ConnectorSettings() {
  const [connectors, setConnectors] = useState<ConnectorView[] | null>(null);
  const [apps, setApps] = useState<ConnectedApp[]>([]);
  const [connecting, setConnecting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const read = () =>
    apiRequest(ConnectorsResponse, "/connectors").then(
      (r) => {
        setConnectors(r.connectors);
        setApps(r.apps);
      },
      () => setConnectors([]),
    );
  useEffect(() => {
    void read();
  }, []);
  const linear = connectors?.find((c) => c.id === "linear");
  const own = linear?.source === "warpcore";
  const synapse = apps.find((a) => a.id === "synapse");
  return (
    <div className="flex flex-col gap-2">
      {connectors !== null && (
        <>
          <SectionHeader title="Apps" level={3} />
          <FieldRow label="Synapse" description={APP_WHERE[synapse?.where ?? "none"]} meta={synapse?.where ? "Connected" : undefined} />
        </>
      )}
      <SectionHeader title="Connected" level={3} />
      {connectors === null ? (
        <Skeleton variant="row" />
      ) : (
        <FieldRow
          label={
            <span className="inline-flex items-center gap-1">
              Linear
              {linear && <Ends c={linear} />}
            </span>
          }
          description={linear ? detail(linear) : "Not connected"}
          action={
            linear?.canConnect ? (
              <span className="flex items-center gap-2">
                <FieldRowAction variant={linear.state === "connected" ? "secondary" : "default"} onClick={() => setConnecting(true)}>
                  {own || linear.source === "synapse" ? "Reconnect" : "Connect"}
                </FieldRowAction>
                {own && (
                  <FieldRowAction variant="ghost" onClick={() => setConfirming(true)}>
                    Disconnect
                  </FieldRowAction>
                )}
              </span>
            ) : undefined
          }
        />
      )}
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
