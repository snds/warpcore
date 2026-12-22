import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Banner, Button, Icon, IconTile, Progress, RadioGroup, RadioRow, Skeleton, Spinner, TextField, type IconName } from "@unicron/ui";
import type { CreatedWorkspace, FoundWorkspace, Platform, SetupHost, Synced } from "./host";
import { StepPage } from "./step-page";

const TITLE = "Where your work lives";
const ABOUT = "One folder holds your projects, notes, Library and skills.";
const NEW = "new";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** "14 projects · 9 skills · also used by Synapse". */
export function about(it: FoundWorkspace): string {
  const parts = [it.projects > 0 ? count(it.projects, "project") : "No projects yet"];
  if (it.skills > 0) parts.push(count(it.skills, "skill"));
  if (it.synapse) parts.push("also used by Synapse");
  else if (it.changed) parts.push(`last changed ${day(it.changed)}`);
  return parts.join(" · ");
}

export const named = (it: FoundWorkspace) => it.label.join(" › ") || it.path;

/** What the step has learned, kept while the person goes Back and forth. */
export type Looked = { found: FoundWorkspace[]; pick: string; closed?: string[] };

/**
 * The Workspace step. On a Mac the system's folder request opens by itself, and this page stands behind it with a way to
 * bring it back. Then a search, then what it found, with the likeliest picked.
 */
export function Workspace({
  host,
  platform,
  before,
  looked,
  onLooked,
  onDone,
  onBack,
  onFailed,
}: {
  host: SetupHost;
  platform: Platform;
  /** The workspace picked in an earlier setup. */
  before: string | null;
  looked: Looked | null;
  onLooked: (looked: Looked) => void;
  onDone: (workspace: FoundWorkspace) => void;
  onBack: () => void;
  onFailed: (failed: boolean) => void;
}) {
  const [view, setView] = useState<"asking" | "closed" | "looking" | "list" | "new">(looked ? "list" : platform === "mac" ? "asking" : "looking");
  const [parent, setParent] = useState<string | null>(null);
  const [saving, setSaving] = useState<"no" | "yes" | "failed">("no");

  const show = (found: FoundWorkspace[], pick?: string, closed = looked?.closed) => {
    onLooked({ found, closed, pick: pick ?? found.find((it) => it.path === before)?.path ?? found[0]?.path ?? NEW });
    setView("list");
  };

  const look = async () => {
    setView("asking");
    if (!(await host.allowFolders().catch(() => false))) return setView("closed");
    setView("looking");
    const search = await host.findWorkspaces().catch(() => ({ found: [], closed: [] }));
    show(search.found, undefined, search.closed);
  };

  // Once, on the way in: a second request would open behind the first.
  const asked = useRef(looked !== null);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void look();
  });

  const choose = async () => {
    const chosen = await host.chooseFolder().catch(() => null);
    if (!chosen) return;
    const { found } = chosen;
    if (found) {
      show([found, ...(looked?.found ?? []).filter((it) => it.path !== found.path)], found.path);
      return;
    }
    // Not a workspace: the new one can go there.
    setParent(chosen.path);
    if (!looked) onLooked({ found: [], pick: NEW });
    setView("new");
  };

  const keep = async (it: FoundWorkspace) => {
    setSaving("yes");
    onFailed(false);
    try {
      await host.saveWorkspace(it.path);
      onDone(it);
    } catch {
      setSaving("failed");
      onFailed(true);
    }
  };

  const picked = view === "list" ? looked?.found.find((it) => it.path === looked.pick) : undefined;
  const files = useFiles(host, picked?.path ?? null, onFailed);

  if (view === "asking" || view === "closed") {
    return (
      <StepPage
        title={TITLE}
        line="Warpcore is about to look for your workspace."
        onBack={onBack}
        next={{ label: "Continue", onClick: () => {}, disabled: true }}
        aside={
          <Button variant="ghost" onClick={() => void choose()}>
            Choose the folder myself
          </Button>
        }
      >
        <div className="flex flex-col items-center gap-2.5 rounded-2xl bg-surface-selected px-6 py-7 text-center">
          <Icon name="search--locate" size={24} />
          <h2 className="type-section-title">Allow Warpcore to read your filesystem</h2>
          <p className="type-body text-text-secondary">If the dialog didn&apos;t appear click below.</p>
          <Button variant={view === "closed" ? "default" : "secondary"} onClick={() => void look()}>
            Show the request again
          </Button>
        </div>
      </StepPage>
    );
  }

  if (view === "new") {
    return (
      <NewWorkspace
        host={host}
        platform={platform}
        parent={parent}
        onBack={() => {
          onFailed(false);
          setParent(null);
          setView("list");
        }}
        onFailed={onFailed}
        onMade={(made) => {
          show([made, ...(looked?.found ?? [])], made.path);
          void keep(made);
        }}
      />
    );
  }

  const looking = view === "looking" || !looked;
  const found = looked?.found ?? [];
  const closed = looked?.closed ?? [];
  return (
    <StepPage
      title={TITLE}
      line={looking ? ABOUT : found.length === 0 ? `${ABOUT} None found here yet.` : `${ABOUT} Warpcore found ${found.length === 1 ? "this" : "these"}.`}
      onBack={onBack}
      next={{ label: "Continue", onClick: () => (picked ? void keep(picked) : setView("new")), disabled: looking || files.away, busy: saving === "yes" }}
    >
      {saving === "failed" && <Banner tone="critical" size="compact" title="That folder couldn't be used." body="It may have moved. Pick it again, or choose another." />}
      {picked && files.away && <NotHere name={named(picked)} platform={platform} {...files} />}
      {!looking && closed.length > 0 && (
        <Banner
          tone="info"
          size="compact"
          title={`${listed(closed)} ${closed.length === 1 ? "wasn't" : "weren't"} allowed.`}
          body="Warpcore looked everywhere else. It only matters if your workspace is there."
          action={
            <Button size="sm" variant="secondary" onClick={() => void look()}>
              Ask again
            </Button>
          }
        />
      )}
      <RadioGroup aria-label="Workspace" value={looking ? null : (looked?.pick ?? null)} onValueChange={(value) => {
          onFailed(false);
          setSaving("no");
          if (looked) onLooked({ ...looked, pick: value as string });
        }}>
        {looking ? (
          <>
            <GroupTitle>
              <Spinner label="Looking" />
              {platform === "mac" ? "Looking in Documents, Desktop and iCloud Drive…" : "Looking in your folders…"}
            </GroupTitle>
            <Skeleton variant="row" />
            <Skeleton variant="row" />
          </>
        ) : (
          found.length > 0 && <GroupTitle>{platform === "mac" ? "Found on this Mac" : "Found on this computer"}</GroupTitle>
        )}
        {!looking &&
          found.map((it, at) => (
            <RadioRow
              key={it.path}
              variant="card"
              value={it.path}
              label={named(it)}
              description={
                <>
                  {about(it)}
                  {/* The whole path, since two can share a name (Sean, 2026-12-21). */}
                  <span className="type-code-inline block wrap-anywhere">{it.path}</span>
                </>
              }
              leading={<IconTile icon="folder" size="m" />}
              trailing={at === 0 && found.length > 1 ? <Badge tone="success">Best match</Badge> : undefined}
            />
          ))}
        {found.length > 0 && !looking && <GroupTitle>Or</GroupTitle>}
        <RadioRow variant="card" value={NEW} disabled={looking} label="Start a new workspace" description="An empty folder, set up for you" leading={<IconTile icon="folder--add" size="m" />} />
      </RadioGroup>
      {!looking && (
        <div>
          <Button variant="link" onClick={() => void choose()}>
            Choose another folder…
          </Button>
        </div>
      )}
    </StepPage>
  );
}

