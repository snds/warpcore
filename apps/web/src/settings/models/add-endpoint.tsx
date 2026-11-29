import { useId, useState } from "react";
import { AdaptiveDialog, Button, ConfirmDialog, SecretField, TextField, ToggleRow } from "@unicron/ui";
import { api } from "../../chat/api";
import { useConversation } from "../../chat/conversation-state";
import { applyProviders } from "./providers-store";
import { wordsFor } from "./words";
import type { EndpointKind } from "./add-provider";

type Draft = {
  label: string;
  baseUrl: string;
  key: string;
  models: Record<string, string>;
  trains: boolean;
  allowLocal: boolean;
};
const EMPTY: Draft = {
  label: "",
  baseUrl: "https://",
  key: "",
  models: {},
  trains: true,
  allowLocal: false,
};
/** A computer on your network: a plain http address on the LAN, which doesn't train on prompts. */
const COMPUTER: Draft = { ...EMPTY, baseUrl: "http://", trains: false, allowLocal: true };
const START: Record<EndpointKind, Draft> = { address: EMPTY, computer: COMPUTER };
const TITLE: Record<EndpointKind, string> = { address: "Add endpoint", computer: "Add a computer" };

/**
 * Add endpoint (Warpcore U-22): any OpenAI-compatible server. A form-size dialog; on a phone a
 * full-height sheet, since it has no address of its own to push. It starts marked as one that may
 * train on prompts (so tasks won't use it) and public-only. Closing with something typed asks
 * "Discard changes?"; a key typed here is never kept. As "A computer on your network" it starts as a
 * local http address that doesn't train.
 */
export function AddEndpoint({ open, kind = "address", aliases, onClose }: { open: boolean; kind?: EndpointKind; aliases: string[]; onClose: () => void }) {
  const { refreshAliases } = useConversation();
  const formId = useId();
  const start = START[kind];
  const [draft, setDraft] = useState<Draft>(start);
  // A new kind starts from its own blank form.
  const [shownKind, setShownKind] = useState(kind);
  if (shownKind !== kind) {
    setShownKind(kind);
    setDraft(start);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const set = (change: Partial<Draft>) => setDraft((now) => ({ ...now, ...change }));

  const mapped = Object.fromEntries(
    Object.entries(draft.models)
      .map(([alias, model]) => [alias, model.trim()])
      .filter(([, model]) => model),
  );
  const ready = Boolean(draft.label.trim() && /^https?:\/\/.+/.test(draft.baseUrl.trim()) && Object.keys(mapped).length > 0);
  const reason = ready ? undefined : "Needs a name, an http or https address, and one model.";
  const typed = draft.label !== "" || draft.baseUrl !== start.baseUrl || draft.key !== "" || Object.values(draft.models).some(Boolean);

  const close = () => {
    setDraft(start);
    setError(null);
    setBusy(false);
    onClose();
  };
  const tryClose = () => (typed && !busy ? setDiscarding(true) : close());

  const add = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { label, baseUrl, key, trains, allowLocal } = draft;
      applyProviders(
        await api.addProvider({
          label: label.trim(),
          baseUrl: baseUrl.trim(),
          ...(key.trim() ? { apiKey: key.trim() } : {}),
          trains,
          allowLocal,
          models: mapped,
        }),
      );
      void refreshAliases();
      close();
    } catch (err) {
      setError(wordsFor(err));
      setBusy(false);
    }
  };

  return (
    <>
      <AdaptiveDialog
        open={open}
        onOpenChange={(next) => !next && tryClose()}
        size="form"
        height="full"
        title={TITLE[kind]}
        closeOnOutsideClick={!typed}
        footer={
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" form={formId} loading={busy} disabled={!ready} disabledReason={reason}>
              Add
            </Button>
          </>
        }
      >
        <form
          id={formId}
          aria-label={TITLE[kind]}
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <TextField label="Name" autoFocus value={draft.label} maxLength={60} onChange={(e) => set({ label: e.target.value })} disabled={busy} required />
          <TextField label="Base URL" value={draft.baseUrl} inputMode="url" spellCheck={false} autoComplete="off" onChange={(e) => set({ baseUrl: e.target.value })} disabled={busy} required />
          <SecretField mode="edit" label="API key (optional)" value={draft.key} onChange={(key) => set({ key })} disabled={busy} />
          {aliases.map((alias) => (
            <TextField
              key={alias}
              label={alias}
              value={draft.models[alias] ?? ""}
              placeholder="Model ID, or empty"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => set({ models: { ...draft.models, [alias]: e.target.value } })}
              disabled={busy}
            />
          ))}
          <div>
            <ToggleRow label="May train on prompts" description="Tasks won't use it while this is on." checked={draft.trains} onCheckedChange={(trains) => set({ trains })} disabled={busy} />
            <ToggleRow
              label="Allow local network"
              description="For a server on your LAN or Tailscale."
              checked={draft.allowLocal}
              onCheckedChange={(allowLocal) => set({ allowLocal })}
              disabled={busy}
            />
          </div>
          {error && (
            <p role="alert" className="type-caption text-critical-text">
              {error}
            </p>
          )}
        </form>
      </AdaptiveDialog>
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard changes?"
        description="What you typed here isn't kept."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="destructive"
        onConfirm={() => {
          setDiscarding(false);
          close();
        }}
      />
    </>
  );
}
