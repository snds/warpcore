import { useEffect, useState } from "react";
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Icon, SectionHeader, ToggleGroup, ToggleGroupItem, useAppFrame } from "@unicron/ui";
import type { DocKind, LibraryItem } from "@warpcore/contracts";
import { api } from "../chat/api";
import { docPath } from "../chat/route";
import { useOpenCreate } from "../shell/create";
import { DocRow } from "./doc-row";

type Kind = "all" | DocKind;

const KINDS: { kind: DocKind; heading: string }[] = [
  { kind: "canvas", heading: "Canvases" },
  { kind: "note", heading: "Notes" },
];

/**
 * Everything conversations have made, for finding it again. Opening an item goes to its own address,
 * `/docs/<id>?chat=<conversation>`. Finding a doc by its words is Search's job (its Docs chip).
 */
export function DocsList() {
  const [kind, setKind] = useState<Kind>("all");
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const openCreate = useOpenCreate();
  const { layout } = useAppFrame();
  const phone = layout === "phone" || layout === "rail";

  /** No docs at all: the empty state, with New doc as its one action. */
  const nothingYet = !failed && items?.length === 0 && kind === "all";

  useEffect(() => {
    let current = true;
    api.library({ kind: kind === "all" ? undefined : kind }).then(
      (found) => {
        if (!current) return;
        setItems(found);
        setFailed(false);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [kind]);

  return (
    <section aria-label="Docs" className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface-slot">
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 p-3">
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Docs</h2>
          {/* A phone has no top bar, and its own create button comes with the phone chrome. Until then the form opens from here, unless the empty list below already offers it. */}
          {phone && !nothingYet && (
            <Button variant="outline" size="sm" onClick={() => openCreate("doc")}>
              <Icon name="add" data-icon="inline-start" />
              New doc
            </Button>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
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
              Docs couldn't be loaded. Check your connection and try again.
            </p>
          ) : items === null ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Loading.</p>
          ) : items.length > 0 ? (
            // By kind, each with its count, since a row no longer says which it is.
            KINDS.map(({ kind: of, heading }) => {
              const mine = items.filter((item) => item.kind === of);
              if (mine.length === 0) return null;
              return (
                <section key={of} aria-label={heading} className="flex flex-col">
                  <SectionHeader title={heading} count={mine.length} level={3} />
                  <div role="list" aria-label={heading}>
                    {mine.map((item) => (
                      <DocRow key={item.id} doc={item} href={docPath(item.id, item.sessionId)} />
                    ))}
                  </div>
                </section>
              );
            })
          ) : kind !== "all" ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Nothing matches that.</p>
          ) : (
            <Empty className="flex-1">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Icon name="document" />
                </EmptyMedia>
                <EmptyTitle>Nothing here yet</EmptyTitle>
                <EmptyDescription>Canvases are shared with models. Notes are yours.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="secondary" onClick={() => openCreate("doc")}>
                  New doc
                </Button>
              </EmptyContent>
            </Empty>
          )}
        </div>
      </div>
    </section>
  );
}
