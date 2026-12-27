import { useCallback, useEffect, useId, useState, useSyncExternalStore } from "react";
import {
  AdaptiveDialog,
  Badge,
  Banner,
  Button,
  ConfirmDialog,
  DropdownMenuItem,
  EmptyState,
  FieldRow,
  ListRow,
  SecretField,
  SectionHeader,
  Skeleton,
  TextField,
  useAppFrame,
  type BadgeTone,
} from "@unicron/ui";
import { type DownloadSourceView, parseSourceUrl, sourceRisk } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { count, meta, riskWord } from "../shell/format";
import { useUndoToast } from "../shell/toasts";
import { useFieldCheck, NAME_NEEDED } from "../layout/field-check";

const FALLBACK_ERROR = "That didn't go through. Check your connection and try again.";
const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : FALLBACK_ERROR);

/** The word carries the risk; the tone only backs it up (question 24 replaces the three bars). */
const RISK_TONE: Record<1 | 2 | 3, BadgeTone> = { 1: "neutral", 2: "warning", 3: "critical" };

export const riskBadge = (risk: 1 | 2 | 3) => (
  <Badge tone={RISK_TONE[risk]} data-risk={risk}>
    {riskWord(risk)}
  </Badge>
);

/** A source's facts, as one meta line: `read only · your key · whole host · built in · all projects`. */
export function sourceMeta({ url, keyHeader, projects, builtIn = false }: { url: string; keyHeader: string | null; projects: string[]; builtIn?: boolean }): string {
  const wholeHost = !builtIn && parseSourceUrl(url)?.pathPrefix === "/";
  return meta("Read only", keyHeader && "Your key", wholeHost && "Whole host", builtIn && "Built in", projects.length ? projects.join(", ") : "All projects");
}

/**
 * The address, in code type. It wraps anywhere and the row keeps two lines of it: Unicron's middle cut
 * (`TruncatedText cut="middle"`) cut both ends of a short address inside a list row's detail on a phone
 * (a gap in the hand-off), so it isn't used here yet.
 */
function Address({ url }: { url: string }) {
  return <span className="type-code-inline break-all">{url}</span>;
}

const NPM: DownloadSourceView = { id: "npm", name: "npm registry", url: "https://registry.npmjs.org/", projects: [], keyHeader: null, createdAt: new Date(0).toISOString() };

function SourceRow({ source, builtIn = false, onRemove }: { source: DownloadSourceView; builtIn?: boolean; onRemove?: () => void }) {
  // A phone has no room for the badge and Remove side by side: Remove goes in the row's menu, which is always shown on touch.
  const { phone } = useAppFrame();
  return (
    <ListRow
      render={<li />}
      data-source={source.id}
      title={source.name}
      meta={sourceMeta({ ...source, builtIn })}
      detail={<Address url={source.url} />}
      badge={riskBadge(builtIn ? 1 : sourceRisk(source))}
      menu={onRemove && phone ? <DropdownMenuItem onClick={onRemove}>Remove</DropdownMenuItem> : undefined}
      action={
        onRemove && !phone && (
          // At once, with Undo in a toast. Its key never comes back, so it's only removed once Undo has had its time.
          <Button variant="ghost" size="sm" aria-label={`Remove ${source.name}`} onClick={onRemove}>
            Remove
          </Button>
        )
      }
    />
  );
}

type Draft = { name: string; url: string; projects: string; withKey: boolean; header: string; key: string };
const EMPTY_DRAFT: Draft = { name: "", url: "https://", projects: "", withKey: false, header: "Authorization", key: "" };

/**
 * Add source (Warpcore U-23): a form-size dialog, a full-height sheet on a phone. The address is checked as
 * it's typed, after its first 8 characters; a preview shows the meta and the risk the row will have.
 * Closing with typed text asks "Discard changes?", since the form may hold a key; a key is never kept.
 */
