import { lazy, Suspense, useId, useRef, useState, type ReactNode } from "react";
import { Badge, Dialog, DialogContent, EmptyState, Icon, IconButton } from "@unicron/ui";
import { When } from "../../shell/when";
import { savePatch } from "../../tasks/changed-files";
import { besideKey } from "../beside";
import { GONE, Loading, useShown, type Shown } from "../beside-pane";
import { Conversation } from "../conversation";
import { useConversation } from "../conversation-state";
import { useFileSteps } from "../file-steps";
import { type Beside } from "../route";
import { useChanges, useChatTasks } from "./data";
import { PanelSlotsProvider, usePanelParts } from "./slots";
import "./file-layer.css";

const ChangesTab = lazy(() => import("./changes-tab").then((m) => ({ default: m.ChangesTab })));

const KIND: Record<Beside["kind"], string> = { page: "Page", canvas: "Canvas", note: "Note", diff: "Changes", task: "Work" };

const PANEL = '[data-slot="context-panel"] [data-thread-chat] ';
function cardOf(id: string, beside: Beside) {
  const key = besideKey(beside);
  const made = beside.kind === "page" ? `${id}:${beside.seq}.${beside.n}` : beside.id;
  for (const it of [`[data-made="${made}"]`, `[data-opens="${key}"] a`, "h2"]) {
    const found = document.querySelector<HTMLElement>(PANEL + it);
    if (found) return found;
  }
  return null;
}

/**
 * A thread's file, large over the window with the thread beside it (navigation canvas, A project to a thread and back;
 * Sean, 2027-01-01). The arrows go through what the thread made. The X and Escape step back to the thread.
 *
 * A stand-in for a Unicron gap: its dialog has no edge-to-edge form for two panes with heads of their own, so the
 * padding is taken off `full` with its own knobs (./file-layer.css).
 */
