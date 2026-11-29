import { useEffect, useState } from "react";
import { AdaptiveDialog, FilterChip, FilterChipGroup, Skeleton } from "@unicron/ui";
import { StreamingText } from "../chat/streaming-text";

/** G22: the help pages in docs/help, read only when Help opens. */
const SOURCES = import.meta.glob<string>("../../../../docs/help/*.md", { query: "?raw", import: "default" });

/** The pages, in the order someone new would read them. */
export const HELP_PAGES: { id: string; label: string }[] = [
  { id: "chat-workspace", label: "Chats" },
  { id: "tasks", label: "Tasks" },
  { id: "providers", label: "Providers" },
  { id: "download-sources", label: "Download sources" },
  { id: "about", label: "About" },
];

const loaderFor = (id: string) => Object.entries(SOURCES).find(([path]) => path.endsWith(`/${id}.md`))?.[1];

/**
 * Help (audit G22): the how-to pages, in a sheet on a phone and a dialog elsewhere, one page at a
 * time. The interface carries what's needed to act; how to use it lives here.
 */
export function HelpPages({ open, onOpenChange, page: start = "chat-workspace" }: { open: boolean; onOpenChange: (open: boolean) => void; page?: string }) {
  const [page, setPage] = useState(start);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setText(null);
    setFailed(false);
    const load = loaderFor(page);
    if (!load) return setFailed(true);
    load().then(
      (body) => live && setText(body),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [open, page]);

  return (
    <AdaptiveDialog open={open} onOpenChange={onOpenChange} size="form" title="Help">
      <div className="flex flex-col gap-5">
        <FilterChipGroup type="single" label="Help page" value={page} onValueChange={(v) => v && setPage(v)}>
          {HELP_PAGES.map((p) => (
            <FilterChip key={p.id} value={p.id}>
              {p.label}
            </FilterChip>
          ))}
        </FilterChipGroup>
        <article aria-label={HELP_PAGES.find((p) => p.id === page)?.label} aria-busy={text === null && !failed ? true : undefined} data-help-page={page}>
          {failed ? (
            <p role="alert" className="type-body text-critical-text">
              This page couldn't be loaded. Check your connection and try again.
            </p>
          ) : text === null ? (
            <div className="flex flex-col gap-3">
              <Skeleton variant="row" />
              <Skeleton variant="row" />
            </div>
          ) : (
            <StreamingText text={text} />
          )}
        </article>
      </div>
    </AdaptiveDialog>
  );
}