function AddSource({ open, keysAllowed, onClose, onAdded }: { open: boolean; keysAllowed: boolean; onClose: () => void; onAdded: () => void }) {
  const formId = useId();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const set = (change: Partial<Draft>) => setDraft((now) => ({ ...now, ...change }));

  const address = parseSourceUrl(draft.url);
  const tags = draft.projects
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  const keyHeader = draft.withKey && draft.key.trim() ? draft.header.trim() : null;
  const httpKey = draft.withKey && address?.scheme === "http";
  const badAddress = draft.url.trim().length > 8 && !address;
  const ready = Boolean(draft.name.trim() && address && (!draft.withKey || (draft.key.trim() && draft.header.trim() && !httpKey)));
  const { asked, pass, clear } = useFieldCheck(formId);
  const typed = draft.name !== "" || draft.url !== EMPTY_DRAFT.url || draft.projects !== "" || draft.key !== "" || draft.header !== EMPTY_DRAFT.header;

  // Whatever was typed, the key above all, goes when the form closes.
  const close = () => {
    clear();
    setDraft(EMPTY_DRAFT);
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
      await api.createSource({ name: draft.name.trim(), url: draft.url.trim(), projects: tags, ...(keyHeader ? { key: { header: keyHeader, value: draft.key.trim() } } : {}) });
      setDraft(EMPTY_DRAFT);
      setBusy(false);
      onAdded();
    } catch (err) {
      setError(wordsFor(err));
      setBusy(false);
    }
  };

  const fields = (
    <form
      id={formId}
      aria-label="Add source"
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <TextField label="Name" autoFocus value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Company registry" maxLength={80} disabled={busy} required error={asked && !draft.name.trim() ? NAME_NEEDED : undefined} />
      <TextField
        label="Address"
        value={draft.url}
        onChange={(e) => set({ url: e.target.value })}
        inputMode="url"
        disabled={busy}
        required
        error={badAddress || (asked && !address) ? "An http or https address of a host outside this server, with no query and no login." : undefined}
      />
      <TextField label="Projects" value={draft.projects} onChange={(e) => set({ projects: e.target.value })} placeholder="All projects" disabled={busy} />
      {keysAllowed && !draft.withKey && (
        <div className="flex">
          <Button type="button" variant="ghost" size="sm" onClick={() => set({ withKey: true })}>
            Add a key
          </Button>
        </div>
      )}
      {draft.withKey && (
        <>
          <TextField label="Key header" value={draft.header} onChange={(e) => set({ header: e.target.value })} disabled={busy} error={asked && !draft.header.trim() ? "Enter the header the key goes in." : undefined} />
          <SecretField mode="edit" label="Key" value={draft.key} onChange={(key) => set({ key })} disabled={busy} required error={httpKey ? "A key needs an https address." : asked && !draft.key.trim() ? "Enter the key." : undefined} />
        </>
      )}
      <div aria-live="polite">
        {address && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span className="type-meta min-w-0 text-text-label">{sourceMeta({ url: draft.url, keyHeader, projects: tags })}</span>
            {riskBadge(sourceRisk({ url: draft.url, keyHeader }))}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="type-caption text-critical-text">
          {error}
        </p>
      )}
    </form>
  );

  const discard = (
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
  );

  return (
    <>
      <AdaptiveDialog
        open={open}
        onOpenChange={(next) => !next && tryClose()}
        size="form"
        height="full"
        title="Add source"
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
        {fields}
      </AdaptiveDialog>
      {discard}
    </>
  );
}

/**
 * Sources removed on screen and still on the server until Undo has had its time: a source's key never
 * comes back. Kept here, above the page, with the toast's timer (shell/toasts.tsx), so leaving
 * Settings neither brings the row back nor ends Undo early.
 */
const removals = { pending: new Set<string>(), failure: null as string | null, listeners: new Set<() => void>(), version: 0 };
const changed = () => {
  removals.version += 1;
  removals.listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  removals.listeners.add(listener);
  return () => removals.listeners.delete(listener);
};

function useRemovals() {
  useSyncExternalStore(subscribe, () => removals.version);
  return removals;
}

/** Where focus goes back to once a removal's toast has gone, and when Add source closes. */
const ADD_SOURCE_ID = "add-source";

