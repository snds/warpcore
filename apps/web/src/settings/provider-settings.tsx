import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Button, SecretField, Spinner } from "@unicron/ui";
import type { ProviderInfo } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { modelName } from "../chat/provenance";

const FALLBACK_ERROR = "That didn't go through. Check your connection and try again.";
const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : FALLBACK_ERROR);

/** The same model often backs several aliases, so group them: "draft, reason: qwen3.6". */
function backing(provider: ProviderInfo) {
  const byModel = new Map<string, string[]>();
  for (const { alias, model } of provider.aliases) byModel.set(model, [...(byModel.get(model) ?? []), alias]);
  return [...byModel.entries()].map(([model, aliases]) => ({ model: modelName(model), aliases }));
}

function ProviderRow({ provider, onChange }: { provider: ProviderInfo; onChange: (providers: ProviderInfo[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = (providers: ProviderInfo[]) => {
    setKey("");
    setAdding(false);
    setConfirming(false);
    onChange(providers);
  };

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      finish(await api.connectProvider(provider.id, key.trim()));
    } catch (err) {
      setError(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      finish(await api.removeProvider(provider.id));
    } catch (err) {
      setError(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li data-provider={provider.id} className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-medium">{provider.label}</h4>
        {provider.connected ? <Badge>Connected</Badge> : <Badge variant="outline">Not connected</Badge>}
      </div>

      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
        <p>{provider.connected ? "Backs these aliases when your desktop can't answer:" : "Would back these aliases when your desktop can't answer:"}</p>
        <ul className="flex flex-col gap-1">
          {backing(provider).map(({ model, aliases }) => (
            <li key={model} className="min-w-0 break-words">
              <span className="font-medium text-foreground">{aliases.join(", ")}</span>: {model}
            </li>
          ))}
        </ul>
      </div>

      {adding ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (key.trim() && !busy) void connect();
          }}
        >
          <SecretField
            mode="edit"
            label={`${provider.label} API key`}
            value={key}
            onChange={setKey}
            disabled={busy}
            required
            error={error ?? undefined}
            description={
              <a className="underline" href={provider.keysUrl} target="_blank" rel="noreferrer noopener">
                Get a key from {provider.label}
              </a>
            }
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setAdding(false);
                setKey("");
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy || !key.trim()}>
              {busy && <Spinner data-icon="inline-start" />}
              {busy ? "Checking the key" : "Connect"}
            </Button>
          </div>
        </form>
      ) : confirming ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">Remove {provider.label}? Its key is deleted from the gateway, and these aliases go straight to Claude when your desktop can't answer.</p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(false)}>
              Keep it
            </Button>
            <Button variant="destructive" size="sm" disabled={busy} onClick={() => void remove()}>
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          {provider.connected && (
            <Button variant="ghost-destructive" size="sm" onClick={() => setConfirming(true)}>
              Remove
            </Button>
          )}
          <Button variant="outline" size="sm" aria-label={provider.connected ? `Replace ${provider.label} key` : `Connect ${provider.label}`} onClick={() => setAdding(true)}>
            {provider.connected ? "Replace key" : "Connect"}
          </Button>
        </div>
      )}
    </li>
  );
}

/** Where cloud accounts for open models are connected and removed. Keys go to the gateway and never come back. */
export function ProviderSettings({ focus = false }: { focus?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Sent here from somewhere else: shown, and read out, so a screen reader starts where the eye does.
  useEffect(() => {
    if (!focus) return;
    heading.current?.scrollIntoView({ block: "start" });
    heading.current?.focus({ preventScroll: true });
  }, [focus]);
  const { refreshAliases } = useConversation();
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(null);
    try {
      setProviders(await api.providers());
    } catch (err) {
      setFailed(wordsFor(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = (next: ProviderInfo[]) => {
    setProviders(next);
    void refreshAliases();
  };

  return (
    <section aria-labelledby="settings-providers" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 id="settings-providers" ref={heading} tabIndex={-1} className="font-medium outline-none">
          Model providers
        </h3>
        <p className="text-xs text-muted-foreground">
          Optional. When your desktop is off or busy, replies can go to a cloud account running open models, before they go to Claude. Your messages go to that company, and its usage counts towards
          your daily spend caps. Keys stay in the gateway.
        </p>
      </div>

      {failed && (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm text-destructive">
            {failed}
          </p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      )}
      {!providers && !failed && <Spinner aria-label="Loading providers" />}
      {providers && (
        <ul className="flex flex-col gap-3">
          {providers.map((provider) => (
            <ProviderRow key={provider.id} provider={provider} onChange={changed} />
          ))}
        </ul>
      )}
    </section>
  );
}
