import { useId, useState } from "react";
import { AdaptiveDialog, Button, ConfirmDialog, SecretField, TextField, ToggleRow } from "@unicron/ui";
import { api } from "../../chat/api";
import { useConversation } from "../../chat/conversation-state";
import { applyProviders } from "./providers-store";
import { wordsFor } from "./words";
import type { FoundComputer } from "@warpcore/contracts";
import type { EndpointKind } from "./add-provider";
import { foundLabel } from "./look-for-computers";
import { useFieldCheck, NAME_NEEDED } from "../../layout/field-check";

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
export function AddEndpoint({
  open,
  kind = "address",
  found = null,
  aliases,
  onClose,
}: {
  open: boolean;
  kind?: EndpointKind;
  /** A computer Look for computers found: its name and address are filled in, and its models offered. */
  found?: FoundComputer | null;
  aliases: string[];
  onClose: () => void;
}) {
  const { refreshAliases } = useConversation();
  const formId = useId();
  const modelsId = useId();
  const start: Draft = found ? { ...COMPUTER, label: foundLabel(found), baseUrl: found.baseUrl } : START[kind];
  const [draft, setDraft] = useState<Draft>(start);
  // A new kind, or another found computer, starts from its own form.
  const shape = `${kind} ${found?.baseUrl ?? ""}`;
  const [shownShape, setShownShape] = useState(shape);
  if (shownShape !== shape) {
    setShownShape(shape);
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
  const goodUrl = /^https?:\/\/.+/.test(draft.baseUrl.trim());
  const someModel = Object.keys(mapped).length > 0;
  const ready = Boolean(draft.label.trim() && goodUrl && someModel);
  const { asked, pass, clear } = useFieldCheck(formId);
  const typed = draft.label !== start.label || draft.baseUrl !== start.baseUrl || draft.key !== "" || Object.values(draft.models).some(Boolean);

  const close = () => {
    clear();
    setDraft(start);
    setError(null);
    setBusy(false);
    onClose();
  };
  const tryClose = () => (typed && !busy ? setDiscarding(true) : close());

  const add = async () => {
    if (busy || !pass(ready)) return;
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
            <Button type="submit" form={formId} loading={busy}>
              Add
            </Button>
          </>
        }
      >
        <form
          id={formId}
          aria-label={TITLE[kind]}
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <TextField label="Name" autoFocus value={draft.label} maxLength={60} onChange={(e) => set({ label: e.target.value })} disabled={busy} required error={asked && !draft.label.trim() ? NAME_NEEDED : undefined} />
          <TextField label="Base URL" value={draft.baseUrl} inputMode="url" spellCheck={false} autoComplete="off" onChange={(e) => set({ baseUrl: e.target.value })} disabled={busy} required error={asked && !goodUrl ? "Enter an http or https address." : undefined} />
          <SecretField mode="edit" label="API key (optional)" value={draft.key} onChange={(key) => set({ key })} disabled={busy} />
          {aliases.map((alias, at) => (
            <TextField
              key={alias}
              label={alias}
              value={draft.models[alias] ?? ""}
              placeholder={found && found.models.length > 0 ? "Pick a model, or leave empty" : "Model ID, or empty"}
              list={found && found.models.length > 0 ? modelsId : undefined}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => set({ models: { ...draft.models, [alias]: e.target.value } })}
              disabled={busy}
              // One model is enough, so the first field speaks for them all.
              error={asked && !someModel && at === 0 ? "Enter a model here or below." : undefined}
            />
          ))}
          {found && found.models.length > 0 && (
            <datalist id={modelsId}>
              {found.models.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
          )}
          <div>
            <ToggleRow label="May learn from what you send" description="Not used for work in your repos while this is on." checked={draft.trains} onCheckedChange={(trains) => set({ trains })} disabled={busy} />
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
