import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Badge, Button, Icon, Input, Label, SecretField, Spinner, Switch, ToggleGroup, ToggleGroupItem } from "@unicron/ui";
import type { ProviderInfo, ProviderPlan, ProvidersResponse } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { modelName } from "../chat/provenance";
import { takeSignInOutcome } from "./open-settings";

const FALLBACK_ERROR = "That didn't go through. Check your connection and try again.";
const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : FALLBACK_ERROR);
const PLAN_WORDS: Record<ProviderPlan, string> = { free: "Free", paid: "Paid" };
/** Aliases a provider can back, when nothing listed says otherwise. */
const DEFAULT_ALIASES = ["general", "coding"];

type Change = (work: () => Promise<ProvidersResponse>) => Promise<boolean>;

/** The same model often backs several aliases, so group them: "general, coding: gpt-oss-120b". */
function backing(provider: ProviderInfo) {
  const byModel = new Map<string, string[]>();
  for (const { alias, model } of provider.aliases) byModel.set(model, [...(byModel.get(model) ?? []), alias]);
  return [...byModel.entries()].map(([model, aliases]) => ({ model: modelName(model), aliases }));
}

/** Status first, then what it costs and what it may do with prompts. Words for screen readers, icons for the eye. */
function Marks({ provider }: { provider: ProviderInfo }) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      {provider.connected ? (
        <Badge>
          <Icon name="check_circle" data-icon="inline-start" />
          Connected
        </Badge>
      ) : (
        <Badge variant="outline">Not connected</Badge>
      )}
      {provider.rateLimited && (
        <Badge variant="secondary">
          <Icon name="hourglass_top" data-icon="inline-start" />
          Rate-limited
        </Badge>
      )}
      <Badge variant="outline">{PLAN_WORDS[provider.plan]}</Badge>
      {provider.trains && (
        <Badge variant="outline" title="Its terms let it train on prompts. Tasks never use it.">
          <Icon name="model_training" data-icon="inline-start" />
          May train
        </Badge>
      )}
    </span>
  );
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap justify-end gap-2">{children}</div>;
}

function ConnectForm({ provider, change, onDone }: { provider: ProviderInfo; change: Change; onDone: () => void }) {
  const [key, setKey] = useState("");
  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accountId = useId();
  const ready = key.trim() && (!provider.needsAccountId || /^[0-9a-f]{32}$/.test(account.trim()));

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      if (await change(() => api.connectProvider(provider.id, key.trim(), provider.needsAccountId ? account.trim() : undefined))) onDone();
    } catch (err) {
      setError(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void connect();
      }}
    >
      {provider.needsAccountId && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={accountId}>Account ID</Label>
          <Input id={accountId} value={account} onChange={(e) => setAccount(e.target.value)} disabled={busy} autoComplete="off" spellCheck={false} required />
        </div>
      )}
      <SecretField
        mode="edit"
        label={`${provider.label} API key`}
        value={key}
        onChange={setKey}
        disabled={busy}
        required
        error={error ?? undefined}
        description={
          provider.keysUrl ? (
            <a className="underline" href={provider.keysUrl} target="_blank" rel="noreferrer noopener">
              Get a key from {provider.label}
            </a>
          ) : undefined
        }
      />
      <Actions>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !ready}>
          {busy && <Spinner data-icon="inline-start" />}
          {busy ? "Checking the key" : "Connect"}
        </Button>
      </Actions>
    </form>
  );
}

