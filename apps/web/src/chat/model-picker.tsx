import { ContextMeter } from "./chat-docks";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { AliasInfo, TaskView } from "@warpcore/contracts";
import { AdaptivePopover, FilterChip, FilterChipGroup, Icon, ListRow, Sheet, SheetBody, SheetContent, SheetHeader, SheetOverline, SheetTitle } from "@unicron/ui";
import { meta } from "../shell/format";
import { aliasLabel, AUTO } from "./auto-alias";
import { useConversation } from "./conversation-state";
import { useChatTasks } from "./context-panel/data";
import { FOCUS } from "./context-panel/workspace";
import { useContextControls, useConversationPanel } from "./panel-state";
import { modelName, usd } from "./provenance";

/**
 * Who answers, said where the message is typed (Warpcore U-08): the model chips of a new chat, the
 * model and repository chips above a chat's composer, and the picker they open, titled "Who answers".
 * A popover anchored above the chip on desktop and medium (chat workspace 07's place), the drawn sheet
 * on a phone (Mobile 03).
 */

/** Up to four choices (Auto and three aliases) show as chips; more open the picker (cross-app decisions §5). */
export const MOST_CHIPS = 4;

/** Auto's one line. */
export const AUTO_DETAIL = "Coding for code, files or errors. General otherwise.";

/** `General`, or `Auto · Coding` while Auto is chosen and would pick Coding. */
export function choiceLabel(choice: string, alias: string | null) {
  if (choice !== AUTO) return aliasLabel(choice);
  return alias ? meta("Auto", aliasLabel(alias)) : "Auto";
}

/** The alias's description, then where it goes when its own model can't answer: "Then gpt-oss-120b, claude-haiku-5-5." */
export function aliasDetail(alias: AliasInfo) {
  const said = alias.description.trim().replace(/\.$/, "");
  const then = alias.model === alias.fallback ? [] : [...(alias.hosted ?? []), alias.fallback].map(modelName);
  return [said && `${said}.`, then.length > 0 && `Then ${then.join(", ")}.`].filter(Boolean).join(" ");
}

/** The model, and what the alias has cost today when the server's spend lists it: `qwen3.6:35b · $0.42 today`. */
function aliasMeta(alias: AliasInfo, todayUsd: number | undefined) {
  return meta(modelName(alias.model), todayUsd !== undefined && `${usd(todayUsd)} today`);
}

const MAIN = '[data-slot="list-row-main"]';

/**
 * The picker's rows. It opens on the chosen row; arrows, Home and End move; a letter jumps to the next
 * row that starts with it; Enter picks (the row is a button) and closes; Escape closes (the layer's own).
 */
function PickerRows({ choice, onPick }: { choice: string; onPick: (choice: string) => void }) {
  const { aliases, spend } = useConversation();
  const list = useRef<HTMLUListElement>(null);
  const moved = useRef(false);
  // After the layer has put focus on its first control: the chosen row is where the person is.
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        // Once the person has moved in the list, their place wins: on a slow machine this frame came after their
        // first arrow key and pulled them back to the chosen row.
        if (moved.current) return;
        list.current?.querySelector<HTMLElement>(`${MAIN}[aria-current]`)?.focus();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(MAIN));
    const at = rows.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === "ArrowDown") next = (at + 1) % rows.length;
    else if (event.key === "ArrowUp") next = (at - 1 + rows.length) % rows.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = rows.length - 1;
    else if (event.key.length === 1 && /\S/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const letter = event.key.toLowerCase();
      for (let step = 1; step <= rows.length; step++) {
        const row = rows[(at + step) % rows.length]!;
        if (row.textContent?.trim().toLowerCase().startsWith(letter)) {
          next = (at + step) % rows.length;
          break;
        }
      }
    }
    if (next < 0) return;
    event.preventDefault();
    moved.current = true;
    rows[next]?.focus();
  };

  const spentToday = (alias: string) => spend?.aliases.find((a) => a.alias === alias)?.todayUsd;
  const row = (value: string, title: string, rowMeta: string | undefined, detail: string) => {
    const selected = value === choice;
    return (
      <ListRow
        key={value}
        render={<li />}
        size="compact"
        selected={selected}
        title={title}
        meta={rowMeta}
        metaStyle="plain"
        detail={detail}
        status={selected ? "Selected" : undefined}
        onClick={() => onPick(value)}
      />
    );
  };

  return (
    <ul ref={list} aria-label="Who answers" className="flex flex-col" onKeyDown={onKeyDown}>
      {row(AUTO, "Auto", undefined, AUTO_DETAIL)}
      {aliases.map((alias) => row(alias.alias, aliasLabel(alias.alias), aliasMeta(alias, spentToday(alias.alias)), aliasDetail(alias)))}
    </ul>
  );
}

