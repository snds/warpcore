import { useState } from "react";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, Icon, Skeleton, StatusLabel } from "@unicron/ui";
import type { Partition } from "@warpcore/contracts";
import { navigate } from "../shell/navigation";
import { settingsPath } from "./route";
import { TOOL_ICONS, toolKey, type Tool } from "./tool-kinds";
import { useTools, type InProject } from "./tool-store";

/** A workspace can hold hundreds of skills, so past these the rest are found by typing. */
const SKILLS_SHOWN = 6;
const FOUND = 30;

const rank = (it: Tool, words: string) => {
  const name = it.name.toLowerCase();
  return name.startsWith(words) ? 0 : name.includes(words) ? 1 : 2;
};
/** Every word in the name or, for more than a couple of letters, in what it's for. */
const fits = (it: Tool, words: string) => {
  const name = it.name.toLowerCase().replace(/[-_.]+/g, " ");
  const about = it.about.toLowerCase();
  return words.split(/[\s\-_.]+/).every((word) => name.includes(word) || (word.length > 2 && about.includes(word)));
};

/**
 * The one list tools and skills are added from (add-by-hand canvas): what's here, then what isn't, and a way to
 * something new. `adding`: only what the project doesn't have yet.
 */
export function ToolList({ project, partition, chosen, adding = false, onPick, onClose }: { project: InProject | null; partition: Partition; chosen?: ReadonlySet<string>; adding?: boolean; onPick: (tool: Tool) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const all = useTools(project, partition);
  const words = query.trim().toLowerCase();
  const found = words ? (all ?? []).filter((it) => fits(it, words)).sort((a, b) => rank(a, words) - rank(b, words)).slice(0, FOUND) : (all ?? []);
  const here = adding ? [] : found.filter((it) => it.here);
  const rest = found.filter((it) => !it.here);
  const few = (list: Tool[]) => (words ? list : [...list.filter((it) => it.kind !== "skill"), ...list.filter((it) => it.kind === "skill").slice(0, SKILLS_SHOWN)]);
  const row = (it: Tool) => {
    const on = chosen?.has(toolKey(it)) ?? false;
    return (
      <CommandItem key={toolKey(it)} value={toolKey(it)} onSelect={() => onPick(it)} aria-current={on ? "true" : undefined}>
        <Icon name={TOOL_ICONS[it.kind]} />
        <span className="min-w-0 flex-1 truncate">{it.name}</span>
        {it.signedOut && <StatusLabel state="needs-you">Signed out</StatusLabel>}
        {on && <Icon name="checkmark" size="sm" />}
      </CommandItem>
    );
  };
  return (
    <Command label="Tools and skills" shouldFilter={false}>
      <CommandInput aria-label="Search tools and skills" placeholder="Search tools and skills" value={query} onValueChange={setQuery} />
      {!all && <Skeleton variant="row" />}
      {all && words && here.length + rest.length === 0 && <p className="px-4 py-5 text-center type-ui text-text-secondary">{`Nothing here called ${query.trim()}`}</p>}
      {/* Whole at once: a first row that came before the rest would stay the one Enter picks. */}
      {all && (
        <CommandList>
          {here.length > 0 && <CommandGroup heading={project ? `In ${project.name}` : "In all your chats"}>{few(here).map(row)}</CommandGroup>}
          {rest.length > 0 && <CommandGroup heading={adding ? "Already yours" : project ? "Not in this project yet" : "Not in your chats yet"}>{few(rest).map(row)}</CommandGroup>}
          {/* A CommandSeparator in the list fails its accessibility check, so a wrapper draws the line. */}
          <div role="presentation" className="rule-t">
            <CommandGroup>
              <CommandItem
                value="find another"
                onSelect={() => {
                  onClose();
                  navigate(settingsPath("connectors"));
                }}
              >
                <Icon name="search" />
                <span className="min-w-0 flex-1 truncate">{words && here.length + rest.length === 0 ? `Find ${query.trim()} in Connectors` : "Find another app"}</span>
                <Icon name="chevron--right" size="sm" />
              </CommandItem>
            </CommandGroup>
          </div>
        </CommandList>
      )}
    </Command>
  );
}