export function FileLayer({ id, beside, title, project, menu, onClose }: { id: string; beside: Beside; /** The thread's name, and its menu. */ title: string; /** Its project, where nothing behind this says so. */ project?: { name: string; href: string }; menu: ReactNode; onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const name = useId();
  const [alone, setAlone] = useState(false);
  const close = <IconButton icon="close" label="Close" onClick={onClose} />;
  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        // An Escape the editor took (its menu, a field in it) has its job already, and is left to finish it.
        if (details.event instanceof KeyboardEvent && details.event.defaultPrevented) {
          details.cancel();
          details.allowPropagation();
        } else onClose();
      }}
    >
      <DialogContent
        size="full"
        showCloseButton={false}
        initialFocus={heading}
        // Back to the card it was opened from, where that's still on screen; else the thread's own name.
        finalFocus={() => cardOf(id, beside) ?? true}
        aria-labelledby={name}
        data-file-layer={beside.kind}
      >
        {/* On the app's own ground, as the panel is: what a file adds is tinted against it. */}
        <div className="flex min-h-0 flex-1 bg-surface-ground">
          <File key={besideKey(beside)} id={id} beside={beside} name={name} heading={heading} onGone={onClose} tools={<>
            <IconButton icon={alone ? "open-panel--right" : "open-panel--filled--right"} label={alone ? "Show the thread" : "Hide the thread"} onClick={() => setAlone(!alone)} />
            {alone && close}
          </>} />
          {!alone && (
            <section aria-label={title} data-thread-chat={id} className="flex w-105 shrink-0 flex-col rule-l [--page-gutter:--spacing(2)] [--page-measure:var(--c-app-frame-reading)] [--page-top:--spacing(3)]">
              <div className="flex h-12 shrink-0 items-center gap-1 ps-4 pe-2 rule-b">
                {project && (
                  <>
                    {/* A Unicron gap: its path comes only inside its title row. */}
                    <a href={project.href} className="hit-area max-w-1/3 shrink-0 truncate rounded-sm type-ui text-text-secondary hover:text-text-body">
                      {project.name}
                    </a>
                    <span className="flex shrink-0 text-text-label">
                      <Icon name="chevron--right" size="sm" />
                    </span>
                  </>
                )}
                <h2 className="min-w-0 flex-1 truncate type-ui-emphasis text-text-body">{title}</h2>
                {menu}
                {close}
              </div>
              <div className="flex min-h-0 flex-1 flex-col pb-4">
                <Conversation />
              </div>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

type FileProps = { id: string; beside: Beside; /** The id of the line that names the dialog. */ name: string; heading: React.RefObject<HTMLHeadingElement | null>; onGone: () => void; tools: ReactNode };

function File(props: FileProps) {
  return props.beside.kind === "diff" ? <ChangesFile {...props} task={props.beside.id} /> : <ShownFile {...props} />;
}

function ShownFile(props: FileProps) {
  const { id, beside, onGone } = props;
  const [actionsAt, setActionsAt] = useState<HTMLElement | null>(null);
  const shown = useShown(id, beside, "large", actionsAt, onGone);
  const ready = shown.state === "ready" ? shown : null;
  return (
    <FileFrame {...props} shown={shown} actionsRef={setActionsAt}>
      {beside.kind === "page" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-auto [--c-artifact-min-height:100%]">
          {ready?.under && <div className="p-4">{ready.under}</div>}
          {ready?.body}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">{ready?.body}</div>
      )}
    </FileFrame>
  );
}

/** What the thread's work changed, as its panel shows it, with room for both sides. */
function ChangesFile(props: FileProps & { task: string }) {
  const { tasks, failed, reload } = useChatTasks();
  const task = tasks?.find((it) => it.id === props.task) ?? null;
  const changes = useChanges(task, true);
  const { slots, toolbar, foot } = usePanelParts("full");
  const shown: Shown = changes
    ? {
        state: "ready",
        overline: "",
        title: changes.task.title,
        body: null,
        large: { kind: KIND.diff, at: changes.task.updatedAt, actions: <IconButton icon="download" label="Download" disabled={!changes.diff} onClick={() => savePatch(changes.diff!, changes.task.title)} /> },
      }
    : tasks && !failed
      ? { state: "gone", word: KIND.diff }
      : failed
        ? { state: "failed", word: KIND.diff, again: reload }
        : { state: "loading", word: KIND.diff };
  return (
    <FileFrame {...props} shown={shown}>
      {changes && (
        <PanelSlotsProvider value={slots}>
          {toolbar && <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-2 rule-b">{toolbar}</div>}
          <div tabIndex={0} role="group" aria-label={KIND.diff} className="min-h-0 flex-1 overflow-y-auto outline-none">
            <Suspense fallback={null}>
              <ChangesTab key={changes.task.id} changes={changes} />
            </Suspense>
          </div>
          {foot && <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-3 rule-t">{foot}</div>}
        </PanelSlotsProvider>
      )}
    </FileFrame>
  );
}

/** One line over the file: what it is, where it comes among the thread's files, and what can be done with it. */
function FileFrame({ id, beside, name, heading, shown, actionsRef, onGone, tools, children }: FileProps & { shown: Shown; actionsRef?: (el: HTMLElement | null) => void; children: ReactNode }) {
  const steps = useFileSteps(id, beside);
  const { known } = steps;
  const ready = shown.state === "ready" ? shown : null;
  const time = ready?.large?.at ?? known?.at;
  return (
    <section aria-label="File" className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 ps-4 pe-2 rule-b">
        <Badge>{ready?.large?.kind ?? KIND[beside.kind]}</Badge>
        <h2 id={name} ref={heading} tabIndex={-1} className="truncate type-ui-emphasis outline-none">
          {ready?.title ?? known?.title ?? KIND[beside.kind]}
        </h2>
        {time && (
          <span className="shrink-0 type-caption text-text-secondary">
            <When at={time} />
          </span>
        )}
        <span className="ms-auto flex shrink-0 items-center gap-1">
          {steps.count > 1 && (
            <>
              <span className="pe-1 type-caption text-text-secondary">{steps.place}</span>
              <IconButton icon="chevron--left" label="Previous file" disabled={!steps.before} onClick={steps.before ?? undefined} />
              <IconButton icon="chevron--right" label="Next file" disabled={!steps.after} onClick={steps.after ?? undefined} />
            </>
          )}
          {ready?.large?.actions}
          <span ref={actionsRef} className="contents" />
          {tools}
        </span>
      </div>
      {shown.state === "ready" ? (
        children
      ) : (
        <div className="p-6">
          {shown.state === "gone" ? (
            <EmptyState title={GONE} actionLabel="Close" onAction={onGone} />
          ) : shown.state === "failed" ? (
            <EmptyState tone="critical" title="This couldn't be loaded" actionLabel="Try again" onAction={shown.again} />
          ) : (
            <Loading label="Opening" />
          )}
        </div>
      )}
    </section>
  );
}
