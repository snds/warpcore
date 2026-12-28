import { Chip, ChipAction, Icon, Popover, PopoverContent, PopoverTrigger } from "@unicron/ui";
import type { WorkspaceContextView } from "@warpcore/contracts";

export const ICON = { attached: "document", none: "search", locked: "locked", unreachable: "cloud--offline" } as const;
/**
 * T2.8: a state and what to do, never a reason or the provider's name (the brain may be Warpcore's own workspace,
 * Synapse, or the person's own system). Shown when the chip is opened.
 */
export const WHY = {
  none: "Nothing in the workspace fits. Edit the task to pick again.",
  locked: "Workspace locked. Unlock it, then edit the task to pick again.",
  unreachable: "Workspace unavailable. Edit the task to pick again once it's back.",
} as const;

/** About how many tokens, in a few characters: 840, 12k. */
export const tokenCount = (n: number) => (n < 1000 ? String(n) : `${Math.round(n / 1000)}k`);

/** The file's name, for the list: the last part of its path, which the title holds in full. */
export const fileName = (path: string) => path.split("/").filter(Boolean).at(-1) ?? path;

/** w6-01: the workspace context a task carries, as a chip that opens to what's in it. Nothing without Synapse. */
export function ContextChip({ context }: { context: WorkspaceContextView | null }) {
  if (!context) return null;
  const attached = context.state === "attached";
  const files = context.files.length;
  const label = attached
    ? `Workspace context: ${files} ${files === 1 ? "file" : "files"}, about ${tokenCount(context.tokens)} tokens. Show what's in it`
    : `No workspace context. ${WHY[context.state as keyof typeof WHY]}`;

  return (
    <Popover>
      <Chip variant="outline">
        <PopoverTrigger
          render={
            <ChipAction aria-label={label} data-context={context.state}>
              <Icon name={ICON[context.state]} />
              {attached && <span className="tabular-nums">{files}</span>}
            </ChipAction>
          }
        />
      </Chip>
      <PopoverContent align="start">
        <div className="flex max-w-80 flex-col gap-3 type-ui">
          {attached ? (
            <>
              <p className="flex items-center gap-2 type-ui-emphasis">
                <Icon name={ICON.attached} />
                <span className="min-w-0 flex-1">Workspace context</span>
                <span className="type-caption text-muted-foreground tabular-nums">~{tokenCount(context.tokens)} tokens</span>
              </p>
              {context.skills.length > 0 && (
                <ul aria-label="Skills" className="flex flex-wrap gap-1">
                  {context.skills.map((skill) => (
                    <li key={skill}>
                      <Chip variant="secondary">{skill}</Chip>
                    </li>
                  ))}
                </ul>
              )}
              <ul aria-label="Files" className="flex flex-col gap-1">
                {context.files.map((file) => (
                  <li key={file.path} className="flex items-center gap-2" title={file.path}>
                    <span className="inline-flex text-muted-foreground">
                      <Icon name="document" />
                    </span>
                    <span aria-hidden className="min-w-0 flex-1 truncate type-ui">
                      {fileName(file.path)}
                    </span>
                    <span className="sr-only">{file.path},</span>
                    <span className="type-caption text-muted-foreground tabular-nums">
                      {tokenCount(file.tokens)}
                      <span className="sr-only"> tokens</span>
                    </span>
                  </li>
                ))}
              </ul>
              {context.left.length > 0 && (
                <p className="type-caption text-muted-foreground" title={context.left.join("\n")}>
                  {context.left.length} more didn't fit
                </p>
              )}
            </>
          ) : (
            <p className="flex items-start gap-2">
              <span className="inline-flex text-muted-foreground">
                <Icon name={ICON[context.state]} />
              </span>
              <span className="min-w-0 flex-1">{WHY[context.state as keyof typeof WHY]}</span>
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
