import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList, Icon, TextField } from "@unicron/ui";
import type { BrainSuggestion } from "@warpcore/contracts";
import { notesApi } from "./notes-api";

/**
 * The notes to link to, offered after `[[`: each by its name, or by the other name that matched with its own beside
 * it, and where it lives. The text keeps focus and drives it, so this only draws what's picked.
 */
export function LinkMenu({ found, picked, onPick }: { found: BrainSuggestion[]; picked: number; onPick: (suggestion: BrainSuggestion) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[data-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [picked]);
  return (
    <div className="warpcore-block-kinds" onMouseDown={(e) => e.preventDefault()}>
      <Command label="Notes to link to" shouldFilter={false} value={`note-${picked}`} onValueChange={() => {}}>
        <CommandList ref={list}>
          <CommandEmpty>No note by that name.</CommandEmpty>
          <CommandGroup>
            {found.map((s, i) => (
              <CommandItem key={s.itemId} value={`note-${i}`} onSelect={() => onPick(s)}>
                <Icon name="notebook" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{s.alias ?? s.name}</span>
                  <span className="truncate type-meta text-text-label">{s.alias ? `${s.name} · ${s.path}` : s.path}</span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </div>
  );
}

/** What's typed after an open `[[`, up to the caret, and where it starts. Null when the caret isn't in one. */
export function openLink(text: string, caret: number): { from: number; prefix: string } | null {
  const before = text.slice(0, caret);
  const from = before.lastIndexOf("[[");
  if (from === -1) return null;
  const prefix = before.slice(from + 2);
  // Past a `|` or `#` the note is chosen: what follows is the words to show, or the place inside it.
  return /[\]\n|#[]/.test(prefix) ? null : { from: from + 2, prefix };
}

/** Where the caret's line ends inside a text area, from its top left, measured on a copy of it. */
function caretPlace(field: HTMLTextAreaElement, at: number): { top: number; left: number } {
  const style = getComputedStyle(field);
  const copy = document.createElement("div");
  for (const name of ["font", "letterSpacing", "lineHeight", "padding", "border", "boxSizing", "textIndent", "tabSize"] as const) copy.style[name] = style[name];
  Object.assign(copy.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", width: `${field.clientWidth}px` });
  copy.textContent = field.value.slice(0, at);
  const mark = document.createElement("span");
  mark.textContent = "\u200b";
  copy.append(mark);
  document.body.append(copy);
  const place = { top: mark.offsetTop + mark.offsetHeight - field.scrollTop, left: mark.offsetLeft };
  copy.remove();
  return place;
}

/** A note's text, being written. Typing `[[` offers the notes to link to; arrows, Enter, Tab and Escape work the list. */
export function NoteField({ project, value, autoFocus, disabled, onChange }: { project: string; value: string; autoFocus?: boolean; disabled?: boolean; onChange: (text: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const menu = useId();
  const [link, setLink] = useState<{ from: number; prefix: string } | null>(null);
  const [found, setFound] = useState<BrainSuggestion[] | null>(null);
  const [picked, setPicked] = useState(0);
  const [place, setPlace] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  // Where Escape closed it: that link stays closed until another is begun.
  const closed = useRef<number | null>(null);
  // Where the caret goes once the picked link is in the text.
  const next = useRef<number | null>(null);

  const look = () => {
    const el = field.current;
    const now = el && el.selectionStart === el.selectionEnd ? openLink(el.value, el.selectionStart) : null;
    if (!now) closed.current = null;
    setLink((was) => (now && closed.current !== now.from ? (was?.from === now.from && was.prefix === now.prefix ? was : now) : null));
  };

  useEffect(() => {
    if (!link) {
      setFound(null);
      return;
    }
    let live = true;
    // A short rest between keys, so a word typed quickly asks once. No answer offers nothing, and typing goes on.
    const wait = setTimeout(
      () =>
        void notesApi.suggest(project, link.prefix).then(
          (s) => {
            if (!live) return;
            setFound(s);
            setPicked(0);
          },
          () => live && setFound(null),
        ),
      80,
    );
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [link, project]);

  const from = link?.from;
  useLayoutEffect(() => {
    const el = field.current;
    const box = holder.current;
    if (from === undefined || !el || !box) return;
    const at = caretPlace(el, from);
    const [a, b] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
    setPlace({ top: a.top - b.top + at.top, left: a.left - b.left + at.left });
  }, [from]);

  useLayoutEffect(() => {
    if (next.current === null) return;
    field.current?.setSelectionRange(next.current, next.current);
    next.current = null;
  }, [value]);

  const pick = (s: BrainSuggestion) => {
    if (!link) return;
    const end = link.from + link.prefix.length;
    const rest = value.slice(end);
    next.current = link.from + s.link.length + 2;
    setLink(null);
    onChange(`${value.slice(0, link.from)}${s.link}]]${rest.startsWith("]]") ? rest.slice(2) : rest}`);
  };

  const open = link !== null && found !== null;
  const keys = (event: KeyboardEvent) => {
    if (!open || event.nativeEvent.isComposing) return;
    const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (move && found.length) setPicked((n) => (n + move + found.length) % found.length);
    else if ((event.key === "Enter" || event.key === "Tab") && found[picked]) pick(found[picked]);
    else if (event.key === "Escape") {
      closed.current = link.from;
      setLink(null);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div ref={holder} className="relative">
      <TextField
        ref={field}
        label="Text"
        multiline
        minRows={8}
        autoFocus={autoFocus}
        value={value}
        disabled={disabled}
        aria-autocomplete="list"
        aria-controls={open ? menu : undefined}
        onChange={(event) => {
          onChange(event.target.value);
          look();
        }}
        onSelect={look}
        onKeyDown={keys}
        onBlur={() => setLink(null)}
      />
      {open && (
        // Kept inside the field's own width: a caret near the right edge slides the menu left.
        <div id={menu} data-link-menu className="absolute z-50" style={{ top: place.top, left: `max(0px, min(${place.left}px, 100% - var(--c-editor-menu-width)))` }}>
          <LinkMenu found={found} picked={picked} onPick={pick} />
        </div>
      )}
      {/* The list follows the text's keys, so what they land on is said here. */}
      <span role="status" className="sr-only">
        {open ? (found[picked] ? `${found[picked].alias ?? found[picked].name}, ${picked + 1} of ${found.length}` : "No note by that name") : ""}
      </span>
    </div>
  );
}
