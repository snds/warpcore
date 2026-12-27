import { Badge, ListRow, TruncatedText, useAppFrame } from "@unicron/ui";
import { STATE_LETTER, type ChangedFile } from "../../tasks/changed-files";

/** N, E, D, or R: new, edited, deleted, renamed. */
export function StateLetter({ state }: { state: ChangedFile["state"] }) {
  const [letter, word] = STATE_LETTER[state];
  return (
    <Badge title={word} tone={state === "deleted" ? "critical" : undefined}>
      {letter}
      <span className="sr-only">{word.slice(1)}</span>
    </Badge>
  );
}

/** A file's own name, then its folder, quieter. */
export function FileName({ path, leftOut = false }: { path: string; leftOut?: boolean }) {
  const cut = path.lastIndexOf("/");
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <span className={`max-w-full shrink-0 truncate ${leftOut ? "text-text-secondary line-through" : ""}`}>{path.slice(cut + 1)}</span>
      {cut > 0 && <span className="min-w-0 truncate type-caption text-text-secondary">{path.slice(0, cut)}</span>}
    </span>
  );
}

export function FileCounts({ file }: { file: Pick<ChangedFile, "additions" | "deletions"> }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 type-meta tabular-nums">
      {!!file.additions && <span>{`+${file.additions}`}</span>}
      {!!file.deletions && <span className="text-critical-text">{`−${file.deletions}`}</span>}
    </span>
  );
}

/** A changed file as a row that opens it. */
export function FileLine({ file, name, onClick, after }: { file: ChangedFile; name: string; onClick: () => void; after?: React.ReactNode }) {
  const { phone } = useAppFrame();
  return (
    <ListRow
      role="listitem"
      size={phone ? "compact" : "default"}
      data-path={file.path}
      leading={<StateLetter state={file.state} />}
      title={
        <TruncatedText cut="middle" tabIndex={-1}>
          {name}
        </TruncatedText>
      }
      onClick={onClick}
      action={
        <span className="pointer-events-none flex items-center gap-2">
          <FileCounts file={file} />
          {after}
        </span>
      }
    />
  );
}