const listed = (names: string[]) => new Intl.ListFormat("en").format(names);

/** Whether the picked workspace's files are on this computer, and bringing them here. Unknown counts as here: it's no reason to stop. */
function useFiles(host: SetupHost, path: string | null, onFailed: (failed: boolean) => void) {
  const [now, setNow] = useState<{ path: string; synced: Synced } | null>(null);
  const [state, setState] = useState<"still" | "fetching" | "failed">("still");
  const synced = now && now.path === path ? now.synced : null;
  // Another folder can be picked while one downloads: its end is no news then.
  const current = useRef(path);
  current.current = path;

  useEffect(() => {
    if (path === null) return;
    let here = true;
    setState("still");
    void host.synced(path).then((next) => here && setNow({ path, synced: next }), () => {});
    return () => {
      here = false;
    };
  }, [host, path]);

  // Counted again while they come, for the bar.
  useEffect(() => {
    if (state !== "fetching" || path === null) return;
    const timer = setInterval(() => void host.synced(path).then((next) => current.current === path && setNow({ path, synced: next }), () => {}), 1000);
    return () => clearInterval(timer);
  }, [host, path, state]);

  const fetch = async () => {
    if (path === null) return;
    setState("fetching");
    onFailed(false);
    const end = await host.fetch(path).catch(() => null);
    if (current.current !== path) return;
    if (end) setNow({ path, synced: end });
    const failed = !end || end.away > 0;
    setState(failed ? "failed" : "still");
    onFailed(failed);
  };
  return { away: (synced?.away ?? 0) > 0, synced, state, fetch };
}

