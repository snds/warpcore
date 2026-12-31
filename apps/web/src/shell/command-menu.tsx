import { useMemo, useState, type KeyboardEvent } from "react";
import { Chip, ChipAction, ChipRemove, Command, CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut, Icon, type IconName } from "@unicron/ui";
import { searchWords, type Session } from "@warpcore/contracts";
import { onThisComputer } from "./projects";
import { useViewer } from "./status";
import { useConversation } from "../chat/conversation-state";
import { AUTOMATIONS_PATH, CHATS_PATH, DOCS_PATH, NOTES_PATH, pathFor, sessionPath, settingsPath, SETTINGS_PATH_ROOT, SPEND_PATH } from "../chat/route";
import { UNTITLED } from "../chat/title";
import { NEW_DRAFT, saveDraft } from "../chat/drafts";
import { askDraft, fitting, inScope, KIND_WORD, hitsOf, ranked, scopeLabel, type Hit, type SearchScope } from "../search/hits";
import { useSearch } from "../search/use-search";
import { holdsWords, understand, type HitKind } from "../search/words";
import type { Theme } from "../theme";
import { CREATE_LABEL, useOpenCreate, type CreateKind } from "./create";
import { modKey } from "./keys";
import { navigate } from "./navigation";
import { projectHref, projectMark, useProjects } from "./projects";
import { highlightSetting, SETTING_ROWS } from "../settings/setting-rows";
import { openHelp } from "./help";

/** With nothing typed, the pinned chats and this many of the newest. Typing looks through every loaded chat. */
const RECENT_CHATS = 5;
/** How many results each group of the layer shows; See all opens the rest on the Search page. */
const IN_PLACE = 5;
const ELSEWHERE = 3;
const PER_KIND = 4;

const HIT_ICON: Record<HitKind, IconName> = { chat: "chat", task: "task", canvas: "notebook", note: "notebook" };
const KIND_GROUPS: { title: string; kinds: HitKind[] }[] = [
  { title: "Chats", kinds: ["chat"] },
  { title: "Work", kinds: ["task"] },
  { title: "Library", kinds: ["canvas", "note"] },
];

/** The sidebar's places in its order (audit G12), then the ones reached from its foot. The board is Home. */
const GO_TO: { label: string; icon: IconName; path: string; also?: string; keys?: string }[] = [
  { label: "Search page", icon: "search", path: pathFor({ kind: "search", q: "", in: null }), also: "find all results" },
  { label: "Home", icon: "home", path: "/", also: "board tasks needs you" },
  { label: "Chats", icon: "chat", path: CHATS_PATH, also: "conversations all chats" },
  { label: "Automations", icon: "timer", path: AUTOMATIONS_PATH, also: "reminders schedule check-ins" },
  { label: "Library", icon: "book", path: DOCS_PATH, also: "docs canvases notes artifacts" },
  { label: "Spend", icon: "currency", path: SPEND_PATH, also: "cost caps money" },
  { label: "Your notes", icon: "notebook", path: NOTES_PATH, also: "workspace memory brain knows" },
  { label: "Settings", icon: "settings", path: SETTINGS_PATH_ROOT, keys: "mod ," },
  { label: "Profile", icon: "user--avatar", path: settingsPath("profile"), also: "settings name photo picture account" },
  { label: "Providers", icon: "machine-learning-model", path: settingsPath("models"), also: "settings models api key sign in endpoint limits usage left" },
  { label: "Experts", icon: "user--multiple", path: settingsPath("experts"), also: "settings agents roles skills" },
  { label: "Integrations", icon: "cube", path: settingsPath("integrations"), also: "settings skills tools repos github packages find gallery" },
  { label: "General", icon: "settings", path: settingsPath("general"), also: "settings appearance theme text size send return" },
  { label: "Sync", icon: "renew", path: settingsPath("sync"), also: "settings devices same setup earlier go back vs code grok build cursor" },
  { label: "Past work", icon: "download", path: settingsPath("past-work"), also: "settings import claude code codex export history" },
  { label: "About", icon: "information", path: settingsPath("about"), also: "settings updates version" },
];

const NEW: CreateKind[] = ["chat", "doc"];

/** The stored choice, in the same words Settings › General uses. */
const THEMES: { theme: Theme; label: string; icon: IconName; also: string }[] = [
  { theme: "system", label: "System", icon: "screen", also: "theme auto" },
  { theme: "light", label: "Light", icon: "sun", also: "theme" },
  { theme: "dark", label: "Dark", icon: "moon", also: "theme" },
];

/**
 * Search (decision 10): one layer for finding and doing, from Cmd or Ctrl + K, `/` and the sidebar's
 * Search. It starts in the place it was opened from, as a chip you can remove (or Backspace in an
 * empty field) to look everywhere. Typed words find chats, tasks, notes and canvases: the best match
 * first, then the rest of the place, then elsewhere. Words that name a kind or a time ("notes",
 * "last week") become "Looking for" chips, which can be dropped. The places, New, the chats, the
 * themes and help follow, as the command menu had them. Cmd or Ctrl + Enter asks about the words in a
 * new chat, and the last row opens the Search page with every result. Picking a row does it and closes.
 */
