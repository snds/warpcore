import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Badge, Button, Icon, Input, Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle, Label, SecretField, Spinner } from "@unicron/ui";
import { type DownloadSourceView, parseSourceUrl, sourceRisk } from "@warpcore/contracts";
import { api, ApiFailure } from "../chat/api";
import { UNDO_MS } from "../shell/undo";

const FALLBACK_ERROR = "That didn't go through. Check your connection and try again.";
const wordsFor = (err: unknown) => (err instanceof ApiFailure ? err.message : FALLBACK_ERROR);
const RISK_WORDS = { 1: "Low risk", 2: "Medium risk", 3: "Higher risk" } as const;
const RISK_FILL = { 1: "bg-info", 2: "bg-warning", 3: "bg-destructive" } as const;

/** Three bars, filled by risk. The words are for screen readers; the bars are for everyone else. */
export function RiskBars({ risk }: { risk: 1 | 2 | 3 }) {
  return (
    <span role="img" aria-label={RISK_WORDS[risk]} title={RISK_WORDS[risk]} className="flex items-end gap-0.5" data-risk={risk}>
      {[1, 2, 3].map((bar) => (
        <span key={bar} className={`h-4 w-1.5 rounded-sm ${bar <= risk ? RISK_FILL[risk] : "bg-muted"}`} />
      ))}
    </span>
  );
}

function Chips({ url, keyHeader, projects, builtIn }: { url: string; keyHeader: string | null; projects: string[]; builtIn?: boolean }) {
  const wholeHost = parseSourceUrl(url)?.pathPrefix === "/";
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant="secondary">
        <Icon name="lock" data-icon="inline-start" />
        Read only
      </Badge>
      {keyHeader && (
        <Badge variant="outline">
          <Icon name="key" data-icon="inline-start" />
          Your key
        </Badge>
      )}
      {wholeHost && !builtIn && <Badge variant="outline">Whole host</Badge>}
      {builtIn && <Badge variant="outline">Built in</Badge>}
      {projects.length === 0 ? <Badge variant="outline">All projects</Badge> : projects.map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}
    </span>
  );
}

