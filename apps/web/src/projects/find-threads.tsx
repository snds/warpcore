import { AdaptiveMenu, AdaptiveMenuRadioGroup, AdaptiveMenuRadioItem, IconButton, SearchField } from "@unicron/ui";
import type { MadeItem } from "@warpcore/contracts";
import { UNTITLED_CHAT } from "../chat/title";
import type { Group } from "./project-threads";

export type Find = { words: string; show: Group["key"] | "all" };
export const EVERY_THREAD: Find = { words: "", show: "all" };
export const isFinding = (find: Find) => find.show !== "all" || find.words.trim() !== "";

/** The threads asked for: named by every word, in their own title, or in the title of something they made. Empty groups are left out. */
export function findThreads(groups: Group[], { words, show }: Find, made: { byTask: ReadonlyMap<string, readonly MadeItem[]>; byChat: ReadonlyMap<string, readonly MadeItem[]> }): Group[] {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const named = (title: string, items: readonly MadeItem[] = []) => {
    const text = [title, ...items.map((it) => it.title)].join("\n").toLowerCase();
    return wanted.every((word) => text.includes(word));
  };
  return groups
    .filter((group) => show === "all" || group.key === show)
    .map((group) => ({
      ...group,
      tasks: group.tasks?.filter((task) => named(task.title, made.byTask.get(task.id))),
      chats: group.chats?.filter((chat) => named(chat.title?.trim() || UNTITLED_CHAT, made.byChat.get(chat.id))),
    }))
    .filter((group) => (group.tasks?.length ?? 0) + (group.chats?.length ?? 0) > 0);
}

/** Over the threads in the project's panel (navigation canvas, A project to a thread and back; Sean, 2027-01-01). */
export function FindThreads({ find, groups, onChange }: { find: Find; groups: readonly Group[]; onChange: (find: Find) => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2 pb-3">
      <div className="min-w-0 flex-1">
        <SearchField aria-label="Search threads" placeholder="Search threads" value={find.words} onValueChange={(words) => onChange({ ...find, words })} />
      </div>
      <AdaptiveMenu
        title="Filter threads"
        align="end"
        trigger={<IconButton icon="filter" variant={find.show === "all" ? "ghost" : "secondary"} label={find.show === "all" ? "Filter threads" : "Filter threads, filtered"} />}
      >
        <AdaptiveMenuRadioGroup label="Show" value={find.show} onValueChange={(show) => onChange({ ...find, show: show as Find["show"] })}>
          <AdaptiveMenuRadioItem value="all">Everything</AdaptiveMenuRadioItem>
          {groups.map((group) => (
            <AdaptiveMenuRadioItem key={group.key} value={group.key}>
              {group.title}
            </AdaptiveMenuRadioItem>
          ))}
        </AdaptiveMenuRadioGroup>
      </AdaptiveMenu>
    </div>
  );
}
