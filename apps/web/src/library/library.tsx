import { useEffect, useState } from "react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Icon, InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, Item, ItemContent, ItemDescription, ItemGroup, ItemMain, ItemTitle, ToggleGroup, ToggleGroupItem } from "@unicron/ui";
import { searchWords, type DocKind, type LibraryItem } from "@warpcore/contracts";
import { api } from "../chat/api";
import { ago, Highlighted } from "../chat/list-row";
import { UNTITLED } from "../chat/title";
import { useConversationPanel } from "../shell/list-panel";

/** Long enough that typing a word asks once, short enough to feel like it's keeping up. */
const SEARCH_DELAY_MS = 200;
type Kind = "all" | DocKind;

const KIND_LABEL: Record<DocKind, string> = { canvas: "Canvas", note: "Note" };

function Row({ item, query, onOpen }: { item: LibraryItem; query: string; onOpen: () => void }) {
  return (
    <div role="listitem">
      <Item size="xs">
        <ItemMain onClick={onOpen}>
          <div className="min-w-0 flex-1">
            <ItemContent>
              <ItemTitle>
                <span className="line-clamp-1 wrap-anywhere">{item.title}</span>
              </ItemTitle>
              <ItemDescription>
                {KIND_LABEL[item.kind]} · {item.sessionTitle ?? UNTITLED} · {ago(item.updatedAt)}
              </ItemDescription>
              {item.snippet && (
                <ItemDescription>
                  <Highlighted text={item.snippet} query={query} />
                </ItemDescription>
              )}
            </ItemContent>
          </div>
        </ItemMain>
      </Item>
    </div>
  );
}

/**
 * Everything conversations have made, for finding it again. It owns nothing: opening an item goes to
 * its conversation, with the item open in the panel.
 */
export function Library() {
  const { showDoc } = useConversationPanel();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  const searching = query.trim().length > 0;
  const searchable = searchWords(query).length > 0;

  useEffect(() => {
    if (searching && !searchable) {
      setItems([]);
      setFailed(false);
      return;
    }
    let current = true;
    const timer = setTimeout(
      () => {
        api.library({ q: searching ? query.trim() : undefined, kind: kind === "all" ? undefined : kind }).then(
          (found) => {
            if (!current) return;
            setItems(found);
            setFailed(false);
          },
          () => {
            if (current) setFailed(true);
          },
        );
      },
      searching ? SEARCH_DELAY_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [kind, query, searchable, searching]);

  return (
    <section aria-label="Library" className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface-slot">
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 p-3">
        <h2 className="shrink-0 text-lg font-semibold tracking-tight">Library</h2>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="min-w-48 flex-1">
            <InputGroup>
              <InputGroupAddon>
                <Icon name="search" />
              </InputGroupAddon>
              <InputGroupInput role="searchbox" enterKeyHint="search" aria-label="Search the library" placeholder="Search titles and what's written" maxLength={200} value={query} onChange={(e) => setQuery(e.target.value)} />
              {query && (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setQuery("")}>
                    <Icon name="close" />
                  </InputGroupButton>
                </InputGroupAddon>
              )}
            </InputGroup>
          </div>
          <ToggleGroup
            aria-label="Show"
            value={[kind]}
            onValueChange={(next: unknown[]) => {
              if (next[0] === "all" || next[0] === "canvas" || next[0] === "note") setKind(next[0]);
            }}
          >
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="canvas">Canvases</ToggleGroupItem>
            <ToggleGroupItem value="note">Notes</ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {failed ? (
            <p role="alert" className="py-4 text-center text-sm text-destructive">
              The library couldn't be loaded. Check your connection and try again.
            </p>
          ) : items === null ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Loading.</p>
          ) : items.length > 0 ? (
            <ItemGroup>
              {items.map((item) => (
                <Row key={item.id} item={item} query={query} onOpen={() => showDoc(item.sessionId, item.id)} />
              ))}
            </ItemGroup>
          ) : searching || kind !== "all" ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Nothing matches that.</p>
          ) : (
            <Empty className="flex-1">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Icon name="library_books" />
                </EmptyMedia>
                <EmptyTitle>Nothing here yet</EmptyTitle>
                <EmptyDescription>Canvases and notes from your conversations will appear here. Start one from a conversation's panel.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </div>
    </section>
  );
}