/**
 * The model chip as a trigger (`chevron--down`, `General` or `Auto · General`) and the picker it
 * opens. The chip names the choice; the layer is titled "Who answers".
 */
export function ModelPicker() {
  const { aliases, aliasChoice, alias, setAlias } = useConversation();
  const [open, setOpen] = useState(false);
  const pick = (next: string) => {
    setAlias(next);
    setOpen(false);
  };
  return (
    <AdaptivePopover
      open={open}
      onOpenChange={setOpen}
      overline={meta("Chat", "alias")}
      title="Who answers"
      side="top"
      align="start"
      trigger={
        // A plain chip with the trigger's chevron, not `kind="trigger"`: that one keeps the pressed wash while its
        // layer is open, and on stone its label then reads at 3.9:1 (a Unicron gap, in the B3 hand-off). The layer's
        // trigger still gives it `aria-haspopup` and `aria-expanded`.
        <FilterChip kind="button" data-model-picker="" disabled={aliases.length === 0}>
          <span className="inline-flex items-center gap-1">
            {choiceLabel(aliasChoice, alias)}
            <Icon name="chevron--down" size="sm" />
          </span>
        </FilterChip>
      }
    >
      <PickerRows choice={aliasChoice} onPick={pick} />
    </AdaptivePopover>
  );
}

/**
 * The same picker as the phone's sheet, opened from somewhere other than its chip: the Chat sheet's
 * **Who answers** row (Warpcore U-07). Picking closes it.
 */
export function WhoAnswersSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { aliasChoice, setAlias } = useConversation();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" aria-label="Who answers">
        <SheetHeader>
          <SheetOverline>{meta("Chat", "alias")}</SheetOverline>
          <SheetTitle>Who answers</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <PickerRows
            choice={aliasChoice}
            onPick={(next) => {
              setAlias(next);
              onOpenChange(false);
            }}
          />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Work, in a new chat: on, the chat is made as work and aliases that aren't local leave the choices.
 * It can't change once the chat exists; the head's overline then says `Work`.
 */
function WorkToggle() {
  const { partition, setPartition } = useConversation();
  return (
    <FilterChip active={partition === "work"} onActiveChange={(on) => setPartition(on ? "work" : "personal")}>
      <span className="inline-flex items-center gap-1">
        <Icon name="portfolio" size="sm" />
        Work
      </span>
    </FilterChip>
  );
}

/**
 * A new chat's choices, under its words (Mobile 02, Desktop 08): Auto and each alias as single-choice
 * chips while there are four choices or fewer, else one trigger chip that opens the picker; then Work.
 */
export function NewChatChoices() {
  const { aliases, aliasChoice, alias, setAlias } = useConversation();
  if (aliases.length + 1 > MOST_CHIPS) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <ModelPicker />
        <WorkToggle />
      </div>
    );
  }
  // The chips wrap, and Work follows them: scrolled on one line, a phone cut "Strongest" to "Str" right
  // against Work, which read as broken (phone QA, 2026-11-27). There are few enough to show them all.
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div className="contents">
        <FilterChipGroup type="single" label="Who answers" value={aliasChoice} onValueChange={setAlias}>
          <FilterChip value={AUTO}>{choiceLabel(AUTO, aliasChoice === AUTO ? alias : null)}</FilterChip>
          {aliases.map((a) => (
            <FilterChip key={a.alias} value={a.alias}>
              {aliasLabel(a.alias)}
            </FilterChip>
          ))}
        </FilterChipGroup>
      </div>
      <WorkToggle />
    </div>
  );
}

/** `snds/lockdown · main`, from a task's repository address. */
export function repoLabel(repo: TaskView["repo"]) {
  if (!repo) return null;
  return meta(repo.remote.replace(/^[a-z]+:\/\/[^/]+\//i, "").replace(/\.git$/, ""), repo.baseRef);
}

/** The newest task of this chat, whose repository the chip names. */
function useLatestRepo(): TaskView["repo"] | null {
  const { tasks } = useChatTasks();
  return useMemo(() => {
    const newest = [...(tasks ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    return newest?.repo ?? null;
  }, [tasks]);
}

/**
 * The drawn row above a chat's composer on desktop and medium (chat workspace 03 and 07): the model
 * chip, then the repository of the chat's newest task, which opens the context panel on Envs.
 */
export function ChatFacts() {
  const repo = useLatestRepo();
  const panel = { ...useConversationPanel(), ...useContextControls() };
  const openEnvs = () => {
    panel.setTab("envs");
    if (panel.placement === "beside") {
      panel.ask("show");
      requestAnimationFrame(() => setTimeout(() => FOCUS.tab()?.focus(), 0));
    } else panel.setOpen(true);
  };
  return (
    <>
      <ModelPicker />
      <ContextMeter />
      {repo && (
        <FilterChip kind="button" onClick={openEnvs}>
          {repoLabel(repo)}
        </FilterChip>
      )}
    </>
  );
}
