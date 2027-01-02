import { useEffect, useMemo, useState } from "react";
import { BlockNoteSchema, defaultBlockSpecs } from "@blocknote/core";
import { filterSuggestionItems } from "@blocknote/core/extensions";
import { CommentsExtension, DefaultThreadStoreAuth } from "@blocknote/core/comments";
import { withCollaboration, YjsThreadStore } from "@blocknote/core/yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { FormattingToolbarController, getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";
import "@blocknote/shadcn/style.css";
import {
  AppFrameInset,
  EmptyState,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@unicron/ui";
import * as Y from "yjs";
import { CanvasComments, type CommentsLayout, type CommentsReport } from "./comments-dock";
import { DocOpening } from "./opening";
import { EditorBlockKinds, EditorFormatting } from "./editor-skin";
import { EditorNoteLinks, noteLinkItems } from "./note-links";
import { createMermaidBlock, STARTING_DIAGRAM } from "./mermaid-block";

const schema = BlockNoteSchema.create({ blockSpecs: { ...defaultBlockSpecs, mermaid: createMermaidBlock() } });

/**
 * BlockNote's menus and toolbars, in Unicron's components. Both are built on Base UI, so most of these
 * fit as they are. Card is the one BlockNote keeps its own of, because Unicron doesn't have one.
 */
const UNICRON_COMPONENTS = {
  Avatar: { Avatar, AvatarFallback, AvatarImage },
  Badge: { Badge },
  Button: { Button },
  DropdownMenu: {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
  },
  Input: { Input },
  Label: { Label },
  Popover: { Popover, PopoverContent, PopoverTrigger },
  Select: { Select, SelectContent, SelectItem, SelectTrigger, SelectValue },
  Skeleton: { Skeleton },
  Tabs: { Tabs, TabsContent, TabsList, TabsTrigger },
  Toggle: { Toggle },
  Tooltip: { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger },
} as never;

const syncUrl = () => `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/api/docs/sync`;

/** What another device's cursor is coloured: the body ink. It comes from a role, read off the page, as Yjs needs a plain colour. */
const cursorColor = () => getComputedStyle(document.documentElement).getPropertyValue("--foreground").trim() || "currentColor";

type Connection = { document: Y.Doc; provider: HocuspocusProvider };

/** What the panel can ask of an open document, without knowing about the editor. */
export type DocHandle = { toMarkdown: () => Promise<string>; focus: () => void; /** Puts this Markdown in place of what it says. */ setMarkdown: (text: string) => Promise<void> };

/** Where the connection to the sync server is: opening, open, lost for now, or refused (the doc is gone). */
/** How long a doc may take to open before it says so and offers Try again (audit G14). */
const OPEN_LIMIT_MS = 10_000;

export type SyncState = "connecting" | "live" | "away" | "refused";

/** How a holder shows the editor. Leave it out for the panel's own look. */
export type EditorMount = {
  /** False opens it for reading: a phone's scroll then never raises the keyboard. Default true. */
  editable?: boolean;
  /** `column`: the page's column scrolls, under a phone's floating chrome. `self` (default): the body scrolls under a fixed head. */
  scroll?: "self" | "column";
  /** Hears the connection's state, to show a gone doc in the holder's own words. */
  onState?: (state: SyncState) => void;
  /** Hears the comments' open count and the dock's state, and gets a way to open or close it. */
  onComments?: (report: CommentsReport | null) => void;
  /** Hears whether anything is written in it, each time it changes. */
  onEmpty?: (empty: boolean) => void;
  /** Where a canvas's comments sit: beside the text, or docked under it (the default, with no grabber). */
  comments?: CommentsLayout;
};

/** Comment authors are stored by name, as there's nobody to look up. */
const resolveUsers = (ids: string[]) => Promise.resolve(ids.map((id) => ({ id, username: id, avatarUrl: "" })));

/**
 * The soft fade at the text's edges. The editor draws its toolbar and its menus inside the scroller, reaching past
 * its edge, and a fade is a mask, which would cut them there and take their clicks: it steps aside while one is open.
 */
const FADE = "fade-y has-[[role=toolbar],[role=listbox],[role=menu]]:[mask-image:none]";

function Editor({
  connection,
  viewer,
  dark,
  comments,
  project,
  onHandle,
  mount = {},
  placed,
}: {
  connection: Connection;
  viewer: string;
  dark: boolean;
  comments: boolean;
  /** Whose notes `[[` offers: the doc's project, or the person's own (`me`). */
  project: string;
  onHandle?: (handle: DocHandle | null) => void;
  mount?: EditorMount;
  placed: boolean;
}) {
  // Threads live in the document, so they sync, save and go with it. A note has nobody else to comment.
  const threadStore = useMemo(() => (comments ? new YjsThreadStore(viewer, connection.document.getMap("threads"), new DefaultThreadStoreAuth(viewer, "editor")) : null), [comments, connection.document, viewer]);
  const editor = useCreateBlockNote(
    withCollaboration({
      schema,
      extensions: threadStore ? [CommentsExtension({ threadStore, resolveUsers })] : [],
      domAttributes: { editor: { "aria-label": "Canvas content" } },
      collaboration: {
        provider: connection.provider as never,
        fragment: connection.document.getXmlFragment("document-store"),
        user: { name: viewer, color: cursorColor() },
      },
    }),
  );
  const diagram = useMemo(
    () => ({
      title: "Diagram",
      subtext: "A flowchart or sequence, written as text",
      group: "Advanced",
      aliases: ["mermaid", "flowchart", "sequence", "chart"],
      onItemClick: () => {
        // In place of the line the menu was typed on when that line is now empty, as BlockNote's own kinds do.
        const at = editor.getTextCursorPosition().block;
        const block = { type: "mermaid" as const, props: { source: STARTING_DIAGRAM } };
        if (Array.isArray(at.content) && at.content.length === 0) editor.replaceBlocks([at], [block]);
        else editor.insertBlocks([block], at, "after");
      },
    }),
    [editor],
  );

  useEffect(() => {
    onHandle?.({
      toMarkdown: () => Promise.resolve(editor.blocksToMarkdownLossy(editor.document)),
      focus: () => {
        editor.focus();
        editor.setTextCursorPosition(editor.document.at(-1)!, "end");
      },
      setMarkdown: async (text) => {
        const blocks = await editor.tryParseMarkdownToBlocks(text);
        editor.replaceBlocks(editor.document, blocks);
      },
    });
    return () => onHandle?.(null);
  }, [editor, onHandle]);

  const onEmpty = mount.onEmpty;
  useEffect(() => {
    if (!onEmpty) return;
    return editor.onChange(() => {
      const [first, ...more] = editor.document;
      onEmpty(more.length === 0 && (!first || (first.type === "paragraph" && first.children.length === 0 && Array.isArray(first.content) && first.content.length === 0)));
    });
  }, [editor, onEmpty]);

  const layout: CommentsLayout = mount.comments ?? { kind: "dock" };
  const beside = threadStore !== null && layout.kind === "column";
  const text = (
    // The reader places the text itself (flush with its head, inset on a phone); the panel's editor keeps a gutter of its own.
    <div data-editor-place={placed ? "reader" : "panel"} className={mount.scroll === "column" ? "py-2" : beside ? `min-h-0 min-w-0 flex-1 overflow-y-auto pt-2 pb-6 ${FADE}` : `min-h-0 flex-1 overflow-y-auto pt-2 pb-6 ${FADE}`}>
      {/* The scroller takes the column's width, so its bar stands at the edge; the text keeps to the reading width. */}
      <AppFrameInset>
        <div className={mount.scroll === "column" ? undefined : "mx-(--doc-centre) max-w-(--c-docs-reading) px-(--page-gutter)"}>
        <BlockNoteView editor={editor} editable={mount.editable ?? true} theme={dark ? "dark" : "light"} shadCNComponents={UNICRON_COMPONENTS} slashMenu={false} formattingToolbar={false} comments={false}>
          <SuggestionMenuController
            triggerCharacter="/"
            suggestionMenuComponent={EditorBlockKinds}
            getItems={async (query) => filterSuggestionItems([...getDefaultReactSlashMenuItems(editor), diagram], query)}
          />
          {/* `[[` offers the notes of the doc's project, and writes the link as text, the way notes keep it. */}
          <SuggestionMenuController triggerCharacter="[[" suggestionMenuComponent={EditorNoteLinks} getItems={(query) => noteLinkItems(project, query, (link) => editor.insertInlineContent(`[[${link}]] `))} />
          <FormattingToolbarController formattingToolbar={EditorFormatting} />
        </BlockNoteView>
        </div>
      </AppFrameInset>
    </div>
  );
  const thread = threadStore && <CanvasComments editor={editor as never} store={threadStore} viewer={viewer} layout={layout} onReport={mount.onComments} />;

  // Beside the text (U-18): the text, then the comments column with its rule, side by side under the head.
  if (beside)
    return (
      <div data-comments="column" className="flex min-h-0 flex-1">
        {text}
        {thread}
      </div>
    );
  return (
    <>
      {text}
      {thread}
    </>
  );
}

/** One canvas, live. Loaded only when one opens, because the editor is by far the app's largest part. */
export default function CanvasEditor({
  docId,
  viewer,
  dark,
  comments,
  project,
  onHandle,
  mount,
}: {
  docId: string;
  viewer: string;
  dark: boolean;
  comments: boolean;
  project: string;
  onHandle?: (handle: DocHandle | null) => void;
  mount?: EditorMount;
}) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [state, setState] = useState<SyncState>("connecting");
  // An open that never hears back gives up after OPEN_LIMIT_MS and offers Try again (audit G14).
  const [stuck, setStuck] = useState(false);
  const [tries, setTries] = useState(0);
  const onState = mount?.onState;
  useEffect(() => onState?.(state), [onState, state]);

  useEffect(() => {
    const document = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: syncUrl(),
      name: docId,
      document,
      // Access's header on the connection is what's checked. Hocuspocus only asks if there's a token to send.
      token: "access",
      onSynced: () => setState("live"),
      onAuthenticationFailed: () => setState("refused"),
      onStatus: ({ status }) => {
        if (status === "disconnected") setState((now) => (now === "refused" ? now : "away"));
        if (status === "connected") setState((now) => (now === "away" ? "live" : now));
      },
    });
    setState("connecting");
    setStuck(false);
    setConnection({ document, provider });
    const giveUp = setTimeout(() => setStuck(true), OPEN_LIMIT_MS);
    return () => {
      clearTimeout(giveUp);
      provider.destroy();
      document.destroy();
      setConnection(null);
    };
  }, [docId, tries]);

  if (state === "refused") return <EmptyState title="This doc isn't here any more" />;
  if (stuck && state === "connecting")
    return (
      <EmptyState
        tone="critical"
        title="This doc can't open right now"
        body="Check your connection and try again."
        actionLabel="Try again"
        onAction={() => setTries((n) => n + 1)}
      />
    );

  return (
    <div className={mount?.scroll === "column" ? "flex flex-col" : "flex min-h-0 flex-1 flex-col"}>
      {/* Typing still works while it's away: the edits wait, and go when the connection is back. */}
      {state === "away" && (
        <AppFrameInset>
          <p role="status" className={`shrink-0 type-meta text-muted-foreground pb-2 ${mount && mount.scroll !== "column" ? "mx-(--doc-centre) w-full max-w-(--c-docs-reading) px-(--page-gutter)" : ""}`}>
            Reconnecting. Edits sync when it's back.
          </p>
        </AppFrameInset>
      )}
      {connection && state !== "connecting" ? (
        <Editor key={`${docId}:${viewer}`} connection={connection} viewer={viewer} dark={dark} comments={comments} project={project} onHandle={onHandle} mount={mount} placed={mount !== undefined} />
      ) : (
        <DocOpening />
      )}
    </div>
  );
}
