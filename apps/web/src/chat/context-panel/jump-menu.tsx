import { useState } from "react";
import { AdaptivePopover, Badge, Button, Command, CommandGroup, CommandInput, CommandItem, CommandList, Icon, SegmentedToggle, SegmentedToggleItem } from "@unicron/ui";
import { isGenerated, type ChangedFile } from "../../tasks/changed-files";
import { FileCounts, FileName, StateLetter } from "./file-bits";

export type FileOrder = "size" | "folder";

/** The way to any file in a long list of changes: found by name, by how much changed, or by folder. */
export function JumpMenu({ files, leftOut, current, order, onOrder, onPick }: { files: readonly ChangedFile[]; leftOut: ReadonlySet<string>; current: ChangedFile | null; order: FileOrder; onOrder: (order: FileOrder) => void; onPick: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const found = files.filter((it) => it.path.toLowerCase().includes(words));
  const [own, made] = [found.filter((it) => !isGenerated(it.path)), found.filter((it) => isGenerated(it.path))];
  const row = (file: ChangedFile) => (
    <CommandItem
      key={file.path}
      value={file.path}
      aria-current={file === current ? "true" : undefined}
      onSelect={() => {
        setOpen(false);
        setQuery("");
        onPick(file.path);
      }}
    >
      <StateLetter state={file.state} />
      <FileName path={file.path} leftOut={leftOut.has(file.path)} />
      {leftOut.has(file.path) && <Badge>Left out</Badge>}
      <FileCounts file={file} />
    </CommandItem>
  );
  return (
    <AdaptivePopover
      open={open}
      onOpenChange={setOpen}
      title="Files"
      side="bottom"
      align="start"
      trigger={
        <Button variant="secondary" size="sm" aria-label={`Go to a file. ${current ? `Now at ${current.path}` : "All files"}`}>
          <Icon name="list" data-icon="inline-start" />
          <span className="max-w-40 truncate">{current ? current.path.split("/").at(-1) : "All files"}</span>
          <Icon name="chevron--down" data-icon="inline-end" />
        </Button>
      }
    >
      <Command label="Find a file" shouldFilter={false}>
        <CommandInput autoFocus placeholder="Find a file" autoCapitalize="off" spellCheck={false} value={query} onValueChange={setQuery} />
        <SegmentedToggle size="sm" aria-label="Order" value={order} onValueChange={(next) => onOrder(next as FileOrder)}>
          <SegmentedToggleItem value="size">Most changed</SegmentedToggleItem>
          <SegmentedToggleItem value="folder">By folder</SegmentedToggleItem>
        </SegmentedToggle>
        <CommandList>
          {own.length > 0 && <CommandGroup>{own.map(row)}</CommandGroup>}
          {made.length > 0 && <CommandGroup heading="Made by tools">{made.map(row)}</CommandGroup>}
          {found.length === 0 && (
            <p role="status" className="px-3 py-2 type-caption text-muted-foreground">
              No file by that name
            </p>
          )}
        </CommandList>
      </Command>
    </AdaptivePopover>
  );
}
