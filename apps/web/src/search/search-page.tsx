import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AppFrameColumn, Banner, Button, EmptyState, FilterChip, FilterChipGroup, Highlight, Icon, IconTile, ListRow, SearchField, SectionHeader, Skeleton, useAppFrame, type IconName } from "@unicron/ui";
import { searchWords, type Automation, type Project, type Session } from "@warpcore/contracts";
import { useOpenCreate } from "../shell/create";
import { UNTITLED_CHAT } from "../chat/title";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { ChatRow, ChatRowHostProvider } from "../chat/chat-row";
import { AUTOMATIONS_PATH, docPath, NEW_PATH, pathFor, projectPath, projectSettingsPath, sessionPath, taskPath, type Route } from "../chat/route";
import { DocRow } from "../docs/doc-row";
import { count, meta } from "../shell/format";
import { goBack, navigate } from "../shell/navigation";
import { ShellNotices } from "../shell/notices";
import { projectHref, projectMark, useInactiveProjects, useProjects } from "../shell/projects";
import { TaskRow } from "../tasks/task-row";
import { NEW_DRAFT, saveDraft } from "../chat/drafts";
import { useChatActions } from "./chat-actions";
import { askDraft, hitsOf, KIND_WORD, ranked } from "./hits";
import type { HitKind } from "./words";
import { useSearch, type Found } from "./use-search";
import { holdsWords, scopeOf, SECTION_LIMIT, TASK_CAP, type Scope } from "./words";

/**
 * Search with nothing typed (page review, Search layer: "Recent" and "Do"): the newest chats, then the two ways to
 * start. Before, the screen stood empty above the field.
 */
function SearchStart({ sessions }: { sessions: readonly Session[] }) {
  const { phone } = useAppFrame();
  const openCreate = useOpenCreate();
  const recent = sessions.filter((s) => !s.archivedAt).slice(0, 3);
  return (
    <div className={`flex flex-col gap-4 ${phone ? "px-3" : ""}`}>
      {recent.length > 0 && (
        <section aria-label="Recent" className="flex flex-col gap-1">
          <SectionHeader title="Recent" level={2} />
          <div role="list" aria-label="Recent" className="row-group">
            {recent.map((chat) => (
              <ListRow key={chat.id} role="listitem" metaStyle="plain" href={sessionPath(chat.id)} leading={<Icon name="chat" tone="muted" />} title={chat.title?.trim() || UNTITLED_CHAT} />
            ))}
          </div>
        </section>
      )}
      <section aria-label="Do" className="flex flex-col gap-1">
        <SectionHeader title="Do" level={2} />
        <div role="list" aria-label="Do" className="row-group">
          <ListRow role="listitem" metaStyle="plain" href={NEW_PATH} leading={<Icon name="add" tone="muted" />} title="New chat" />
          <ListRow role="listitem" metaStyle="plain" onClick={() => openCreate("task")} leading={<Icon name="task" tone="muted" />} title="New task" />
        </div>
      </section>
    </div>
  );
}

/** The field's id, so `/` can put the caret in it from anywhere (shell/shell.tsx names the same one). */
export const SEARCH_FIELD_ID = "search-words";

const CHIPS: { scope: Scope; label: string }[] = [
  { scope: "all", label: "All" },
  { scope: "tasks", label: "Tasks" },
  { scope: "docs", label: "Library" },
  { scope: "chats", label: "Chats" },
];

/** How many a search found, once it has: a section at its limit says `30+`, and so does a sum that holds one. */
type Tally = { n: number; more: boolean };
const tallyOf = (...found: Found<unknown>[]): Tally | null =>
  found.every((one) => one.state === "done") ? found.reduce<Tally>((sum, one) => (one.state === "done" ? { n: sum.n + one.items.length, more: sum.more || one.more } : sum), { n: 0, more: false }) : null;
const shown = (tally: Tally | null) => (tally ? `${count(tally.n)}${tally.more ? "+" : ""}` : undefined);

/** A section's results without the one already shown as the best match. */
function without<T>(found: Found<T>, keyOf: (item: T) => string, key: string | undefined): Found<T> {
  return key && found.state === "done" ? { ...found, items: found.items.filter((item) => keyOf(item) !== key) } : found;
}

