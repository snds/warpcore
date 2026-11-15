import { createContext, useContext, useEffect, useMemo, useRef, type ComponentType, type MouseEvent, type ReactNode } from "react";
import {
  AddCommentButton,
  BasicTextStyleButton,
  BlockTypeSelect,
  ColorStyleButton,
  ComponentsContext,
  CreateLinkButton,
  FileCaptionButton,
  FileDeleteButton,
  FileDownloadButton,
  FilePreviewButton,
  FileRenameButton,
  FileReplaceButton,
  FormattingToolbar,
  preventFocusOnTap,
  TableCellMergeButton,
  TextAlignButton,
  useBlockNoteEditor,
  useComponentsContext,
  useEditorState,
  usePortalElement,
  type DefaultReactSuggestionItem,
  type FormattingToolbarProps,
  type SuggestionMenuProps,
} from "@blocknote/react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandShortcut,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  Toolbar,
  ToolbarButton,
  ToolbarToggle,
  type IconName,
} from "@unicron/ui";

/*
 * Warpcore's editor skin (Warpcore U-17, "In the editor"; contract 5.1b app-level): BlockNote's
 * formatting toolbar on Unicron's Toolbar, and its slash menu on Unicron's command list. BlockNote
 * keeps what each control does; only what it is drawn with changes. The rest of the skin (type roles,
 * surfaces, other people's cursors) is CSS, in app-extension.css.
 */

/** Carbon glyphs for BlockNote's toolbar actions, by the name BlockNote gives each. One with no glyph shows its word. */
const ACTION_ICONS: Record<string, IconName> = {
  Bold: "text--bold",
  Italic: "text--italic",
  Code: "code",
  Colors: "color-palette",
  "Create link": "link",
  "Align text left": "text--align--left",
  "Align text center": "text--align--center",
  "Align text right": "text--align--right",
  "Add comment": "chat",
  "Merge cells": "merge",
  "Edit caption": "edit",
  "Toggle preview": "view",
};

/** What a file block's own buttons are called ("Replace image", "Delete video"…), to the glyph each takes. */
function fileIcon(label: string): IconName | undefined {
  if (/^Replace /.test(label)) return "renew";
  if (/^Rename /.test(label)) return "edit";
  if (/^Delete /.test(label)) return "trash-can";
  if (/^Download /.test(label)) return "download";
  return undefined;
}

type ActionProps = {
  className?: string;
  mainTooltip?: string;
  secondaryTooltip?: string;
  icon?: ReactNode;
  onClick?: (e: MouseEvent) => void;
  isSelected?: boolean;
  isDisabled?: boolean;
  variant?: "default" | "compact";
  label?: string;
  children?: ReactNode;
  onMouseDown?: (e: MouseEvent<HTMLButtonElement>) => void;
  "data-test"?: string;
};

/** BlockNote's own toolbar button, kept for the actions that open a menu or a popover (Colors, Create link, a file's caption). */
const OriginalAction = createContext<ComponentType<any> | null>(null);

/**
 * One of BlockNote's toolbar actions, drawn as a Toolbar item: a toggle when BlockNote says it can be
 * on (Bold), a button otherwise. A press never takes focus from the text, so the selection stays.
 *
 * An action that opens a menu or popover gets its trigger's props from Base UI (its ref, state and
 * keys). Those can't be handed to a Toolbar item without spreading props onto a Unicron part, which
 * the DSA ratchet counts, so such an action stays BlockNote's own ghost button, with the Carbon glyph.
 * It is then a tab stop of its own rather than an arrow-key stop (a Unicron gap, in the hand-off).
 */
function FormatAction(props: ActionProps) {
  const { className: _className, mainTooltip, secondaryTooltip, icon: _icon, onClick, isSelected, isDisabled, variant: _variant, label, children: _children, onMouseDown, "data-test": _test, ...trigger } = props;
  const Original = useContext(OriginalAction);
  const name = mainTooltip ?? label ?? "";
  const glyph = ACTION_ICONS[name] ?? fileIcon(name);
  if (Object.keys(trigger).length > 0 && Original) {
    return <Original {...props} icon={glyph ? <Icon name={glyph} /> : props.icon} />;
  }
  const shortcut = secondaryTooltip?.replace("Mod", navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl") || undefined;
  const hold = (e: MouseEvent<HTMLButtonElement>) => {
    preventFocusOnTap(e);
    onMouseDown?.(e);
  };
  if (isSelected !== undefined) {
    return <ToolbarToggle label={name} icon={glyph} shortcut={shortcut} disabled={isDisabled} pressed={isSelected} onPressedChange={() => onClick?.(undefined as never)} onMouseDown={hold} />;
  }
  return <ToolbarButton label={name} icon={glyph} shortcut={shortcut} disabled={isDisabled} onClick={onClick} onMouseDown={hold} />;
}

/** The toolbar's frame: Unicron's Toolbar, one tab stop, on the raised surface. Scrolls sideways on a phone rather than squashing its controls. */
function FormatFrame({ className, children, "aria-label": label, onMouseEnter, onMouseLeave }: { className?: string; children?: ReactNode; "aria-label"?: string; onMouseEnter?: () => void; onMouseLeave?: () => void }) {
  return (
    <div className={`${className ?? ""} warpcore-format-frame`} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
      <Toolbar size="default" aria-label={label ?? "Formatting"}>{children}</Toolbar>
    </div>
  );
}

/** Underline, Strike, Nest and Unnest: kept in a menu, as Unicron's icon set has no glyph for them. Their keys still work (Ctrl+U, Ctrl+Shift+S, Tab, Shift+Tab). */
function MoreFormats() {
  const editor = useBlockNoteEditor<any, any, any>();
  const portal = usePortalElement();
  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      const blocks = editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block];
      if (!editor.isEditable || !blocks.some((block) => block.content !== undefined)) return undefined;
      const styles = editor.getActiveStyles() as Record<string, unknown>;
      return { underline: "underline" in styles, strike: "strike" in styles, nest: editor.canNestBlock(), unnest: editor.canUnnestBlock() };
    },
  });
  if (!state) return null;
  const style = (name: "underline" | "strike") => {
    editor.focus();
    editor.toggleStyles({ [name]: true } as never);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<ToolbarButton label="More formatting" icon="overflow-menu--horizontal" onMouseDown={preventFocusOnTap} />} />
      <DropdownMenuContent container={portal} width="fit">
        <DropdownMenuCheckboxItem checked={state.underline} onCheckedChange={() => style("underline")}>
          Underline
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={state.strike} onCheckedChange={() => style("strike")}>
          Strike
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!state.nest} onClick={() => editor.nestBlock()}>
          Nest block
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!state.unnest} onClick={() => editor.unnestBlock()}>
          Unnest block
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The formatting toolbar over a selection: BlockNote's own actions, in its order, drawn with
 * Unicron's Toolbar parts. On a canvas it ends with Add comment (U-18 opens from there).
 */
