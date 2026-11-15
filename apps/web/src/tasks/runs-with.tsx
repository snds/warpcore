import { AdaptivePopover, Badge, FieldRow, FieldRowAction, FieldRowValue, SectionHeader } from "@unicron/ui";
import type { TaskView, WorkspaceContextView } from "@warpcore/contracts";
import { aliasLabel } from "../chat/auto-alias";
import { count, meta } from "../shell/format";
import { fileName, tokenCount, WHY } from "./context-chip";

/*
 * The Runs with row (Warpcore U-15), which takes over from the context chip on a task's screen. A
 * file of its own so the task's screen loads it, not every chat: the chip stays in the plan card.
 */

/** A cap as money: `$2.00`. */
export const capWords = (usd: number) => `$${usd.toFixed(2)}`;

const filesWords = (n: number) => `${count(n)} ${n === 1 ? "file" : "files"}`;
/** What a context holds, in a line: `02 files // 3k tokens`. */
const holds = (context: WorkspaceContextView) => meta(filesWords(context.files.length), `${tokenCount(context.tokens)} tokens`);
const NOT_ATTACHED = { none: "None", locked: "Synapse locked", unreachable: "No answer" } as const;

/** What's in a task's workspace context, in its own layer: skills, files with their tokens, and what didn't fit. */
function ContextShow({ context }: { context: WorkspaceContextView }) {
  return (
    <AdaptivePopover title="Workspace context" overline={holds(context)} trigger={<FieldRowAction aria-label="Show workspace context">Show</FieldRowAction>}>
      <div className="flex max-w-80 flex-col gap-3">
        {context.skills.length > 0 && (
          <ul aria-label="Skills" className="flex flex-wrap gap-2">
            {context.skills.map((skill) => (
              <li key={skill}>
                <Badge tone="neutral">{skill}</Badge>
              </li>
            ))}
          </ul>
        )}
        <ul aria-label="Files" className="flex flex-col gap-1">
          {context.files.map((file) => (
            <li key={file.path} className="flex items-baseline gap-2 type-meta" title={file.path}>
              <span aria-hidden className="min-w-0 flex-1 truncate">
                {fileName(file.path)}
              </span>
              <span className="sr-only">{file.path},</span>
              <span className="text-muted-foreground">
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
      </div>
    </AdaptivePopover>
  );
}

/**
 * "Runs with" (Warpcore U-15): what a task runs with, shut to one line (`Coding // $2.00 cap // 02
 * files`) and open to the alias, the cap and the workspace context (w6-01), which Show opens. The
 * context row is absent when the server has no Synapse link. `asked` adds the instructions, for a
 * running task whose screen doesn't show them otherwise.
 */
export function RunsWith({ task, asked = false, defaultOpen = false, inset = false }: { task: Pick<TaskView, "alias" | "spendCapUsd" | "context" | "instructions">; asked?: boolean; defaultOpen?: boolean; /** A phone's full-bleed column: 16 in at each side. */ inset?: boolean }) {
  const context = task.context;
  const summary = meta(aliasLabel(task.alias), `${capWords(task.spendCapUsd)} cap`, context?.state === "attached" ? filesWords(context.files.length) : null);
  return (
    <SectionHeader collapsible title="Runs with" summary={summary} defaultOpen={defaultOpen} level={3} inset={inset}>
      <div data-runs-with className="flex flex-col">
        {asked && (
          <FieldRow inset={inset} label="Asked" size="stacked">
            <FieldRowValue truncate="wrap">{task.instructions}</FieldRowValue>
          </FieldRow>
        )}
        <FieldRow inset={inset} label="Alias">{aliasLabel(task.alias)}</FieldRow>
        <FieldRow inset={inset} label="Cap">{capWords(task.spendCapUsd)}</FieldRow>
        {context &&
          (context.state === "attached" ? (
            <FieldRow inset={inset} label="Context" action={<ContextShow context={context} />}>
              {/* A short fact: it wraps rather than lose its token count to a middle cut. */}
              <FieldRowValue truncate="wrap">{holds(context)}</FieldRowValue>
            </FieldRow>
          ) : (
            <FieldRow inset={inset} label="Context" description={WHY[context.state]}>
              {NOT_ATTACHED[context.state]}
            </FieldRow>
          ))}
      </div>
    </SectionHeader>
  );
}
