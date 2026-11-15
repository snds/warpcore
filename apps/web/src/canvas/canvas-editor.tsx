import { useEffect, useMemo, useState } from "react";
import { BlockNoteSchema, defaultBlockSpecs } from "@blocknote/core";
import { filterSuggestionItems } from "@blocknote/core/extensions";
import { CommentsExtension, DefaultThreadStoreAuth } from "@blocknote/core/comments";
import { withCollaboration, YjsThreadStore } from "@blocknote/core/yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote } from "@blocknote/react";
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
  Icon,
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
import { CommentsDock, type CommentsReport } from "./comments-dock";
import { DocOpening } from "./opening";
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
export type DocHandle = { toMarkdown: () => Promise<string> };

/** Where the connection to the sync server is: opening, open, lost for now, or refused (the doc is gone). */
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
};

/** Comment authors are stored by name, as there's nobody to look up. */
const resolveUsers = (ids: string[]) => Promise.resolve(ids.map((id) => ({ id, username: id, avatarUrl: "" })));

function Editor({
  connection,
  viewer,
  dark,
  comments,
  onHandle,
  mount = {},
}: {
  connection: Connection;
  viewer: string;
  dark: boolean;
  comments: boolean;
  onHandle?: (handle: DocHandle | null) => void;
  mount?: EditorMount;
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
      aliases: ["mermaid", "flowchart", "chart"],
      icon: <Icon name="flow" />,
      onItemClick: () => {
        const at = editor.getTextCursorPosition().block;
        editor.insertBlocks([{ type: "mermaid", props: { source: STARTING_DIAGRAM } }], at, "after");
      },
    }),
    [editor],
  );

  useEffect(() => {
    onHandle?.({ toMarkdown: () => Promise.resolve(editor.blocksToMarkdownLossy(editor.document)) });
    return () => onHandle?.(null);
  }, [editor, onHandle]);

  return (
    <>
      <div className={mount.scroll === "column" ? "py-2" : "min-h-0 flex-1 overflow-y-auto py-2"}>
        <BlockNoteView editor={editor} editable={mount.editable ?? true} theme={dark ? "dark" : "light"} shadCNComponents={UNICRON_COMPONENTS} slashMenu={false} comments={false}>
          <SuggestionMenuController triggerCharacter="/" getItems={async (query) => filterSuggestionItems([...getDefaultReactSlashMenuItems(editor), diagram], query)} />
        </BlockNoteView>
      </div>
      {threadStore && <CommentsDock editor={editor as never} store={threadStore} viewer={viewer} onReport={mount.onComments} />}
    </>
  );
}

/** One canvas, live. Loaded only when one opens, because the editor is by far the app's largest part. */
export default function CanvasEditor({
  docId,
  viewer,
  dark,
  comments,
  onHandle,
  mount,
}: {
  docId: string;
  viewer: string;
  dark: boolean;
  comments: boolean;
  onHandle?: (handle: DocHandle | null) => void;
  mount?: EditorMount;
}) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [state, setState] = useState<SyncState>("connecting");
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
    setConnection({ document, provider });
    return () => {
      provider.destroy();
      document.destroy();
      setConnection(null);
    };
  }, [docId]);

  if (state === "refused") return <EmptyState overline="Docs" title="This doc isn't here any more." />;

  return (
    <div className={mount?.scroll === "column" ? "flex flex-col" : "flex min-h-0 flex-1 flex-col"}>
      {/* Typing still works while it's away: the edits wait, and go when the connection is back. */}
      {state === "away" && (
        <AppFrameInset>
          <p role="status" className="shrink-0 type-meta text-muted-foreground pb-2">
            Reconnecting // edits sync when it's back
          </p>
        </AppFrameInset>
      )}
      {connection && state !== "connecting" ? (
        <Editor key={`${docId}:${viewer}`} connection={connection} viewer={viewer} dark={dark} comments={comments} onHandle={onHandle} mount={mount} />
      ) : (
        <DocOpening />
      )}
    </div>
  );
}
