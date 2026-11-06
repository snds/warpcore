import { useEffect, useState } from "react";
import { withCollaboration } from "@blocknote/core/yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";
import "@blocknote/shadcn/style.css";
import {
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

/** What another device's cursor is coloured. It comes from a token, read off the page, as Yjs needs a plain colour. */
const cursorColor = () => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "currentColor";

type Connection = { document: Y.Doc; provider: HocuspocusProvider };

function Editor({ connection, viewer, dark }: { connection: Connection; viewer: string; dark: boolean }) {
  const editor = useCreateBlockNote(
    withCollaboration({
      domAttributes: { editor: { "aria-label": "Canvas content" } },
      collaboration: {
        provider: connection.provider as never,
        fragment: connection.document.getXmlFragment("document-store"),
        user: { name: viewer, color: cursorColor() },
      },
    }),
  );
  return <BlockNoteView editor={editor} theme={dark ? "dark" : "light"} shadCNComponents={UNICRON_COMPONENTS} />;
}

/** One canvas, live. Loaded only when one opens, because the editor is by far the app's largest part. */
export default function CanvasEditor({ docId, viewer, dark }: { docId: string; viewer: string; dark: boolean }) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [state, setState] = useState<"connecting" | "live" | "away" | "refused">("connecting");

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

  if (state === "refused") return <p className="p-3 text-sm text-destructive">This canvas isn't here any more.</p>;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {state === "away" && (
        <p role="status" className="shrink-0 bg-muted px-3 py-1 text-xs text-muted-foreground">
          Reconnecting. Keep this open, and your edits will sync when it's back.
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto py-2">
        {connection && state !== "connecting" ? <Editor key={docId} connection={connection} viewer={viewer} dark={dark} /> : <p className="p-3 text-sm text-muted-foreground">Opening.</p>}
      </div>
    </div>
  );
}
