import { useEffect, useState, type ReactNode } from "react";
import { AskRow, Badge, Button, Icon, IconTile, ListRow, Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, Skeleton, useAppFrame, type IconName } from "@unicron/ui";
import { type ChangeCombined, type Combined, combineRequest, COMBINE_WORDS, type LeftOutLine, skillTitle, type TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { useConversation } from "../chat/conversation-state";
import { settingsPath } from "../chat/route";
import { StreamingText } from "../chat/streaming-text";
import { TOOL_ICONS } from "../chat/tool-kinds";
import { counted } from "../shell/format";
import { navigate } from "../shell/navigation";
import { RowChevron } from "../shell/row-group";
import { combineApi } from "./combined";
import { wordsFor } from "./task-block";

/**
 * Two skills made into one (canvas approved 2026-12-31, SEA-198): what came out, what each original lost, and a way to
 * put any of it back before it's used. After, a way back from all of it.
 */

/** Lines named for each skill before it says how many more. */
const FIRST = 5;
const WHY: Record<LeftOutLine["kind"], IconName> = { same: "checkmark--double", chosen: "user", other: "document" };
const skillIcon = <Icon name={TOOL_ICONS.skill} tone="muted" />;
type Original = Combined["originals"][number];
type Move = (change: ChangeCombined) => void;

function why(line: LeftOutLine): ReactNode {
  return (
    <span className="inline-flex items-center gap-1">
      <Icon name={line.back ? "checkmark" : line.why ? WHY[line.kind] : "warning--alt"} size="sm" />
      {line.back ? "Back in the skill" : (line.why ?? "No reason given")}
    </span>
  );
}

function Lines({ original, lines = original.left, busy, onMove }: { original: Original; lines?: readonly LeftOutLine[]; busy: boolean; onMove: Move }) {
  return lines.map((line) => {
    const does = line.back ? "Leave out" : line.swaps ? "Switch" : "Put back";
    return (
      <ListRow
        key={line.text}
        role="listitem"
        size="compact"
        title={<span className="whitespace-normal wrap-anywhere">{line.text}</span>}
        detail={why(line)}
        action={
          <Button variant="ghost" size="sm" disabled={busy} aria-label={`${does}: ${line.text}`} onClick={() => onMove({ skill: original.name, text: line.text, back: !line.back })}>
            {does}
          </Button>
        }
      />
    );
  });
}

const lost = (it: Original) => it.left.filter((line) => !line.back).length;

function LeftOut({ original, busy, onMove }: { original: Original; busy: boolean; onMove: Move }) {
  const [all, setAll] = useState(false);
  const more = original.left.length - FIRST;
  return (
    <section aria-label={`Left out of ${skillTitle(original.name)}`} className="flex min-w-0 flex-col overflow-hidden rounded-md rule-box">
      <div className="flex items-center gap-2 px-3 py-2 rule-b">
        {skillIcon}
        <h4 className="min-w-0 flex-1 type-ui-emphasis wrap-anywhere">{`Left out of ${skillTitle(original.name)}`}</h4>
        <span className="type-meta text-text-secondary tabular-nums">{lost(original)}</span>
      </div>
      <div role="list" aria-label="Lines">
        <Lines original={original} lines={all ? original.left : original.left.slice(0, FIRST)} busy={busy} onMove={onMove} />
        {!all && more > 0 && <ListRow role="listitem" size="compact" title={counted(more, "more line")} onClick={() => setAll(true)} action={<RowChevron />} />}
      </div>
    </section>
  );
}

/** On the work card, while it waits for approval. */
export function CombineResult({ combined, busy, onRead, onMove }: { task: TaskView; combined: Combined; busy: boolean; onRead: () => void; onMove: Move }) {
  const { phone } = useAppFrame();
  const [open, setOpen] = useState<string | null>(null);
  const shown = combined.originals.find((it) => it.name === open);
  const short = combined.originals.filter((it) => it.left.length > 0);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <IconTile icon={TOOL_ICONS.skill} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="type-ui-emphasis wrap-anywhere">{skillTitle(combined.name)}</span>
          <span className="type-caption text-text-secondary">{`${counted(combined.kept, "rule")} kept`}</span>
        </span>
        <Button variant="ghost" size="sm" onClick={onRead}>
          Read it
        </Button>
      </div>
      {phone ? (
        short.length > 0 && (
          <div role="list" aria-label="Left out" className="flex flex-col overflow-hidden rounded-md rule-box">
            {short.map((it) => (
              <ListRow key={it.name} role="listitem" size="compact" leading={skillIcon} title={skillTitle(it.name)} meta={`${lost(it)} left out`} metaStyle="plain" onClick={() => setOpen(it.name)} action={<RowChevron />} />
            ))}
          </div>
        )
      ) : (
        short.map((it) => <LeftOut key={it.name} original={it} busy={busy} onMove={onMove} />)
      )}
      <Sheet open={shown !== undefined} onOpenChange={(next) => !next && setOpen(null)}>
        <SheetContent side="bottom">
          <SheetHeader>
            <SheetTitle>{shown ? `Left out of ${skillTitle(shown.name)}` : ""}</SheetTitle>
          </SheetHeader>
          <SheetBody>
            <div role="list" aria-label="Lines" className="-mx-3">
              {shown && <Lines original={shown} busy={busy} onMove={onMove} />}
            </div>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}

const frame = "flex min-w-0 flex-col rounded-lg bg-surface-raised rule-box";
const bare = (text: string) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\s*/, "");

