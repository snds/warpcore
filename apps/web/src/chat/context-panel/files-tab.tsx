import { useCallback, useEffect, useMemo, useState } from "react";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CopyButton, DiffSection, EmptyState, Icon, IconButton, Skeleton } from "@unicron/ui";
import type { RepoFiles } from "@warpcore/contracts/repo-files";
import { changedFiles, mostFirst, type ChangedFile } from "../../tasks/changed-files";
import { api } from "../api";
import { useContextControls } from "../panel-state";
import type { Changes } from "./data";
import { FileCounts, FileName, StateLetter } from "./file-bits";
import { plainLines } from "./same-lines";
import { AboveBody, usePanelHead, usePanelSlots } from "./slots";

/** Changed files named before the rest wait behind a count. */
const CHANGED = 5;
/** Files listed for a search. */
const FOUND = 60;

/** One folder's own files and folders, folders first, by name. */
export function inFolder(files: readonly string[], folder: string): { folders: string[]; files: string[] } {
  const start = folder ? `${folder}/` : "";
  const folders = new Set<string>();
  const own: string[] = [];
  for (const path of files) {
    if (!path.startsWith(start)) continue;
    const rest = path.slice(start.length);
    const cut = rest.indexOf("/");
    if (cut === -1) own.push(path);
    else folders.add(start + rest.slice(0, cut));
  }
  const byName = (a: string, b: string) => a.localeCompare(b);
  return { folders: [...folders].sort(byName), files: own.sort(byName) };
}

/** The files of the chat's repo. Null where there's none to look in, or this server can't. */
function useRepoFiles(sessionId: string, repo: string | null) {
  const [read, setRead] = useState<{ for: string; files: RepoFiles | null } | null>(null);
  const key = `${sessionId} ${repo}`;
  useEffect(() => {
    if (!repo) return;
    let current = true;
    api.chatFiles(sessionId).then(
      (files) => current && setRead({ for: key, files }),
      () => current && setRead({ for: key, files: null }),
    );
    return () => {
      current = false;
    };
  }, [key, repo, sessionId]);
  return { files: read?.for === key ? read.files : null, loading: repo !== null && read?.for !== key };
}