function EditForm({ provider, change, onDone }: { provider: ProviderInfo; change: Change; onDone: () => void }) {
  const [label, setLabel] = useState(provider.label);
  const [models, setModels] = useState(() => Object.fromEntries(provider.aliases.map((a) => [a.alias, a.model])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = useId();

  const save = async () => {
    setBusy(true);
    setError(null);
    const changed: Record<string, string | null> = {};
    for (const { alias, model } of provider.aliases) {
      const next = (models[alias] ?? "").trim();
      if (next !== model) changed[alias] = next === "" ? null : next;
    }
    try {
      const ok = await change(() => api.editProvider(provider.id, { ...(label.trim() !== provider.label ? { label: label.trim() } : {}), ...(Object.keys(changed).length ? { models: changed } : {}) }));
      if (ok) onDone();
    } catch (err) {
      setError(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      aria-label={`Edit ${provider.label}`}
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && label.trim()) void save();
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${ids}-name`}>Name</Label>
        <Input id={`${ids}-name`} value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} disabled={busy} required />
      </div>
      {provider.aliases.map(({ alias }) => (
        <div key={alias} className="flex flex-col gap-1">
          <Label htmlFor={`${ids}-${alias}`}>{alias}</Label>
          <span className="font-mono">
            <Input id={`${ids}-${alias}`} value={models[alias] ?? ""} placeholder="Off" onChange={(e) => setModels((m) => ({ ...m, [alias]: e.target.value }))} disabled={busy} spellCheck={false} />
          </span>
        </div>
      ))}
      <ErrorLine error={error} />
      <Actions>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !label.trim()}>
          {busy && <Spinner data-icon="inline-start" />}
          Save
        </Button>
      </Actions>
    </form>
  );
}

function ProviderRow({ provider, canEdit, change }: { provider: ProviderInfo; canEdit: boolean; change: Change }) {
  const [mode, setMode] = useState<"idle" | "connect" | "edit" | "remove">("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<ProvidersResponse>) => {
    setBusy(true);
    setError(null);
    try {
      if (await change(work)) setMode("idle");
    } catch (err) {
      setError(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      window.location.assign(await api.startOpenRouterSignIn());
    } catch (err) {
      setError(wordsFor(err));
      setBusy(false);
    }
  };

  return (
    <li data-provider={provider.id} data-plan={provider.plan} className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="min-w-0 break-words font-medium">{provider.label}</h4>
        <Marks provider={provider} />
      </div>

      <ul aria-label={`${provider.label} models`} className="flex flex-col gap-1 text-xs text-muted-foreground">
        {backing(provider).map(({ model, aliases }) => (
          <li key={model} className="min-w-0 break-words">
            <span className="font-medium text-foreground">{aliases.join(", ")}</span>: {model}
          </li>
        ))}
      </ul>

      {canEdit && mode === "connect" && <ConnectForm provider={provider} change={change} onDone={() => setMode("idle")} />}
      {canEdit && mode === "edit" && <EditForm provider={provider} change={change} onDone={() => setMode("idle")} />}
      {canEdit && mode === "remove" && (
        <div className="flex flex-col gap-2">
          <p className="text-sm">Remove {provider.label}?</p>
          <ErrorLine error={error} />
          <Actions>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setMode("idle")}>
              Keep it
            </Button>
            <Button variant="destructive" size="sm" disabled={busy} onClick={() => void run(() => api.removeProvider(provider.id))}>
              Remove
            </Button>
          </Actions>
        </div>
      )}
      {canEdit && mode === "idle" && (
        <div className="flex flex-col gap-2">
          <ErrorLine error={error} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {provider.plans.length > 1 ? (
              <ToggleGroup
                aria-label={`${provider.label} plan`}
                size="sm"
                value={[provider.plan]}
                disabled={busy}
                onValueChange={(v: unknown[]) => {
                  const next = v[0] as ProviderPlan | undefined;
                  if (next && next !== provider.plan) void run(() => api.editProvider(provider.id, { plan: next }));
                }}
              >
                {provider.plans.map((plan) => (
                  <ToggleGroupItem key={plan} value={plan}>
                    {PLAN_WORDS[plan]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            ) : (
              <span />
            )}
            <Actions>
              <Button variant="ghost" size="icon-sm" aria-label={`Edit ${provider.label}`} disabled={busy} onClick={() => setMode("edit")}>
                <Icon name="edit" />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${provider.label}`} disabled={busy} onClick={() => setMode("remove")}>
                <Icon name="delete" />
              </Button>
              {provider.connected && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => api.disconnectProvider(provider.id))}>
                  Disconnect
                </Button>
              )}
              {provider.signIn === "openrouter" && (
                <Button size="sm" disabled={busy} onClick={() => void signIn()}>
                  {busy && <Spinner data-icon="inline-start" />}
                  {provider.connected ? "Sign in again" : "Sign in with OpenRouter"}
                </Button>
              )}
              {!provider.custom && (
                <Button
                  variant={provider.signIn ? "ghost" : "outline"}
                  size="sm"
                  disabled={busy}
                  aria-label={provider.connected ? `Replace ${provider.label} key` : provider.signIn ? `Paste a ${provider.label} key` : `Connect ${provider.label}`}
                  onClick={() => setMode("connect")}
                >
                  {provider.connected ? "Replace key" : provider.signIn ? "Paste a key" : "Connect"}
                </Button>
              )}
            </Actions>
          </div>
        </div>
      )}
    </li>
  );
}