function SourceRow({ source, onRemove }: { source: DownloadSourceView; onRemove: () => void }) {

  return (
    <Item variant="outline" size="sm" data-source={source.id}>
      <ItemMedia>
        <Icon name="cloud_download" />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{source.name}</ItemTitle>
        <ItemDescription>
          <span className="break-all font-mono text-xs">{source.url}</span>
        </ItemDescription>
        <Chips url={source.url} keyHeader={source.keyHeader} projects={source.projects} />
      </ItemContent>
      <ItemActions>
        <RiskBars risk={sourceRisk(source)} />
        {/* At once, with Undo. Its key never comes back, so it's only removed once Undo has had its time. */}
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${source.name}`} onClick={onRemove}>
          <Icon name="delete" />
        </Button>
      </ItemActions>
    </Item>
  );
}

function AddSource({ keysAllowed, onAdded, onCancel }: { keysAllowed: boolean; onAdded: () => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("https://");
  const [projects, setProjects] = useState("");
  const [withKey, setWithKey] = useState(false);
  const [header, setHeader] = useState("Authorization");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { name: useId(), url: useId(), projects: useId(), header: useId() };

  const address = parseSourceUrl(url);
  const tags = projects
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  const keyHeader = withKey && key.trim() ? header.trim() : null;
  const ready = name.trim() && address && (!withKey || (key.trim() && header.trim() && address.scheme === "https"));

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.createSource({ name: name.trim(), url: url.trim(), projects: tags, ...(keyHeader ? { key: { header: keyHeader, value: key.trim() } } : {}) });
      onAdded();
    } catch (err) {
      setError(wordsFor(err));
      setBusy(false);
    }
  };

  return (
    <form
      aria-label="Add a source"
      className="flex flex-col gap-3 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void add();
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={ids.name}>Name</Label>
        <Input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="Company registry" maxLength={80} disabled={busy} required />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={ids.url}>Address</Label>
        <Input id={ids.url} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://codeload.github.com/you/" inputMode="url" disabled={busy} required aria-invalid={url.length > 8 && !address ? true : undefined} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={ids.projects}>Projects</Label>
        <Input id={ids.projects} value={projects} onChange={(e) => setProjects(e.target.value)} placeholder="All projects" disabled={busy} />
      </div>
      {keysAllowed && !withKey && (
        <div className="flex">
          <Button type="button" variant="ghost" size="sm" onClick={() => setWithKey(true)}>
            <Icon name="key" data-icon="inline-start" />
            Add a key
          </Button>
        </div>
      )}
      {withKey && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor={ids.header}>Key header</Label>
            <Input id={ids.header} value={header} onChange={(e) => setHeader(e.target.value)} disabled={busy} />
          </div>
          <SecretField mode="edit" label="Key" value={key} onChange={setKey} disabled={busy} required />
        </div>
      )}
      {address && (
        <div className="flex items-center justify-between gap-2" aria-live="polite">
          <Chips url={url} keyHeader={keyHeader} projects={tags} />
          <RiskBars risk={sourceRisk({ url, keyHeader })} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !ready}>
          {busy && <Spinner data-icon="inline-start" />}
          Add
        </Button>
      </div>
    </form>
  );
}

/** Where a removed source was, with Undo in reach of the same finger or key. */
function RemovedRow({ name, onUndo }: { name: string; onUndo: () => void }) {
  const undo = useRef<HTMLButtonElement>(null);
  // Focus was on Remove, which has gone. Undo is where it went.
  useEffect(() => undo.current?.focus(), []);
  return (
    <Item variant="muted" size="sm">
      <ItemContent>
        <ItemDescription>Removed {name}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button ref={undo} variant="outline" size="sm" onClick={onUndo}>
          Undo
        </Button>
      </ItemActions>
    </Item>
  );
}

const NPM: DownloadSourceView = { id: "npm", name: "npm registry", url: "https://registry.npmjs.org/", projects: [], keyHeader: null, createdAt: new Date(0).toISOString() };

/** Where tasks may download from. Keys go in once and never come back. */
export function SourceSettings() {
  const [state, setState] = useState<{ sources: DownloadSourceView[]; keysAllowed: boolean } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /**
   * Removed on screen, still on the server until Undo has had its time: a source's key never comes
   * back. Undo sits where the row was, since Settings is a sheet that a toast can't be reached through.
   */
  const [removing, setRemoving] = useState<ReadonlySet<string>>(() => new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const forget = (id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setRemoving((ids) => {
      const next = new Set(ids);
      next.delete(id);
      return next;
    });
  };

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

  const commit = useCallback(
    (id: string) => {
      timers.current.delete(id);
      api.removeSource(id).then(
        () => void load(),
        (err: unknown) => {
          setFailed(wordsFor(err));
          setRemoving((ids) => {
            const next = new Set(ids);
            next.delete(id);
            return next;
          });
        },
      );
    },
    [load],
  );

  const remove = (id: string) => {
    setRemoving((ids) => new Set(ids).add(id));
    timers.current.set(
      id,
      setTimeout(() => commit(id), UNDO_MS),
    );
  };

  // Closing Settings is moving on: anything waiting on Undo goes now.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const [id, timer] of pending) {
        clearTimeout(timer);
        void api.removeSource(id).catch(() => {});
      }
      pending.clear();
    };
  }, []);

  return (
    <section aria-labelledby="settings-sources" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 id="settings-sources" className="font-medium">
          Download sources
        </h3>
        <p className="text-xs text-muted-foreground">Where tasks can download from. Nothing else is reachable.</p>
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
      {!state && !failed && <Spinner aria-label="Loading sources" />}
      {state && (
        <>
          <ItemGroup>
            <div role="listitem">
            <Item variant="outline" size="sm" data-source="npm">
              <ItemMedia>
                <Icon name="deployed_code" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{NPM.name}</ItemTitle>
                <ItemDescription>
                  <span className="break-all font-mono text-xs">{NPM.url}</span>
                </ItemDescription>
                <Chips url={NPM.url} keyHeader={null} projects={[]} builtIn />
              </ItemContent>
              <ItemActions>
                <RiskBars risk={1} />
              </ItemActions>
            </Item>
            </div>
            {state.sources.map((source) => (
              <div key={source.id} role="listitem">
                {removing.has(source.id) ? (
                  <RemovedRow name={source.name} onUndo={() => forget(source.id)} />
                ) : (
                  <SourceRow source={source} onRemove={() => remove(source.id)} />
                )}
              </div>
            ))}
          </ItemGroup>
          {adding ? (
            <AddSource
              keysAllowed={state.keysAllowed}
              onCancel={() => setAdding(false)}
              onAdded={() => {
                setAdding(false);
                void load();
              }}
            />
          ) : (
            <div className="flex">
              <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                <Icon name="add" data-icon="inline-start" />
                Add a source
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