/** Once it's in use, or undone. */
export function CombineDone({ task, combined, onChange }: { task: TaskView; combined: Combined | null; onChange: (task: TaskView) => void }) {
  const { answer } = useConversation();
  const { phone } = useAppFrame();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [seen, setSeen] = useState<Original | null>(null);
  const [text, setText] = useState<string | null | undefined>(undefined);
  const path = seen?.path;
  useEffect(() => {
    if (!path) return;
    let current = true;
    setText(undefined);
    api.taskFile(task.id, path).then(
      (it) => current && setText(it),
      () => current && setText(null),
    );
    return () => {
      current = false;
    };
  }, [path, task.id]);
  const run = (what: () => Promise<unknown> | void) => {
    setBusy(true);
    setProblem(null);
    void Promise.resolve(what())
      .catch((err: unknown) => setProblem(wordsFor(err)))
      .finally(() => setBusy(false));
  };
  const away = combined?.originals.filter((it) => it.away) ?? [];
  const titleOf = (it: Original) => (it.name === combined?.name ? `${skillTitle(it.name)}, before` : skillTitle(it.name));
  return (
    <div data-work-card={task.id} data-state={task.undone ? "undone" : "used"} className="flex min-w-0 flex-col gap-2">
      <section aria-label={task.title} className={frame}>
        <div className="flex min-w-0 items-center gap-3 py-2 ps-4 pe-2">
          <span className={`flex ${task.undone ? "text-text-secondary" : "text-success-foreground"}`}>
            <Icon name={task.undone ? "undo" : "checkmark--filled"} />
          </span>
          <p role="status" className="min-w-0 flex-1 type-ui wrap-anywhere">
            {task.undone ? (
              (task.combines?.length ?? 2) > 2 ? "The skills are back as they were" : "Both skills are back as they were"
            ) : (
              <>
                <strong className="type-ui-emphasis">{skillTitle(combined!.name)}</strong>
                {combined!.originals.length > 2 ? " now does all their jobs" : " now does both jobs"}
              </>
            )}
          </p>
          {task.undone ? (
            <Button variant="ghost" size="sm" loading={busy} onClick={() => run(() => answer(combineRequest(COMBINE_WORDS, task.combines ?? [])))}>
              Combine again
            </Button>
          ) : (
            <Button variant="ghost" size="sm" loading={busy} onClick={() => run(() => combineApi.undo(task.id).then(onChange))}>
              Undo
            </Button>
          )}
        </div>
      </section>
      {problem && (
        <p role="alert" className="type-caption text-critical-text">
          {problem}
        </p>
      )}
      {!task.undone && away.length > 0 && !phone && (
        <section aria-label="Put away" className={`${frame} overflow-hidden`}>
          <h4 className="px-3 py-2 type-ui-emphasis rule-b">Put away</h4>
          <div role="list" aria-label="Put away">
            {away.map((it) => (
              <ListRow
                key={it.name}
                role="listitem"
                size="compact"
                leading={skillIcon}
                title={titleOf(it)}
                detail="Agents don't use it now"
                action={
                  <Button variant="ghost" size="sm" aria-label={`See it: ${titleOf(it)}`} onClick={() => setSeen(it)}>
                    See it
                  </Button>
                }
              />
            ))}
          </div>
        </section>
      )}
      <Sheet open={seen !== null} onOpenChange={(next) => !next && setSeen(null)}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{seen ? titleOf(seen) : ""}</SheetTitle>
          </SheetHeader>
          <SheetBody>{text === undefined ? <Skeleton variant="row" /> : text === null ? <p role="alert">That file couldn't be read</p> : <StreamingText text={bare(text)} />}</SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** The new skill to read, each line with where it came from. */
export function CombinedSkill({ combined }: { combined: Combined }) {
  const tag = (line: Combined["lines"][number]) => (line.chosen ? "You chose" : line.from.length === combined.originals.length && line.from.length > 1 ? (line.from.length === 2 ? "Both" : "All") : line.from.map(skillTitle).join(", "));
  return (
    <article aria-label={skillTitle(combined.name)} className="flex flex-col gap-3 p-4">
      {combined.lines.map((line, at) =>
        line.heading ? (
          <h3 key={at} className="pt-2 type-ui-emphasis wrap-anywhere">
            {line.text}
          </h3>
        ) : (
          <div key={at} className="flex items-start gap-3">
            <p className="min-w-0 flex-1 type-ui wrap-anywhere">{line.text}</p>
            {tag(line) && <Badge tone="neutral">{tag(line)}</Badge>}
          </div>
        ),
      )}
    </article>
  );
}

/** Over the message box: with no workspace here, a combined skill has nowhere to be saved. */
export function NoWorkspace() {
  const [closed, setClosed] = useState(false);
  if (closed) return null;
  const connect = "Connect workspace";
  return (
    <div className="mb-3 min-w-0 overflow-hidden rounded-lg rule-box">
      <AskRow
        question="Skills are saved in your workspace, and it isn't connected"
        choices={[{ label: connect, recommended: true }, { label: "Show it here only" }]}
        onChoose={(label) => (label === connect ? navigate(settingsPath("connectors")) : setClosed(true))}
      />
    </div>
  );
}