export function EditorFormatting(props: FormattingToolbarProps) {
  const components = useComponentsContext()!;
  const editor = useBlockNoteEditor<any, any, any>();
  // A diagram has its own Edit diagram and Done: picking the block shows no toolbar over it.
  const diagramOnly = useEditorState({
    editor,
    selector: ({ editor }) => (editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block]).every((block) => block.type === "mermaid"),
  });
  const skinned = useMemo(
    () => ({ ...components, FormattingToolbar: { ...components.FormattingToolbar, Root: FormatFrame, Button: FormatAction } }) as typeof components,
    [components],
  );
  if (diagramOnly) return null;
  return (
    <OriginalAction.Provider value={components.FormattingToolbar.Button}>
      <ComponentsContext.Provider value={skinned}>
        <FormattingToolbar {...props}>
          <BlockTypeSelect key="blockTypeSelect" items={props.blockTypeSelectItems} />
          <TableCellMergeButton key="tableCellMergeButton" />
          <FileCaptionButton key="fileCaptionButton" />
          <FileReplaceButton key="replaceFileButton" />
          <FileRenameButton key="fileRenameButton" />
          <FileDeleteButton key="fileDeleteButton" />
          <FileDownloadButton key="fileDownloadButton" />
          <FilePreviewButton key="filePreviewButton" />
          <BasicTextStyleButton basicTextStyle="bold" key="boldStyleButton" />
          <BasicTextStyleButton basicTextStyle="italic" key="italicStyleButton" />
          <MoreFormats key="moreFormats" />
          <TextAlignButton textAlignment="left" key="textAlignLeftButton" />
          <TextAlignButton textAlignment="center" key="textAlignCenterButton" />
          <TextAlignButton textAlignment="right" key="textAlignRightButton" />
          <ColorStyleButton key="colorStyleButton" />
          <CreateLinkButton key="createLinkButton" />
          <AddCommentButton key="addCommentButton" />
        </FormattingToolbar>
      </ComponentsContext.Provider>
    </OriginalAction.Provider>
  );
}

/** Carbon glyphs for the slash menu's block kinds, by title. */
const KIND_ICONS: Record<string, IconName> = {
  Paragraph: "text--short-paragraph",
  Quote: "quotes",
  "Numbered List": "list--numbered",
  "Bullet List": "list--bulleted",
  "Check List": "list--checked",
  "Toggle List": "list",
  "Code Block": "code",
  "Page Break": "subtract",
  Divider: "subtract",
  Table: "table",
  Image: "image",
  Video: "video",
  Audio: "volume--up",
  File: "document",
  Emoji: "favorite",
  Diagram: "flow",
};
const kindIcon = (title: string): IconName => KIND_ICONS[title] ?? (/Heading/.test(title) ? "heading" : "add");

/**
 * The slash menu: the block kinds, grouped as BlockNote groups them, on Unicron's command list.
 * The text keeps focus, as BlockNote drives the menu from the keys typed there (arrows, Enter,
 * Escape); this draws what it picked.
 */
export function EditorBlockKinds({ items, selectedIndex, onItemClick }: SuggestionMenuProps<DefaultReactSuggestionItem>) {
  const list = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => {
    const out: { name: string; items: { item: DefaultReactSuggestionItem; index: number }[] }[] = [];
    items.forEach((item, index) => {
      const name = item.group ?? "";
      const last = out.at(-1);
      if (last && last.name === name) last.items.push({ item, index });
      else out.push({ name, items: [{ item, index }] });
    });
    return out;
  }, [items]);
  const picked = selectedIndex === undefined ? "" : `kind-${selectedIndex}`;

  useEffect(() => {
    list.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [picked]);

  return (
    <div className="warpcore-block-kinds" onMouseDown={(e) => e.preventDefault()}>
      <Command label="Blocks" shouldFilter={false} value={picked} onValueChange={() => {}}>
        <CommandList ref={list}>
          <CommandEmpty>No block by that name.</CommandEmpty>
          {groups.map((group) => (
            <CommandGroup key={`${group.name}-${group.items[0]!.index}`} heading={group.name || undefined}>
              {group.items.map(({ item, index }) => (
                <CommandItem key={item.title} value={`kind-${index}`} onSelect={() => onItemClick?.(item)}>
                  <Icon name={kindIcon(item.title)} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span>{item.title}</span>
                    {item.subtext && <span className="type-meta text-text-label">{item.subtext}</span>}
                  </span>
                  {item.badge && <CommandShortcut>{item.badge}</CommandShortcut>}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </div>
  );
}
