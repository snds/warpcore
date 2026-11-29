import { useMemo, useState } from "react";
import { Command, CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut, Icon, type IconName } from "@unicron/ui";
import { searchWords, type Session } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";
import { AUTOMATIONS_PATH, CHATS_PATH, DOCS_PATH, NOTES_PATH, pathFor, sessionPath, settingsPath, SETTINGS_PATH_ROOT, SPEND_PATH } from "../chat/route";
import { UNTITLED } from "../chat/title";
import { holdsWords } from "../search/words";
import type { Theme } from "../theme";
import { CREATE_LABEL, useOpenCreate, type CreateKind } from "./create";
import { modKey } from "./keys";
import { navigate } from "./navigation";
import { projectHref, projectMark, useProjects } from "./projects";
import { highlightSetting, SETTING_ROWS } from "../settings/setting-rows";
import { openHelp } from "./help";

/** With nothing typed, the pinned chats and this many of the newest. Typing looks through every loaded chat. */
const RECENT_CHATS = 5;

/** The sidebar's places in its order (audit G12), then the ones reached from its foot. The board is Home. */
const GO_TO: { label: string; icon: IconName; path: string; also?: string; keys?: string }[] = [
  { label: "Search", icon: "search", path: pathFor({ kind: "search", q: "", in: null }), also: "find", keys: "/" },
  { label: "Home", icon: "home", path: "/", also: "board tasks needs you" },
  { label: "Chats", icon: "chat", path: CHATS_PATH, also: "conversations all chats" },
  { label: "Automations", icon: "timer", path: AUTOMATIONS_PATH, also: "reminders schedule check-ins" },
  { label: "Library", icon: "book", path: DOCS_PATH, also: "docs canvases notes artifacts" },
  { label: "Spend", icon: "currency", path: SPEND_PATH, also: "cost caps money" },
  { label: "Your notes", icon: "notebook", path: NOTES_PATH, also: "workspace memory brain knows" },
  { label: "Settings", icon: "settings", path: SETTINGS_PATH_ROOT, keys: "mod ," },
  { label: "Profile", icon: "user--avatar", path: settingsPath("profile"), also: "settings name photo picture account" },
  { label: "Providers", icon: "machine-learning-model", path: settingsPath("models"), also: "settings models api key sign in endpoint" },
  { label: "Tasks settings", icon: "settings--adjust", path: settingsPath("tasks"), also: "download sources" },
  { label: "Appearance", icon: "color-palette", path: settingsPath("appearance"), also: "settings theme" },
  { label: "About", icon: "information", path: settingsPath("about"), also: "settings updates version" },
];

const NEW: CreateKind[] = ["chat", "doc", "task"];

/** The stored choice stays light, dark or system. The words are the grounds' names. */
const THEMES: { theme: Theme; label: string; icon: IconName; also: string }[] = [
  { theme: "system", label: "System", icon: "screen", also: "theme auto" },
  { theme: "light", label: "Stone", icon: "sun", also: "theme light" },
  { theme: "dark", label: "Graphite", icon: "moon", also: "theme dark" },
];

/**
 * The command menu: do or go anywhere by name, from Cmd or Ctrl + K. Go to a place, start a chat,
 * a doc or a task, open a chat, change the theme, read the keys. Typing narrows the rows, and the
 * last row always hands the words to Search. Picking a row does it and closes the menu.
 */
export function CommandMenu({
  open,
  onOpenChange,
  theme,
  onTheme,
  onKeys,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  /** Opens the list of keyboard shortcuts. */
  onKeys: () => void;
}) {
  const { sessions } = useConversation();
  const openCreate = useOpenCreate();
  const [typed, setTyped] = useState("");
  const words = searchWords(typed);
  const has = (...texts: (string | undefined)[]) => words.length === 0 || holdsWords(texts.filter(Boolean).join(" "), words);

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) setTyped("");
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

  const goTo = GO_TO.filter((row) => has(row.label, row.also, "go to"));
  // Every active project by name, as in the sidebar; only once something is typed, so the places lead.
  const allProjects = useProjects(sessions);
  const projectRows = words.length === 0 ? [] : allProjects.filter((p) => has(p.name, "project"));
  // Settings rows only once something is typed: with nothing typed they'd crowd out the places.
  const settingRows = words.length === 0 ? [] : SETTING_ROWS.filter((row) => has(row.label, row.also));
  const make = NEW.filter((kind) => has(CREATE_LABEL[kind], "create"));
  const themes = THEMES.filter((row) => has(row.label, row.also));
  const help = has("Keyboard shortcuts", "help keys");
  const helpPages = has("Help", "how to docs guide");
  const everything = typed.trim();

  return (
    <CommandDialog open={open} onOpenChange={close} title="Commands" description="Go somewhere, start something, or search." size="form">
      {/* Narrowed here, not by the list, so the groups keep their order and the last row always shows. */}
      {/* Without cmdk's Ctrl + J, K, N and P, so Ctrl + K reaches the app and closes the menu it opened. The arrow keys move through the rows. */}
      <Command label="Commands" shouldFilter={false} vimBindings={false}>
        <CommandInput placeholder="Type a command or search" value={typed} onValueChange={setTyped} />
        <CommandList>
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
          {make.length > 0 && (
            <CommandGroup heading="New">
              {make.map((kind) => (
                <CommandItem key={kind} value={`new ${kind}`} onSelect={run(() => openCreate(kind))}>
                  <Icon name="add" />
                  {CREATE_LABEL[kind]}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {chats.length > 0 && (
            <CommandGroup heading="Chats">
              {chats.map((s) => (
                <CommandItem key={s.id} value={`chat ${s.id}`} onSelect={run(() => navigate(sessionPath(s.id)))}>
                  <Icon name={s.pinnedAt ? "pin" : "chat"} />
                  <span className="min-w-0 flex-1 truncate">{s.title ?? UNTITLED}</span>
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
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
