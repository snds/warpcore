import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  AdaptiveDialog,
  AppFrameColumn,
  AppFrameInset,
  AppFramePageHead,
  Button,
  ConfirmDialog,
  ConfirmDialogConsequence,
  ConfirmDialogConsequences,
  FieldRow,
  FieldRowAction,
  FieldRowValue,
  FilterChip,
  FilterChipGroup,
  FloatButton,
  SecretField,
  SectionHeader,
  TextField,
} from "@unicron/ui";
import type { EditProviderRequest, ProviderInfo, ProviderPlan, ProvidersResponse } from "@warpcore/contracts";
import { api } from "../../chat/api";
import { useConversation } from "../../chat/conversation-state";
import { modelName } from "../../chat/provenance";
import { DetailChrome } from "../../shell/detail-chrome";
import { meta } from "../../shell/format";
import { openSignIn } from "../../shell/open-sign-in";
import { applyProviders, loadProviders, useProviders } from "./providers-store";
import { ACCOUNT_ID, disconnectEffects, KEY_SAVED, PLAN_WORDS, READ_ONLY, TRAINS, wordsFor } from "./words";
import { KeyLine } from "./key-line";
import { AgentLimits } from "./agent-limits";
import { onThisComputer } from "../../shell/projects";
import { useViewer } from "../../shell/status";
import { useFieldCheck, NAME_NEEDED } from "../../layout/field-check";

type Busy = null | "connect" | "save" | "signin";
/** How often a sign-in open in the browser is looked at. */
const AWAY_MS = 2_000;
type Asking = null | "disconnect" | "remove" | "discard";

const isPlan = (value: string): value is ProviderPlan => value === "free" || value === "paid";

/** One critical line beside what failed, in the server's words. */
function Failure({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="type-caption text-critical-text">
      {children}
    </p>
  ) : null;
}

/** Its models, read only: one row per alias, the model it runs in mono. */
function Models({ provider, stacked }: { provider: ProviderInfo; stacked: boolean }) {
  return (
    <div>
      <SectionHeader title="Models" level={3} count={provider.aliases.length} />
      {provider.aliases.map(({ alias, model }) => (
        <FieldRow key={alias} size={stacked ? "stacked" : "default"} label={alias}>
          {modelName(model)}
        </FieldRow>
      ))}
    </div>
  );
}

/**
 * A provider's detail (Warpcore U-22), at `/settings/models/<id>`: a form-size dialog, or a pushed screen
 * on a phone (`screen`). Not connected: its key (and account ID where needed) and Connect, or for
 * OpenRouter, Sign in with OpenRouter with Paste a key beside it. Connected: Status with Disconnect,
 * Key with Replace key (or Sign in again), Plan as chips that apply at once, then its name and one
 * field per alias, and Save. Remove at the footer's start. Disconnect and Remove ask first. A key is
 * never kept: whatever was typed goes when it closes, and closing with something typed asks first.
 */