/** The chat's repo: what its work changed first, then everything else, by folder. A changed file opens in Changes, any other one here. */
export function FilesTab({ sessionId, repo, changes }: { sessionId: string; repo: string | null; changes: Changes | null }) {
  const { files: read, loading } = useRepoFiles(sessionId, repo);
  const { showChanges } = useContextControls();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [every, setEvery] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const changed = useMemo(() => changedFiles(changes?.diff ?? null, changes?.task.waiting?.kind === "proposal" ? changes.task.waiting.files : null).sort(mostFirst), [changes]);
  const rest = useMemo(() => {
    const own = new Set(changed.map((it) => it.path));
    return (read?.files ?? []).filter((path) => !own.has(path));
  }, [changed, read]);

  if (viewing) return <FileView sessionId={sessionId} path={viewing} onBack={() => setViewing(null)} />;
  if (changed.length === 0 && !read)
    return loading ? (
      <div role="status" aria-label="Loading files" className="flex flex-col gap-3">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    ) : (
      <EmptyState size="sm" icon="folder" title={repo ? "Files aren't available here" : "No repo in this chat"} />
    );

  const words = query.trim().toLowerCase();
  const has = (path: string) => path.toLowerCase().includes(words);
  const changedShown = words ? changed.filter((it) => has(it.path)) : every || changed.length === CHANGED + 1 ? changed : changed.slice(0, CHANGED);
  const more = words ? 0 : changed.length - changedShown.length;
  const found = words ? rest.filter(has).slice(0, FOUND) : [];

  const changedRow = (file: ChangedFile) => (
    <CommandItem key={file.path} value={`changed ${file.path}`} onSelect={() => showChanges(changes!.task.id, file.path)}>
      <StateLetter state={file.state} />
      <FileName path={file.path} />
      <FileCounts file={file} />
    </CommandItem>
  );
  const fileRow = (path: string, depth: number, folder: boolean) => (
    <CommandItem key={path} value={`file ${path}`} onSelect={() => setViewing(path)}>
      <Deep by={depth} leaf />
      <Icon name="document" size="sm" />
      {folder ? <FileName path={path} /> : <span className="min-w-0 flex-1 truncate">{path.split("/").at(-1)}</span>}
    </CommandItem>
  );
  const folderRows = (folder: string, depth: number): React.ReactNode => {
    const { folders, files } = inFolder(rest, folder);
    return (
      <>
        {folders.map((it) => {
          const shown = open.has(it);
          const name = it.split("/").at(-1)!;
          return [
            <CommandItem
              key={it}
              value={`folder ${it}`}
              aria-label={`${name}, folder, ${shown ? "open" : "closed"}`}
              onSelect={() =>
                setOpen((was) => {
                  const next = new Set(was);
                  if (!next.delete(it)) next.add(it);
                  return next;
                })
              }
            >
              <Deep by={depth} />
              <Icon name={shown ? "chevron--down" : "chevron--right"} size="sm" />
              <Icon name={shown ? "folder--open" : "folder"} size="sm" />
              <span className="min-w-0 flex-1 truncate">{name}</span>
            </CommandItem>,
            shown && <Inside key={`${it}/`}>{folderRows(it, depth + 1)}</Inside>,
          ];
        })}
        {files.map((path) => fileRow(path, depth, false))}
      </>
    );
  };

  return (
    <div data-tab="files" className="-mx-2">
      <Command label="Find a file" shouldFilter={false}>
        <CommandInput placeholder="Find a file" autoCapitalize="off" spellCheck={false} value={query} onValueChange={setQuery} />
        <CommandList scrolls={false}>
          {changedShown.length > 0 && (
            <CommandGroup heading="Changed in this chat">
              {changedShown.map(changedRow)}
              {more > 0 && (
                <CommandItem value="more" onSelect={() => setEvery(true)}>
                  <Icon name="chevron--down" size="sm" />
                  {`${more} more`}
                </CommandItem>
              )}
            </CommandGroup>
          )}
          {rest.length > 0 && (!words || found.length > 0) && <CommandGroup heading={changedShown.length > 0 ? "Everything else" : undefined}>{words ? found.map((path) => fileRow(path, 0, true)) : folderRows("", 0)}</CommandGroup>}
          {loading && <Skeleton variant="row" />}
          {words && changedShown.length + found.length === 0 && (
            <p role="status" className="px-3 py-2 type-caption text-muted-foreground">
              No file by that name
            </p>
          )}
        </CommandList>
      </Command>
      {read?.more && <p className="px-4 py-2 type-caption text-text-secondary">This repo has more files than fit here.</p>}
    </div>
  );
}

const Inside = ({ children }: { children: React.ReactNode }) => <>{children}</>;

/** How far in a row stands. A file lines up with its folder's name, past the arrow. */
function Deep({ by, leaf = false }: { by: number; leaf?: boolean }) {
  const steps = by + (leaf ? 1 : 0);
  return steps > 0 ? <span aria-hidden className="shrink-0" style={{ width: `calc(var(--spacing) * ${steps * 4})` }} /> : null;
}

function FileView({ sessionId, path, onBack }: { sessionId: string; path: string; onBack: () => void }) {
  const { form } = usePanelSlots();
  const [text, setText] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    setText(undefined);
    api.chatFile(sessionId, path).then(
      (read) => current && setText(read),
      () => current && setText(null),
    );
    return () => {
      current = false;
    };
  }, [path, sessionId]);
  const lines = useMemo(() => (text ? plainLines(text) : []), [text]);
  const back = useCallback(onBack, []); // eslint-disable-line react-hooks/exhaustive-deps
  const named = form === "phone" || form === "sheet";
  usePanelHead(useMemo(() => (named ? { title: path.split("/").at(-1)!, detail: path.split("/").slice(0, -1).join("/"), onBack: back } : null), [back, named, path]));
  return (
    <div data-tab="file" className="-mx-4 flex flex-col">
      <AboveBody>
        {!named && <IconButton icon="arrow--left" size="icon-sm" label="Back to files" onClick={onBack} />}
        {!named && (
          <h3 className="flex min-w-0 flex-1 type-ui-emphasis">
            <FileName path={path} />
          </h3>
        )}
        {text && (
          <span className="ms-auto">
            <CopyButton text={text} label="Copy file" />
          </span>
        )}
      </AboveBody>
      {text === undefined ? (
        <div role="status" aria-label="Loading the file" className="flex flex-col gap-3 px-4">
          <Skeleton variant="row" />
        </div>
      ) : text === null ? (
        <EmptyState size="sm" icon="document" title="This file can't be shown" />
      ) : (
        <DiffSection path={path} state="modified" lines={lines} headless wrap={form === "phone"} aria-label={path} />
      )}
    </div>
  );
}
