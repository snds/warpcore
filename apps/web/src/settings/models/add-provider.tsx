import { useState } from "react";
import { AdaptiveDialog, Button, ListRow } from "@unicron/ui";
import type { ProvidersResponse } from "@warpcore/contracts";
import { api } from "../../chat/api";
import { settingsPath } from "../../chat/route";
import { navigate } from "../../shell/navigation";
import { applyProviders } from "./providers-store";
import { meta } from "../../shell/format";
import { PLAN_WORDS, wordsFor } from "./words";

/** The two kinds of endpoint you type in yourself. */
export type EndpointKind = "computer" | "address";

/** What each picker row says under its name: how you connect it. */
const HOW = { key: "Paste a key", signIn: "Sign in", keyAndId: "Key and account ID" };

/**
 * Add a provider (Settings review, Providers board): every kind in one picker. A catalog provider that
 * isn't connected opens its own page to connect; one that was removed is added back first. Look for
 * computers finds Ollama and LM Studio on the network; a computer by its address, or any
 * OpenAI-compatible address, opens the endpoint form. A form-size dialog; a
 * sheet on a phone.
 */
export function AddProvider({
  open,
  state,
  onClose,
  onEndpoint,
  onLook,
}: {
  open: boolean;
  state: ProvidersResponse | null;
  onClose: () => void;
  onEndpoint: (kind: EndpointKind) => void;
  /** Opens Look for computers. */
  onLook: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = (state?.providers ?? []).filter((p) => !p.custom && !p.connected);
  const hidden = state?.hidden ?? [];

  const close = () => {
    setError(null);
    setBusy(null);
    onClose();
  };
  const connect = (id: string) => {
    close();
    navigate(settingsPath("models", id));
  };
  const addBack = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      applyProviders(await api.restoreProviders(id));
      connect(id);
    } catch (err) {
      setError(wordsFor(err));
      setBusy(null);
    }
  };
  const endpoint = (kind: EndpointKind) => {
    close();
    onEndpoint(kind);
  };

  return (
    <AdaptiveDialog
      open={open}
      onOpenChange={(next) => !next && close()}
      size="form"
      title="Add a provider"
      description="Pick where answers should come from."
      footer={
        <Button type="button" variant="secondary" onClick={close}>
          Cancel
        </Button>
      }
    >
      <ul role="list" aria-label="Kinds of provider">
        {waiting.map((p) => (
          <ListRow
            key={p.id}
            render={<li />}
            data-add-provider={p.id}
            title={p.label}
            meta={meta(PLAN_WORDS[p.plan], p.signIn ? HOW.signIn : p.needsAccountId ? HOW.keyAndId : HOW.key)}
            disabled={busy !== null}
            onClick={() => connect(p.id)}
          />
        ))}
        {hidden.map((p) => (
          <ListRow key={p.id} render={<li />} data-add-provider={p.id} title={p.label} meta="Removed · adds it back" disabled={busy !== null} onClick={() => void addBack(p.id)} />
        ))}
        <ListRow
          render={<li />}
          data-add-provider="look"
          title="Look for computers"
          meta="Finds Ollama and LM Studio on your network"
          disabled={busy !== null}
          onClick={() => {
            close();
            onLook();
          }}
        />
        <ListRow render={<li />} data-add-provider="computer" title="A computer, by its address" meta="Ollama, LM Studio" disabled={busy !== null} onClick={() => endpoint("computer")} />
        <ListRow render={<li />} data-add-provider="address" title="Any OpenAI-compatible address" meta="Name, address, key" disabled={busy !== null} onClick={() => endpoint("address")} />
      </ul>
      {error && (
        <p role="alert" className="type-caption pt-2 text-critical-text">
          {error}
        </p>
      )}
    </AdaptiveDialog>
  );
}