export function ProviderDetail({ provider, canEdit, screen, onClose }: { provider: ProviderInfo; canEdit: boolean; screen: boolean; onClose: () => void }) {
  const { refreshAliases, aliases } = useConversation();
  const { data: listed } = useProviders();
  const here = onThisComputer(useViewer());
  const formId = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"connect" | "edit">(provider.connected || provider.custom || provider.onServer ? "edit" : "connect");
  const [pasting, setPasting] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [key, setKey] = useState("");
  const [account, setAccount] = useState("");
  const [label, setLabel] = useState(provider.label);
  const [models, setModels] = useState(() => Object.fromEntries(provider.aliases.map((a) => [a.alias, a.model])));
  const [plan, setPlan] = useState(provider.plan);
  const [busy, setBusy] = useState<Busy>(null);
  /** Signing in, in the person's browser. */
  const [away, setAway] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [askError, setAskError] = useState<string | null>(null);

  // Signed in with its own program, or running on this computer: there's no key to replace.
  const noKey = provider.keysUrl === "";
  // Connected and changed on the server, so here it's only used or not.
  const there = provider.onServer === true;
  const stacked = screen;
  const keyShown = mode === "connect" ? !provider.signIn || pasting : replacing;
  const accountOk = !provider.needsAccountId || ACCOUNT_ID.test(account.trim());
  const keyReady = key.trim() !== "" && accountOk;
  const { asked, pass } = useFieldCheck(formId);

  /** Only what changed: a new name, and each alias whose model changed (emptied is off). */
  const changes = (): EditProviderRequest | null => {
    const changed: Record<string, string | null> = {};
    for (const { alias, model } of provider.aliases) {
      const next = (models[alias] ?? "").trim();
      if (next !== model) changed[alias] = next === "" ? null : next;
    }
    const named = label.trim() !== provider.label ? { label: label.trim() } : {};
    const change = {
      ...named,
      ...(Object.keys(changed).length ? { models: changed } : {}),
    };
    return Object.keys(change).length ? change : null;
  };
  const typed = key !== "" || account !== "";
  const dirty = typed || (mode === "edit" && changes() !== null);
  const canSave = label.trim() !== "" && !(replacing && key.trim() && !accountOk);

  const done = (next: ProvidersResponse) => {
    applyProviders(next);
    void refreshAliases();
  };
  // The key, above all, goes with the form.
  const close = () => {
    setKey("");
    setAccount("");
    onClose();
  };
  const tryClose = () => {
    if (busy) return;
    if (dirty) setAsking("discard");
    else close();
  };

  const connect = async () => {
    if (busy || !pass(keyReady)) return;
    setBusy("connect");
    setKeyError(null);
    try {
      done(await api.connectProvider(provider.id, key.trim(), provider.needsAccountId ? account.trim() : undefined));
      close();
    } catch (err) {
      // The refused key stays in the box, to fix.
      setKeyError(wordsFor(err));
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!away) return;
    const timer = setInterval(() => void loadProviders(), AWAY_MS);
    return () => clearInterval(timer);
  }, [away]);
  useEffect(() => {
    if (!away || !provider.connected) return;
    void refreshAliases();
    close();
  }, [away, provider.connected]);

  const save = async () => {
    if (busy || !pass(canSave)) return;
    const change = changes();
    const withKey = replacing && key.trim() !== "";
    if (!change && !withKey) return close();
    setBusy("save");
    setError(null);
    setKeyError(null);
    if (withKey) {
      try {
        done(await api.connectProvider(provider.id, key.trim(), provider.needsAccountId ? account.trim() : undefined));
      } catch (err) {
        setKeyError(wordsFor(err));
        setBusy(null);
        return;
      }
    }
    try {
      if (change) done(await api.editProvider(provider.id, change));
      close();
    } catch (err) {
      setError(wordsFor(err));
      setBusy(null);
    }
  };

  const signIn = async () => {
    if (busy) return;
    setBusy("signin");
    setError(null);
    try {
      if (!(await openSignIn(await api.startOpenRouterSignIn()))) return;
      setBusy(null);
      setAway(true);
    } catch (err) {
      setError(wordsFor(err));
      setBusy(null);
    }
  };

  // Applies at once and says nothing; a failure puts the old plan back, with why.
  const changePlan = async (next: ProviderPlan) => {
    if (next === plan) return;
    const before = plan;
    setPlan(next);
    setPlanError(null);
    try {
      done(await api.editProvider(provider.id, { plan: next }));
    } catch (err) {
      setPlan(before);
      setPlanError(wordsFor(err));
    }
  };

  const ask = (work: () => Promise<ProvidersResponse>) => async () => {
    setAskError(null);
    try {
      done(await work());
      close();
    } catch (err) {
      setAskError(wordsFor(err));
      throw err;
    }
  };

  const keyFields = (
    <>
      {provider.keysUrl && <KeyLine provider={provider} />}
      {provider.needsAccountId && (
        <TextField
          label="Account ID"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          maxLength={32}
          disabled={busy !== null}
          error={account.trim().length === 32 && !accountOk ? "Only 0 to 9 and a to f." : asked && !accountOk ? "Enter the account ID: 32 characters, 0 to 9 and a to f." : undefined}
        />
      )}
      <SecretField
        mode="edit"
        label={`${provider.label} API key`}
        value={key}
        onChange={setKey}
        disabled={busy !== null}
        required
        error={keyError ?? (asked && mode === "connect" && !key.trim() ? `Enter your ${provider.label} API key.` : undefined)}
      />
    </>
  );

  const connectButton = (block: boolean) => (
    <Button type="submit" form={formId} block={block} loading={busy === "connect"}>
      Connect
    </Button>
  );
  const signInButton = (block: boolean) => (
    <Button type="button" block={block} loading={busy === "signin"} onClick={() => void signIn()}>
      Sign in with OpenRouter
    </Button>
  );

  const readOnly = (
    <>
      <p className="type-caption text-text-secondary">{READ_ONLY}</p>
      <div>
        <FieldRow size={stacked ? "stacked" : "default"} label="Status">
          {provider.connected ? "Connected" : "Not connected"}
        </FieldRow>
        <FieldRow size={stacked ? "stacked" : "default"} label="Plan">
          {PLAN_WORDS[provider.plan]}
        </FieldRow>
      </div>
      {provider.trains && <p className="type-caption text-text-secondary">{TRAINS}</p>}
      <Models provider={provider} stacked={stacked} />
    </>
  );

  const connectBody = (
    <>
      {provider.signIn && !pasting ? (
        <>
          {screen && signInButton(true)}
          <div className="flex">
            <Button type="button" variant="ghost" size="sm" onClick={() => setPasting(true)}>
              Paste a key
            </Button>
          </div>
        </>
      ) : (
        <>
          {keyFields}
          {screen && connectButton(true)}
        </>
      )}
      <Failure>{error}</Failure>
      {provider.trains && <p className="type-caption text-text-secondary">{TRAINS}</p>}
      <Models provider={provider} stacked={stacked} />
      <div className="flex">
        <Button type="button" variant="ghost" size="sm" onClick={() => setMode("edit")}>
          Change name and models
        </Button>
      </div>
    </>
  );

  const editBody = (
    <>
      <div>
        <FieldRow size={stacked ? "stacked" : "default"} label="Status" action={provider.connected ? <FieldRowAction onClick={() => setAsking("disconnect")}>Disconnect</FieldRowAction> : undefined}>
          {provider.connected ? (there ? "Connected on your server" : "Connected") : "Not connected"}
        </FieldRow>
        {provider.connected && !provider.custom && !noKey && !replacing && (
          <FieldRow
            size={stacked ? "stacked" : "default"}
            label="Key"
            action={
              provider.signIn ? (
                <FieldRowAction disabled={busy !== null} onClick={() => void signIn()}>
                  Sign in again
                </FieldRowAction>
              ) : (
                <FieldRowAction onClick={() => setReplacing(true)}>Replace key</FieldRowAction>
              )
            }
          >
            <FieldRowValue truncate="wrap">{KEY_SAVED}</FieldRowValue>
          </FieldRow>
        )}
        {provider.plans.length > 1 && (
          <FieldRow size={stacked ? "stacked" : "default"} label="Plan" description={planError ? <span className="text-critical-text">{planError}</span> : undefined}>
            <FilterChipGroup type="single" label="Plan" value={plan} onValueChange={(next) => isPlan(next) && void changePlan(next)}>
              {provider.plans.map((p) => (
                <FilterChip key={p} value={p}>
                  {PLAN_WORDS[p]}
                </FilterChip>
              ))}
            </FilterChipGroup>
          </FieldRow>
        )}
      </div>
      {replacing && keyFields}
      {there ? (
        <>
          {provider.trains && <p className="type-caption text-text-secondary">{TRAINS}</p>}
          <Models provider={provider} stacked={stacked} />
        </>
      ) : (
        <>
          <TextField ref={nameField} label="Name" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} disabled={busy !== null} required error={asked && !label.trim() ? NAME_NEEDED : undefined} />
          {provider.aliases.map(({ alias }) => (
            <TextField
              key={alias}
              label={alias}
              value={models[alias] ?? ""}
              placeholder="Off"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setModels((m) => ({ ...m, [alias]: e.target.value }))}
              disabled={busy !== null}
            />
          ))}
        </>
      )}
      <Failure>{error}</Failure>
    </>
  );

  const body = (
    <form
      id={formId}
      aria-label={canEdit ? (mode === "edit" ? `Edit ${provider.label}` : `Connect ${provider.label}`) : provider.label}
      data-provider-detail={provider.id}
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canEdit) return;
        if (mode === "connect") void connect();
        else void save();
      }}
    >
      {!canEdit ? readOnly : mode === "connect" ? connectBody : editBody}
    </form>
  );

  const removeButton = (
    <Button type="button" variant="ghost-destructive" disabled={busy !== null} onClick={() => setAsking("remove")}>
      Remove
    </Button>
  );
  const primary =
    there ? null : mode === "edit" ? (
      <Button type="submit" form={formId} loading={busy === "save"}>
        Save
      </Button>
    ) : keyShown ? (
      connectButton(false)
    ) : (
      signInButton(false)
    );

  const questions = (
    <>
      <ConfirmDialog
        open={asking === "disconnect"}
        onOpenChange={(open) => !open && setAsking(null)}
        title={`Disconnect ${provider.label}?`}
        description={noKey ? undefined : "Its key is dropped and can't be shown again. Connect it again with a key."}
        confirmLabel="Disconnect"
        tone="destructive"
        error={askError ?? undefined}
        onConfirm={ask(() => api.disconnectProvider(provider.id))}
      >
        {provider.aliases.length > 0 && (
          <ConfirmDialogConsequences aria-label="What changes">
            {disconnectEffects(provider, listed?.providers ?? [], aliases ?? []).map((effect) => (
              <ConfirmDialogConsequence key={effect.alias} icon={effect.icon}>
                {effect.words}
              </ConfirmDialogConsequence>
            ))}
          </ConfirmDialogConsequences>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === "remove"}
        onOpenChange={(open) => !open && setAsking(null)}
        title={`Remove ${provider.label}?`}
        description={noKey && !provider.custom ? undefined : provider.custom ? "Its key goes too." : "Its key goes too. You can add it back later."}
        confirmLabel="Remove"
        tone="destructive"
        error={askError ?? undefined}
        onConfirm={ask(() => api.removeProvider(provider.id))}
      />
      <ConfirmDialog
        open={asking === "discard"}
        onOpenChange={(open) => !open && setAsking(null)}
        title="Discard changes?"
        description="What you typed here isn't kept."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        tone="destructive"
        onConfirm={() => {
          setAsking(null);
          close();
        }}
      />
    </>
  );

  const limits = here && canEdit && provider.connected ? <AgentLimits provider={provider} stacked={stacked} /> : null;
  const overline = meta("Providers", PLAN_WORDS[plan]);

  if (screen)
    return (
      <>
        <DetailChrome
          back={{ onBack: tryClose, label: "Back to Providers" }}
          actions={
            canEdit && mode === "edit" && !there ? <FloatButton size="l" kind="primary" icon="checkmark" label="Save" disabled={busy !== null} onClick={() => void save()} /> : undefined
          }
        />
        <AppFrameColumn aria-label={provider.label}>
          <AppFrameInset>
            <AppFramePageHead size="sm" overline={overline} title={provider.label} />
            <div className="flex flex-col gap-8 pb-8">
              {limits}
              {body}
              {canEdit && <div className="flex">{removeButton}</div>}
            </div>
          </AppFrameInset>
        </AppFrameColumn>
        {questions}
      </>
    );

  return (
    <>
      <AdaptiveDialog
        open
        onOpenChange={(open) => !open && tryClose()}
        size="form"
        height="full"
        overline={overline}
        title={provider.label}
        closeOnOutsideClick={!dirty}
        initialFocus={
          limits
            ? top
            : mode === "edit" && canEdit
              ? nameField
              : // The first box, not the link above it. True is the dialog's own choice, when there's no box.
                () => top.current?.querySelector<HTMLElement>("input") ?? true
        }
        footer={
          canEdit ? (
            <>
              <span className="mr-auto">{removeButton}</span>
              <Button type="button" variant="secondary" disabled={busy === "connect" || busy === "save"} onClick={close}>
                {there ? "Close" : "Cancel"}
              </Button>
              {primary}
            </>
          ) : undefined
        }
      >
        <div ref={top} tabIndex={-1} className="flex flex-col gap-8 outline-none">
          {limits}
          {body}
        </div>
      </AdaptiveDialog>
      {questions}
    </>
  );
}