function AddCustom({ aliases, change, onDone }: { aliases: string[]; change: Change; onDone: () => void }) {
  const [label, setLabel] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://");
  const [key, setKey] = useState("");
  const [models, setModels] = useState<Record<string, string>>({});
  const [trains, setTrains] = useState(true);
  const [allowLocal, setAllowLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = useId();
  const mapped = Object.fromEntries(Object.entries(models).map(([a, m]) => [a, m.trim()]).filter(([, m]) => m));
  const ready = label.trim() && /^https?:\/\/.+/.test(baseUrl.trim()) && Object.keys(mapped).length > 0;

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const ok = await change(() => api.addProvider({ label: label.trim(), baseUrl: baseUrl.trim(), ...(key.trim() ? { apiKey: key.trim() } : {}), trains, allowLocal, models: mapped }));
      if (ok) onDone();
    } catch (err) {
      setError(wordsFor(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      aria-label="Add an endpoint"
      className="flex flex-col gap-3 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void add();
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${ids}-name`}>Name</Label>
        <Input id={`${ids}-name`} value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} disabled={busy} required />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${ids}-url`}>Base URL</Label>
        <Input id={`${ids}-url`} value={baseUrl} inputMode="url" spellCheck={false} onChange={(e) => setBaseUrl(e.target.value)} disabled={busy} required />
      </div>
      <SecretField mode="edit" label="API key (optional)" value={key} onChange={setKey} disabled={busy} />
      {aliases.map((alias) => (
        <div key={alias} className="flex flex-col gap-1">
          <Label htmlFor={`${ids}-${alias}`}>{alias}</Label>
          <span className="font-mono">
            <Input id={`${ids}-${alias}`} value={models[alias] ?? ""} placeholder="Model ID, or empty" spellCheck={false} onChange={(e) => setModels((m) => ({ ...m, [alias]: e.target.value }))} disabled={busy} />
          </span>
        </div>
      ))}
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`${ids}-trains`}>May train on prompts</Label>
        <Switch id={`${ids}-trains`} checked={trains} onCheckedChange={setTrains} disabled={busy} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`${ids}-local`}>
          <Icon name="lan" />
          Allow local network
        </Label>
        <Switch id={`${ids}-local`} checked={allowLocal} onCheckedChange={setAllowLocal} disabled={busy} />
      </div>
      <ErrorLine error={error} />
      <Actions>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !ready}>
          {busy && <Spinner data-icon="inline-start" />}
          Add
        </Button>
      </Actions>
    </form>
  );
}

/** Where cloud accounts and other endpoints are connected, changed and removed. Keys go to the gateway and never come back. */
export function ProviderSettings({ focus = false }: { focus?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Sent here from somewhere else: shown, and read out, so a screen reader starts where the eye does.
  useEffect(() => {
    if (!focus) return;
    heading.current?.scrollIntoView({ block: "start" });
    heading.current?.focus({ preventScroll: true });
  }, [focus]);
  const { refreshAliases } = useConversation();
  const [state, setState] = useState<ProvidersResponse | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [notice] = useState(takeSignInOutcome);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(null);
    try {
      setState(await api.providers());
    } catch (err) {
      setFailed(wordsFor(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const change: Change = async (work) => {
    const next = await work();
    setState(next);
    void refreshAliases();
    return true;
  };

  const aliases = state ? [...new Set([...DEFAULT_ALIASES.filter((a) => state.providers.some((p) => p.aliases.some((x) => x.alias === a))), ...state.providers.flatMap((p) => p.aliases.map((a) => a.alias))])] : DEFAULT_ALIASES;

  return (
    <section aria-labelledby="settings-providers" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 id="settings-providers" ref={heading} tabIndex={-1} className="font-medium outline-none">
          Model providers
        </h3>
        <p className="text-xs text-muted-foreground">When your desktop can't answer. Your messages go to that provider.</p>
      </div>

      {notice && (
        <p role="status" className={`text-sm ${notice === "connected" ? "" : "text-destructive"}`}>
          {notice === "connected" ? "OpenRouter connected." : "OpenRouter sign-in didn't finish. Try again."}
        </p>
      )}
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
      {!state && !failed && <Spinner aria-label="Loading providers" />}
      {state && (
        <>
          <ul className="flex flex-col gap-3">
            {state.providers.map((provider) => (
              <ProviderRow key={provider.id} provider={provider} canEdit={state.canEdit} change={change} />
            ))}
          </ul>
          {state.canEdit && (
            <>
              {adding ? (
                <AddCustom aliases={aliases} change={change} onDone={() => setAdding(false)} />
              ) : (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {state.hidden.map((p) => (
                    <Button key={p.id} variant="ghost" size="sm" disabled={busy} aria-label={`Add ${p.label} back`} onClick={() => void change(() => api.restoreProviders(p.id)).catch((err: unknown) => setFailed(wordsFor(err)))}>
                      <Icon name="add" data-icon="inline-start" />
                      {p.label}
                    </Button>
                  ))}
                  <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                    <Icon name="add" data-icon="inline-start" />
                    Endpoint
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      void change(() => api.restoreProviders())
                        .catch((err: unknown) => setFailed(wordsFor(err)))
                        .finally(() => setBusy(false));
                    }}
                  >
                    Restore defaults
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