export function CommandMenu({
  open,
  onOpenChange,
  theme,
  onTheme,
  onKeys,
  scope: openedIn = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  /** Opens the list of keyboard shortcuts. */
  onKeys: () => void;
  /** Where it was opened, to search there first. */
  scope?: SearchScope | null;
}) {
  const { sessions } = useConversation();
  const openCreate = useOpenCreate();
  const [typed, setTyped] = useState("");
  // The place's chip, removed: everywhere until the layer closes. Dropped "Looking for" chips, by id.
  const [wide, setWide] = useState(false);
  const [dropped, setDropped] = useState<ReadonlySet<string>>(new Set());
  const scope = wide ? null : openedIn;
  const words = searchWords(typed);
  const has = (...texts: (string | undefined)[]) => words.length === 0 || holdsWords(texts.filter(Boolean).join(" "), words);

  const understood = understand(typed, dropped);
  const search = useSearch(understood.query);
  const found = ranked(fitting(hitsOf(search), understood.intents), searchWords(understood.query));
  const best: Hit | undefined = found.find((hit) => inScope(scope, hit)) ?? found[0];
  const rest = found.filter((hit) => hit !== best);
  const here = scope ? rest.filter((hit) => inScope(scope, hit)).slice(0, IN_PLACE) : [];
  const elsewhere = scope ? rest.filter((hit) => !inScope(scope, hit)).slice(0, ELSEWHERE) : [];

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setTyped("");
      setWide(false);
      setDropped(new Set());
    }
  };
  /** Closes first, so what the row opens (a form, the keys) takes focus from a menu that's gone. */
  const run = (action: () => void) => () => {
    close(false);
    action();
  };

  const chats = useMemo(() => {
    const title = (s: Session) => s.title ?? UNTITLED;
    const pinned = sessions.filter((s) => s.pinnedAt);
    const rest = sessions.filter((s) => !s.pinnedAt);
    if (words.length === 0) return [...pinned, ...rest.slice(0, RECENT_CHATS)];
    return [...pinned, ...rest].filter((s) => holdsWords(title(s), words));
    // The words are a new array each time; what was typed is what they come from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, typed]);

  // On one computer each agent's limits are in Providers.
  const alone = onThisComputer(useViewer());
  const goTo = GO_TO.filter((row) => (row.path !== SPEND_PATH || !alone) && has(row.label, row.also, "go to"));
  // Every active project by name, as in the sidebar; only once something is typed, so the places lead.
  const allProjects = useProjects(sessions);
  const projectRows = words.length === 0 ? [] : allProjects.filter((p) => has(p.name, "project"));
  // Settings rows only once something is typed: with nothing typed they'd crowd out the places.
  const settingRows = words.length === 0 ? [] : SETTING_ROWS.filter((row) => !(row.server && alone) && has(row.label, row.also));
  const make = NEW.filter((kind) => has(CREATE_LABEL[kind], "create"));
  const themes = THEMES.filter((row) => has(row.label, row.also));
  const help = has("Keyboard shortcuts", "help keys");
  const helpPages = has("Help", "how to docs guide");
  const everything = typed.trim();

  /** A new chat with the words and what was found, in its box to send or change. */
  const ask = () => {
    if (!everything) return;
    saveDraft(NEW_DRAFT, askDraft(everything, found));
    close(false);
    navigate("/new");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      ask();
    } else if (event.key === "Backspace" && typed === "" && scope) {
      // An empty field widens to everywhere, as removing the chip does.
      event.preventDefault();
      setWide(true);
    }
  };
  const hitRow = (hit: Hit, where?: string) => (
    <CommandItem key={hit.key} value={hit.key} onSelect={run(() => navigate(hit.href))}>
      <Icon name={HIT_ICON[hit.kind]} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{hit.title}</span>
        <span className="type-meta text-muted-foreground truncate">{[KIND_WORD[hit.kind], where, hit.snippet].filter(Boolean).join(" · ")}</span>
      </span>
    </CommandItem>
  );
  const placeName = scope ? scopeLabel(scope) : null;

  return (
    <CommandDialog open={open} onOpenChange={close} title="Search" description="Find anything, go somewhere, or start something." size="form">
      {/* Narrowed here, not by the list, so the groups keep their order and the last row always shows. */}
      {/* Without cmdk's Ctrl + J, K, N and P, so Ctrl + K reaches the app and closes the menu it opened. The arrow keys move through the rows. */}
      <Command label="Search" shouldFilter={false} vimBindings={false} onKeyDown={onKeyDown}>
        <CommandInput placeholder={placeName ? `Search ${placeName}, or go anywhere` : "Search, or go anywhere"} value={typed} onValueChange={setTyped} />
        {(openedIn || (everything && understood.intents.length > 0) || dropped.size > 0) && (
          <div data-slot="search-chips" aria-label="Searching in" role="group" className="flex flex-wrap items-center gap-1 px-3 pt-2">
            {openedIn &&
              (scope ? (
                <Chip variant="secondary">
                  <span>In {scopeLabel(openedIn)}</span>
                  <ChipRemove label="Search everywhere" onClick={() => setWide(true)} />
                </Chip>
              ) : (
                <Chip variant="outline">
                  <ChipAction onClick={() => setWide(false)} aria-label={`Search in ${scopeLabel(openedIn)} again`}>
                    <Icon name="add" />
                    <span>In {scopeLabel(openedIn)}</span>
                  </ChipAction>
                </Chip>
              ))}
            {everything &&
              understood.intents.map((intent) => (
                <Chip key={intent.id} variant="muted">
                  <span>{intent.label}</span>
                  <ChipRemove label={`Don't look for ${intent.label.toLowerCase()}`} onClick={() => setDropped((now) => new Set([...now, intent.id]))} />
                </Chip>
              ))}
          </div>
        )}
        <CommandList>
          {best && <CommandGroup heading="Best match">{hitRow(best)}</CommandGroup>}
          {scope && here.length > 0 && <CommandGroup heading={`Also in ${placeName}`}>{here.map((hit) => hitRow(hit))}</CommandGroup>}
          {scope && elsewhere.length > 0 && <CommandGroup heading="Elsewhere">{elsewhere.map((hit) => hitRow(hit))}</CommandGroup>}
          {!scope &&
            KIND_GROUPS.map((group) => {
              const rows = rest.filter((hit) => group.kinds.includes(hit.kind)).slice(0, PER_KIND);
              return rows.length > 0 ? (
                <CommandGroup key={group.title} heading={`Found in ${group.title}`}>
                  {rows.map((hit) => hitRow(hit))}
                </CommandGroup>
              ) : null;
            })}
          {/* Nothing typed: Recent, then Do, then the places (canvas, Search layer). Typed: what was found leads. */}
          {chats.length > 0 && (
            <CommandGroup heading={words.length === 0 ? "Recent" : "Chats"}>
              {chats.map((s) => (
                <CommandItem key={s.id} value={`chat ${s.id}`} onSelect={run(() => navigate(sessionPath(s.id)))}>
                  <Icon name={s.pinnedAt ? "pin" : "chat"} />
                  <span className="min-w-0 flex-1 truncate">{s.title ?? UNTITLED}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {make.length > 0 && (
            <CommandGroup heading={words.length === 0 ? "Do" : "New"}>
              {make.map((kind) => (
                <CommandItem key={kind} value={`new ${kind}`} onSelect={run(() => openCreate(kind))}>
                  <Icon name="add" />
                  {CREATE_LABEL[kind]}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {goTo.length > 0 && (
            <CommandGroup heading="Go to">
              {goTo.map((row) => (
                <CommandItem key={row.path} value={`go ${row.path}`} onSelect={run(() => navigate(row.path))}>
                  <Icon name={row.icon} />
                  {row.label}
                  {row.keys && <CommandShortcut>{row.keys.replace("mod", modKey())}</CommandShortcut>}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {projectRows.length > 0 && (
            <CommandGroup heading="Projects">
              {projectRows.map((p) => (
                <CommandItem key={p.id} value={`project ${p.id}`} onSelect={run(() => navigate(projectHref(p, sessions)))}>
                  <Icon name={projectMark(p).icon} />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {settingRows.length > 0 && (
            <CommandGroup heading="Settings">
              {settingRows.map((row) => (
                <CommandItem
                  key={row.label}
                  value={`setting ${row.label}`}
                  onSelect={run(() => {
                    highlightSetting(row.label);
                    navigate(settingsPath(row.section));
                  })}
                >
                  <Icon name="settings" />
                  {row.label}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {themes.length > 0 && (
            <CommandGroup heading="Theme">
              {themes.map((row) => (
                <CommandItem key={row.theme} value={`theme ${row.theme}`} aria-current={row.theme === theme ? "true" : undefined} onSelect={run(() => onTheme(row.theme))}>
                  <Icon name={row.icon} />
                  {row.label}
                  {row.theme === theme && <span className="ms-auto type-meta text-muted-foreground">Current</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {(help || helpPages) && (
            <CommandGroup heading="Help">
              {helpPages && (
                <CommandItem value="help pages" onSelect={run(() => openHelp())}>
                  <Icon name="help" />
                  Help
                </CommandItem>
              )}
              {help && (
                <CommandItem value="help keys" onSelect={run(onKeys)}>
                  <Icon name="keyboard" />
                  Keyboard shortcuts
                  <CommandShortcut>?</CommandShortcut>
                </CommandItem>
              )}
            </CommandGroup>
          )}
          <CommandGroup heading="Search">
            <CommandItem value="search everything" onSelect={run(() => navigate(pathFor({ kind: "search", q: everything, in: null })))}>
              <Icon name="search" />
              <span className="min-w-0 flex-1 truncate">{everything ? `Search everything for "${everything}"` : "Search everything for …"}</span>
            </CommandItem>
            {everything && (
              <CommandItem value="ask in a new chat" onSelect={ask}>
                <Icon name="chat" />
                <span className="min-w-0 flex-1 truncate">Ask about this in a new chat</span>
                <CommandShortcut>{`${modKey()} ↵`}</CommandShortcut>
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