/**
 * Where tasks may download from (Warpcore U-23). npm is always first and can't be removed. Remove takes
 * a row away at once, with Undo; the source is deleted when the toast leaves. Keys go in once and
 * never come back.
 */
export function SourceSettings() {
  const [state, setState] = useState<{ sources: DownloadSourceView[]; keysAllowed: boolean } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { pending: removing, failure: removeFailed } = useRemovals();
  const offerUndo = useUndoToast();

  const load = useCallback(async () => {
    setFailed(null);
    try {
      setState(await api.sources());
    } catch (err) {
      setFailed(wordsFor(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A removal that went through, or didn't: the list as the server has it now.
  const settled = removals.pending.size;
  useEffect(() => {
    if (state) void load();
    // Only when a removal settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  /** Off the list at once; off the server once Undo has had its time, here or anywhere else in the app. */
  const remove = (source: DownloadSourceView) => {
    const { id } = source;
    removals.pending.add(id);
    removals.failure = null;
    changed();
    offerUndo({
      what: `Removed ${source.name}`,
      // Focus was on Remove, which has gone: it goes to Undo, and back to Add source when the toast leaves.
      takeFocus: true,
      returnFocus: () => document.getElementById(ADD_SOURCE_ID),
      undo: () => {
        removals.pending.delete(id);
        changed();
      },
      done: () => {
        api.removeSource(id).then(
          () => {
            removals.pending.delete(id);
            changed();
          },
          (err: unknown) => {
            removals.pending.delete(id);
            removals.failure = wordsFor(err);
            changed();
          },
        );
      },
    });
  };

  const shown = state ? state.sources.filter((s) => !removing.has(s.id)) : [];
  const problem = failed ?? removeFailed;
  const closeAdd = () => {
    setAdding(false);
    // Back to what opened it once the form has gone.
    requestAnimationFrame(() => document.getElementById(ADD_SOURCE_ID)?.focus());
  };
  const addSource = (
    <AddSource
      open={adding}
      keysAllowed={state?.keysAllowed ?? false}
      onClose={closeAdd}
      onAdded={() => {
        closeAdd();
        void load();
      }}
    />
  );

  return (
    <section aria-label="Download sources">
      <SectionHeader
        title="Download sources"
        count={state ? count(shown.length + 1) : undefined}
        level={3}
        action={
          state && (
            <Button id={ADD_SOURCE_ID} variant="ghost" size="sm" onClick={() => setAdding(true)}>
              Add source
            </Button>
          )
        }
      />
      <p className="type-caption pb-2 text-text-secondary">Where tasks can download from. Nothing else is reachable.</p>
      {problem && state && <Banner tone="critical" title={problem} action={<Button variant="secondary" size="sm" onClick={() => void load()}>Try again</Button>} />}
      {!state && failed && <EmptyState tone="critical" title="Couldn't load the sources" body={failed} action={<Button variant="secondary" onClick={() => void load()}>Try again</Button>} />}
      {!state && !failed && (
        <div aria-label="Loading sources" className="flex flex-col gap-5 pt-4">
          <Skeleton />
          <Skeleton />
        </div>
      )}
      {state && (
        <ul role="list" className="row-group">
          <SourceRow source={NPM} builtIn />
          {shown.map((source) => (
            <SourceRow key={source.id} source={source} onRemove={() => remove(source)} />
          ))}
        </ul>
      )}
      {addSource}
    </section>
  );
}

/**
 * The Tasks section (Warpcore U-23): what a task may do without asking. Review is the fact it is (the
 * drawn "Ask before merge"): every change waits for the person. Then where a task may download from.
 */
export function TaskSettings() {
  const { phone } = useAppFrame();
  return (
    <div className="flex flex-col gap-8">
      <div>
        <SectionHeader title="Review" level={3} />
        <FieldRow size={phone ? "stacked" : "default"} label="Before anything lands">
          You review every task's changes.
        </FieldRow>
      </div>
      <SourceSettings />
    </div>
  );
}
