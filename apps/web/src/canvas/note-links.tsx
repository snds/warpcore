import type { DefaultReactSuggestionItem, SuggestionMenuProps } from "@blocknote/react";
import type { BrainSuggestion } from "@warpcore/contracts";
import { LinkMenu } from "../notes/link-menu";
import { notesApi } from "../notes/notes-api";

type NoteItem = DefaultReactSuggestionItem & { suggestion: BrainSuggestion };

/** The notes `[[` offers in a doc. A brain that doesn't answer offers none, and typing goes on. */
export async function noteLinkItems(project: string, query: string, insert: (link: string) => void): Promise<DefaultReactSuggestionItem[]> {
  const found = await notesApi.suggest(project, query).catch(() => []);
  return found.map((suggestion): NoteItem => ({ title: suggestion.alias ?? suggestion.name, suggestion, onItemClick: () => insert(suggestion.link) }));
}

/** The doc editor's `[[` menu: the same list the notes editor shows. BlockNote drives it from the keys typed in the text. */
export function EditorNoteLinks({ items, selectedIndex, onItemClick }: SuggestionMenuProps<DefaultReactSuggestionItem>) {
  const notes = items as NoteItem[];
  return <LinkMenu found={notes.map((i) => i.suggestion)} picked={selectedIndex ?? 0} onPick={(s) => onItemClick?.(notes.find((i) => i.suggestion === s)!)} />;
}
