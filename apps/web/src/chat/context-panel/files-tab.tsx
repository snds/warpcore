import { useState, type ReactNode } from "react";
import { Badge, Button, Collapsible, CollapsibleContent, CollapsibleTrigger, EmptyState, ListRow, SectionHeader, Skeleton, TruncatedText } from "@unicron/ui";
import type { FileChange, TaskView } from "@warpcore/contracts";
import { openBeside } from "../../shell/navigation";
import { taskReviewPath } from "../route";
import { changedByTask, readByTask } from "./state";

/** `~2k` for 2,400 tokens; under a thousand, the number itself. */
export function tokensWord(tokens: number): string {
  if (tokens < 1000) return `~${tokens}`;
  return `~${Math.round(tokens / 1000)}k`;
}

const CHANGE_WORD: Record<FileChange["change"], string> = { added: "Added", modified: "Modified", deleted: "Deleted", renamed: "Renamed" };

/** Why a task carries no workspace context, in one line (U-09). */
const NO_CONTEXT: Record<string, string> = {
  none: "Nothing in your workspace matched this task.",
  locked: "Synapse is locked. Unlock it, then edit the task to pick again.",
  unreachable: "Synapse didn't answer, so this task runs without workspace context.",
};

/** A file as the Review screen draws one: its path, cut in the middle when long, and a status word. */
function FileRow({ path, status, onOpen, href }: { path: string; status: string; onOpen?: () => void; href?: string }) {
  return (
    <ListRow
      role="listitem"
      data-path={path}
      size="compact"
      metaStyle="plain"
      title={<TruncatedText cut="middle">{path}</TruncatedText>}
      status={status}
      href={href}
      onClick={
        onOpen
          ? (event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              onOpen();
            }
          : undefined
      }
    />
  );
}

/** One task's group: its title as an overline, then what follows. */
function TaskGroup({ task, children }: { task: TaskView; children: ReactNode }) {
  return (
    <div data-task={task.id} className="flex flex-col gap-2">
      <p className="type-overline text-text-label">{task.title}</p>
      {children}
    </div>
  );
}

function ReadGroup({ task }: { task: TaskView }) {
  const [open, setOpen] = useState(false);
  const context = task.context;
  if (!context) return null;
  if (context.state !== "attached") {
    return (
      <TaskGroup task={task}>
        <p className="type-caption text-text-secondary">{NO_CONTEXT[context.state]}</p>
      </TaskGroup>
    );
  }
  return (
    <TaskGroup task={task}>
      {context.skills.length > 0 && (
        <ul aria-label="Skills" className="flex flex-wrap gap-1">
          {context.skills.map((skill) => (
            <li key={skill}>
              <Badge>{skill}</Badge>
            </li>
          ))}
        </ul>
      )}
      <div role="list" aria-label={`Read by ${task.title}`} className="flex flex-col">
        {context.files.map((file) => (
          <FileRow key={file.path} path={file.path} status={tokensWord(file.tokens)} />
        ))}
      </div>
      {context.left.length > 0 && (
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>{`${context.left.length} more didn't fit`}</CollapsibleTrigger>
          <CollapsibleContent>
            <ul aria-label="Didn't fit" className="flex flex-col gap-1 pt-2">
              {context.left.map((path) => (
                <li key={path} className="type-code-inline text-text-secondary">
                  <TruncatedText cut="middle">{path}</TruncatedText>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </TaskGroup>
  );
}

function ChangedGroup({ task, files }: { task: TaskView; files: FileChange[] }) {
  return (
    <TaskGroup task={task}>
      <div role="list" aria-label={`Changed by ${task.title}`} className="flex flex-col">
        {files.map((file) => (
          // Its task's diff, beside the chat; until the pane exists, the task's review screen.
          <FileRow key={file.path} path={file.path} status={CHANGE_WORD[file.change]} href={taskReviewPath(task.id)} onOpen={() => openBeside("diff", task.id)} />
        ))}
      </div>
    </TaskGroup>
  );
}

/**
 * The panel's Files tab (Warpcore U-09): the files this chat's tasks read from the workspace, and
 * the files they changed. Nothing here is the chat's own: the server keeps no files for a chat.
 */
export function FilesTab({ tasks, diffs }: { tasks: TaskView[] | null; diffs: Readonly<Record<string, string | null>> }) {
  if (tasks === null) {
    return (
      <div role="group" aria-busy="true" aria-label="Loading files" className="flex flex-col gap-5">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  }
  // Oldest first, so a chat's story reads down the tab.
  const ordered = [...tasks].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const read = ordered.filter((task) => task.context !== null);
  const readCount = new Set(read.flatMap((task) => readByTask(task).map((f) => f.path))).size;
  const changed = ordered.map((task) => ({ task, files: changedByTask(task, diffs) }));
  const changing = changed.filter((c) => c.files === null || c.files.length > 0);
  const changedCount = new Set(changing.flatMap((c) => (c.files ?? []).map((f) => f.path))).size;
  const stillComing = changing.some((c) => c.files === null);

  if (read.length === 0 && changing.length === 0) {
    return <EmptyState overline="Files // 000" title="No files yet." body="Files appear when a task reads your workspace or changes a repo." />;
  }

  return (
    <div data-tab="files" className="flex flex-col gap-6">
      {read.length > 0 && (
        <section aria-label="Read by tasks" className="flex flex-col gap-4">
          <SectionHeader title="Read by tasks" count={readCount} level={3} />
          {read.map((task) => (
            <ReadGroup key={task.id} task={task} />
          ))}
        </section>
      )}
      {changing.length > 0 && (
        <section aria-label="Changed by tasks" aria-busy={stillComing || undefined} className="flex flex-col gap-4">
          <SectionHeader title="Changed by tasks" count={stillComing ? "…" : changedCount} level={3} />
          {changing.map(({ task, files }) =>
            files === null ? (
              <TaskGroup key={task.id} task={task}>
                <Skeleton variant="row" />
              </TaskGroup>
            ) : (
              <ChangedGroup key={task.id} task={task} files={files} />
            ),
          )}
        </section>
      )}
    </div>
  );
}