/** The workspace is listed here, but a sync app still holds its files (canvas, failures). */
function NotHere({ name, platform, synced, state, fetch }: { name: string; platform: Platform; synced: Synced | null; state: "still" | "fetching" | "failed"; fetch: () => Promise<void> }) {
  if (!synced) return null;
  const come = synced.files - synced.away;
  const place = platform === "mac" ? "Mac" : "computer";
  if (state === "fetching") {
    return (
      <div className="flex flex-col gap-2">
        <p className="type-body">
          Downloading {come} of {synced.files} files
        </p>
        <Progress aria-label={`Downloading ${name}`} value={come} max={synced.files} />
      </div>
    );
  }
  const button = (
    <Button size="sm" variant="secondary" onClick={() => void fetch()}>
      {state === "failed" ? "Try again" : "Download"}
    </Button>
  );
  return state === "failed" ? (
    <Banner tone="critical" size="compact" title={`${count(synced.away, "file")} didn't download.`} body="Check your connection and free space, or choose another folder." action={button} />
  ) : (
    <Banner tone="warning" size="compact" title={`${name} isn't all on this ${place} yet.`} body={`${synced.away} of ${synced.files} files are still in the cloud. Warpcore needs them here.`} action={button} />
  );
}

function GroupTitle({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-2 type-label text-text-secondary">{children}</div>;
}

const WHY: Record<Extract<CreatedWorkspace, { ok: false }>["why"], string> = {
  name: "That can't be a folder's name. Leave out marks like / and :",
  "not-empty": "A folder with that name is already there, and it isn't empty.",
  "no-place": "That place isn't there any more. Change where it goes.",
  "not-allowed": "Warpcore isn't allowed to write there. Change where it goes.",
  failed: "The folder couldn't be made. Try again, or change where it goes.",
};

const HOLDS: { icon: IconName; name: string; what: string }[] = [
  { icon: "folder", name: "Projects", what: "one folder per project" },
  { icon: "document", name: "Notes", what: "what each project knows" },
  { icon: "book", name: "Library", what: "what chats make" },
  { icon: "skill-level", name: "Skills", what: "what chats can use" },
];

function NewWorkspace({
  host,
  platform,
  parent,
  onBack,
  onMade,
  onFailed,
}: {
  host: SetupHost;
  platform: Platform;
  /** A folder the person picked for it, or null for the usual place. */
  parent: string | null;
  onBack: () => void;
  onMade: (made: FoundWorkspace) => void;
  onFailed: (failed: boolean) => void;
}) {
  const [name, setName] = useState("workspace");
  const [place, setPlace] = useState(parent);
  const [making, setMaking] = useState(false);
  const [why, setWhy] = useState<Extract<CreatedWorkspace, { ok: false }>["why"] | null>(null);

  useEffect(() => {
    if (parent !== null) return;
    let here = true;
    void host.suggestWorkspace().then(
      (it) => {
        if (!here) return;
        setPlace(it.parent);
        setName(it.name);
      },
      () => {},
    );
    return () => {
      here = false;
    };
  }, [host, parent]);

  const fail = (next: typeof why) => {
    setWhy(next);
    onFailed(next !== null);
  };
  const change = async () => {
    const chosen = await host.chooseFolder().catch(() => null);
    if (!chosen) return;
    fail(null);
    setPlace(chosen.path);
  };
  const make = async () => {
    if (place === null) return;
    setMaking(true);
    fail(null);
    const made = await host.createWorkspace({ parent: place, name }).catch((): CreatedWorkspace => ({ ok: false, why: "failed" }));
    setMaking(false);
    if (made.ok) onMade(made.found);
    else fail(made.why);
  };

  const slash = platform === "windows" ? "\\" : "/";
  const inName = why === "name" || why === "not-empty";
  return (
    <StepPage title="Start a new workspace" line="Warpcore makes the folder and sets it up." onBack={onBack} next={{ label: making ? "Creating" : "Create", onClick: () => void make(), busy: making, disabled: place === null || name.trim() === "" }}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!making && name.trim()) void make();
        }}
      >
        <TextField
          label="Name"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (why) fail(null);
          }}
          error={inName ? WHY[why] : undefined}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </form>
      <section aria-label="Where" className="flex flex-col gap-2">
        <h2 className="type-label">Where</h2>
        <div className="flex items-center gap-3">
          <span className="type-code-inline min-w-0 flex-1 wrap-anywhere">{place === null ? "…" : `${place}${place.endsWith(slash) ? "" : slash}${name.trim()}`}</span>
          <Button variant="secondary" onClick={() => void change()}>
            Change…
          </Button>
        </div>
        {why && !inName ? (
          <Banner tone="critical" size="compact" title={WHY[why]} />
        ) : (
          <p className="type-caption text-text-secondary">Pick a folder that syncs if you want it on other computers.</p>
        )}
      </section>
      <section aria-label="What goes in it" className="rounded-xl bg-surface-selected p-4">
        <ul className="flex flex-col gap-2">
          {HOLDS.map((it) => (
            <li key={it.name} className="flex items-center gap-2 type-body">
              <Icon name={it.icon} size={16} />
              {it.name}
              <span className="type-caption text-text-secondary">{it.what}</span>
            </li>
          ))}
        </ul>
      </section>
      <p className="type-caption text-text-secondary">Plain folders and Markdown files. Synapse and other apps can use them too.</p>
    </StepPage>
  );
}