const BEST_ICON: Record<HitKind, IconName> = { chat: "chat", task: "task", canvas: "notebook", note: "notebook" };
/**
 * One kind of result, under its header and count. While it's being asked for, rows' outlines. When
 * its search failed, that alone, with a way to try again; the other sections are not held up by it.
 * With nothing found it leaves no trace.
 */
function ResultSection<T>({ title, found, onRetry, foot, children }: { title: string; found: Found<T>; onRetry: () => void; foot?: ReactNode; children: (item: T) => ReactNode }) {
  // On a phone the rows reach the screen's edges with their own 16 inside, as on Tasks and Docs (Mobile 13):
  // the header takes its inset, and everything else here its 16.
  // Every list's look (visual QA, 2026-11-29): the header on the card's edge, the rows in one rounded group with
  // dividers. A phone keeps the column 12 in from the screen's edges, as the box below does.
  const { phone } = useAppFrame();
  const pad = "";
  if (found.state === "idle" || (found.state === "done" && found.items.length === 0)) return null;
  return (
    <section aria-label={title} aria-busy={found.state === "searching" || undefined} className={`flex flex-col gap-1 ${phone ? "px-3" : ""}`}>
      <SectionHeader title={title} level={2} />
      {found.state === "searching" ? (
        <div className={`flex flex-col gap-5 py-5 ${pad}`}>
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      ) : found.state === "failed" ? (
        <div className={`py-4 ${pad}`}>
          <Banner
            tone="critical"
            size="compact"
            body={`${title} couldn't be searched. Check your connection and try again.`}
            action={
              <Button variant="secondary" size="sm" onClick={onRetry}>
                Try again
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div role="list" aria-label={title} className="row-group">
            {found.items.map(children)}
          </div>
          {found.more && <p className={`type-meta text-muted-foreground pt-3 ${pad}`}>Showing the first {SECTION_LIMIT}. Add words to narrow it.</p>}
          {foot && <div className={pad}>{foot}</div>}
        </>
      )}
    </section>
  );
}

/**
 * Projects and automations by name (audit G12), found here on the device: the app already holds the
 * projects, and the automations are one short read. Idle until there are words.
 */
function useNamed(query: string | null): { projects: Found<Project>; automations: Found<Automation> } {
  const { sessions } = useConversation();
  const active = useProjects(sessions);
  const inactive = useInactiveProjects();
  const [automations, setAutomations] = useState<Automation[] | null>(null);
  const [failed, setFailed] = useState(false);
  const words = searchWords(query ?? "");
  const wanted = words.length > 0;
  useEffect(() => {
    if (!wanted || automations || failed) return;
    api.automations().then(setAutomations, () => setFailed(true));
  }, [wanted, automations, failed]);
  return useMemo(() => {
    if (!wanted) return { projects: { state: "idle" }, automations: { state: "idle" } };
    const projects = [...active, ...inactive].filter((p) => holdsWords(p.name, words));
    // Automations are a side read: one that fails finds none, and never holds up the counts.
    const found: Found<Automation> = failed ? { state: "done", items: [], more: false } : automations ? { state: "done", items: automations.filter((a) => holdsWords(`${a.title} ${a.instructions}`, words)), more: false } : { state: "searching" };
    return { projects: { state: "done", items: projects, more: false }, automations: found };
    // The words are a new array each time; the query they come from is what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, active, inactive, automations, failed]);
}

/**
 * Search, for everything: tasks, canvases, notes and chats, by their words. One field, a chip for
 * each kind with how many it found, and the results in sections. The words and the chip are in the
 * address (`/search?q=opaque&in=docs`), so a result's way back is the same results.
 *
 * Keys: Arrow Down goes from the field into the results and along them, Arrow Up comes back.
 * Escape empties the field, and with nothing in it leaves Search.
 */
export function SearchPage({ route }: { route: Extract<Route, { kind: "search" }> }) {
  const { phone } = useAppFrame();
  const scope = scopeOf(route.in);
  const [text, setText] = useState(route.q);
  const search = useSearch(text);
  const { host, notices, dialogs } = useChatActions(search.refreshChats);
  const results = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  // Words that arrive by the address (Back, the command menu's last row) are the field's words.
  useEffect(() => setText((now) => (now === route.q ? now : route.q)), [route.q]);

  const write = (q: string, to: Scope) => navigate(pathFor({ kind: "search", q, in: to === "all" ? null : to }), { replace: true });
  const type = (q: string) => {
    setText(q);
    write(q, scope);
  };

  // The search layer's Best match (canvas, Search layer and its phone frames): the newest result whose title holds
  // every word leads, once, and its own section leaves it out. The tallies still count it where it belongs.
  const best = useMemo(() => {
    const words = searchWords(search.query ?? "");
    const top = words.length > 0 ? ranked(hitsOf(search), words)[0] : undefined;
    // Under one kind's chip the section is the whole answer: Best match is for looking everywhere.
    return scope === "all" && top && holdsWords(top.title, words) ? top : undefined;
  }, [search, scope]);
  const tasks = without(search.tasks, (t) => `task ${t.id}`, best?.key);
  const canvases = without(search.canvases, (d) => `doc ${d.id}`, best?.key);
  const notes = without(search.notes, (d) => `doc ${d.id}`, best?.key);
  const chats = without(search.chats, (r) => `chat ${r.session.id}`, best?.key);
  const named = useNamed(search.query);
  const { sessions } = useConversation();
  const tallies: Record<Scope, Tally | null> = {
    all: tallyOf(search.tasks, search.canvases, search.notes, search.chats, named.projects, named.automations),
    tasks: tallyOf(search.tasks),
    docs: tallyOf(search.canvases, search.notes),
    chats: tallyOf(search.chats),
  };
  const here = tallies[scope];
  const words = searchWords(search.query ?? "");
  const marked = (snippet: string | null) => (snippet ? <Highlight text={snippet} query={words} /> : undefined);
  const said = !here ? "" : here.n === 0 ? "No results" : `${here.n}${here.more ? "+" : ""} ${here.n === 1 && !here.more ? "result" : "results"}`;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A menu or a dialog opened from a row is drawn elsewhere on the page, and has its own keys.
    if (event.defaultPrevented || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (text) {
        type("");
        field.current?.focus();
      } else goBack("/");
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const links = [...(results.current?.querySelectorAll<HTMLElement>('[role="list"] a[href]') ?? [])];
    const at = links.indexOf(document.activeElement as HTMLElement);
    const inField = document.activeElement === field.current;
    if (!inField && at === -1) return;
    const next = event.key === "ArrowDown" ? (inField ? links[0] : links[at + 1]) : at === 0 ? field.current : links[at - 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  const controls = (
  // The chat box's shape and its dock (Home's composer: 12 from the edges and the tab bar), so the field reads as
  // the same control (Sean, visual QA 2026-11-29). Its name is said, not drawn, as the box's placeholder is.
  <div className={phone ? "sticky bottom-0 flex flex-col-reverse gap-3 bg-surface-ground px-3 pt-3 pb-3" : "flex flex-col gap-4"}>
    <SearchField id={SEARCH_FIELD_ID} ref={field} shape="composer" aria-label="Search tasks, docs, chats" placeholder="Search tasks, docs, chats" autoFocus enterKeyHint="search" maxLength={200} value={text} onValueChange={type} />
    <FilterChipGroup label="Show" overflow value={scope} onValueChange={(next) => write(text, scopeOf(next))}>
      {CHIPS.map((chip) => (
        <FilterChip key={chip.scope} value={chip.scope}>
          {chip.label}
        </FilterChip>
      ))}
    </FilterChipGroup>
    <p role="status" aria-live="polite" className="sr-only">
      {said}
    </p>
    {notices}
  </div>
  );

  return (
    <AppFrameColumn aria-label="Search">
      <div onKeyDown={onKeyDown} className={`mx-auto flex w-full max-w-(--c-app-frame-list-column) flex-col gap-4 ${phone ? "min-h-full" : "pb-6"}`}>
        {/* A phone pins the field above the tab bar, the chips just over it, and the results grow up from them (page
            review, Search on a phone); wider screens keep the field at the top. The rows reach the edges either way. */}
        <div className={phone ? "px-4" : ""}>
          <ShellNotices />
        </div>
        <h1 className="sr-only">Search</h1>
        {!phone && controls}
        <div ref={results} className={`flex flex-col gap-2 ${phone ? "flex-1 justify-end" : "pt-4"}`}>
          {!search.query ? (
            <SearchStart sessions={sessions} />
          ) : here?.n === 0 ? (
            <EmptyState icon="search" title="Nothing matches" body="Try fewer or different words." />
          ) : (
            <>
              {best && (
                <section aria-label="Best match" className={`flex flex-col gap-1 ${phone ? "px-3" : ""}`}>
                  <SectionHeader title="Best match" level={2} />
                  <div role="list" aria-label="Best match" className="row-group">
                    <ListRow role="listitem" metaStyle="plain" href={best.href} leading={<Icon name={BEST_ICON[best.kind]} />} title={best.title} meta={meta(KIND_WORD[best.kind], best.snippet)} />
                  </div>
                </section>
              )}
              {scope === "all" && (
                <>
                  <ResultSection title="Projects" found={named.projects} onRetry={() => undefined}>
                    {(p) => (
                      <ListRow
                        key={p.id}
                        role="listitem"
                        metaStyle="plain"
                        href={p.archived ? projectSettingsPath(p.id) : phone ? projectPath(p.id) : projectHref(p, sessions)}
                        leading={<IconTile {...projectMark(p)} size="s" />}
                        title={p.name}
                        meta={p.archived ? "Inactive" : undefined}
                      />
                    )}
                  </ResultSection>
                  <ResultSection title="Automations" found={named.automations} onRetry={() => undefined}>
                    {(a) => <ListRow key={a.id} role="listitem" metaStyle="plain" href={AUTOMATIONS_PATH} leading={<Icon name="timer" />} title={a.title} />}
                  </ResultSection>
                </>
              )}
              {(scope === "all" || scope === "tasks") && (
                <ResultSection
                  title="Tasks"
                  found={tasks}
                  onRetry={search.retry.tasks}
                  foot={search.tasksCapped ? <p className="type-meta text-muted-foreground pt-3">Searches the newest {TASK_CAP} tasks.</p> : undefined}
                >
                  {(task) => <TaskRow key={task.id} task={task} href={taskPath(task.id)} />}
                </ResultSection>
              )}
              {(scope === "all" || scope === "docs") && (
                <>
                  <ResultSection title="Canvases" found={canvases} onRetry={search.retry.canvases}>
                    {(doc) => <DocRow key={doc.id} doc={doc} href={docPath(doc.id)} snippet={marked(doc.snippet)} />}
                  </ResultSection>
                  <ResultSection title="Notes" found={notes} onRetry={search.retry.notes}>
                    {(doc) => <DocRow key={doc.id} doc={doc} href={docPath(doc.id)} snippet={marked(doc.snippet)} />}
                  </ResultSection>
                </>
              )}
              {(scope === "all" || scope === "chats") && (
                <ChatRowHostProvider value={host}>
                  <ResultSection title="Chats" found={chats} onRetry={search.retry.chats}>
                    {(result) => <ChatRow key={result.session.id} session={result.session} href={sessionPath(result.session.id)} snippet={marked(result.snippet)} sayArchived />}
                  </ResultSection>
                </ChatRowHostProvider>
              )}
            </>
          )}
          {search.query && (
            <section aria-label="Ask" className={`flex flex-col gap-1 pt-2 ${phone ? "px-3" : ""}`}>
              <SectionHeader title="Ask" level={2} />
              <div role="list" aria-label="Ask" className="row-group">
                <ListRow
                  role="listitem"
                  metaStyle="plain"
                  leading={<Icon name="chat" />}
                  title="Ask about this in a new chat"
                  meta="Starts a chat with these results"
                  onClick={() => {
                    saveDraft(NEW_DRAFT, askDraft(text, hitsOf(search)));
                    navigate("/new");
                  }}
                />
              </div>
            </section>
          )}
        </div>
        {phone && controls}
      </div>
      {dialogs}
    </AppFrameColumn>
  );
}
