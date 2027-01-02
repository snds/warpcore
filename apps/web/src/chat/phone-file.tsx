import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { EmptyState, IconButton } from "@unicron/ui";
import { ThreadMadeProvider } from "../projects/made-here";
import { DetailChrome } from "../shell/detail-chrome";
import { besideKey } from "./beside";
import { GONE, Loading, useShown } from "./beside-pane";
import { useConversation } from "./conversation-state";
import { useFileSteps } from "./file-steps";
import { pushedScreens, type Beside } from "./route";
import { UNTITLED_CHAT } from "./title";

type FileProps = { sessionId: string; beside: Beside; /** Its chat's name. */ chat: string; onClose: () => void };

/**
 * A file on a phone: it covers its chat, whose name is under its own (navigation canvas, A project to a thread and back;
 * Sean, 2027-01-01). The arrows at the foot go through what the thread made. The X is the chat, where it was left.
 */
export function PhoneFile({ sessionId, beside, onClose }: Omit<FileProps, "chat">) {
  const { session } = useConversation();
  const cover = <Cover sessionId={sessionId} beside={beside} chat={session?.title?.trim() || UNTITLED_CHAT} onClose={onClose} />;
  return session?.projectId ? <ThreadMadeProvider thread={session}>{cover}</ThreadMadeProvider> : cover;
}

function Cover(props: FileProps) {
  const { sessionId, beside, onClose } = props;
  const region = useRef<HTMLDivElement>(null);
  const steps = useFileSteps(sessionId, beside);
  // Opened from a card or a row, which is gone from view: reading goes on from here.
  useEffect(() => {
    if (pushedScreens() > 0) region.current?.focus({ preventScroll: true });
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Only from inside it: a menu or a dialog it opened has its own Escape.
    if (event.key !== "Escape" || event.defaultPrevented || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    event.preventDefault();
    onClose();
  };
  return (
    <div ref={region} tabIndex={-1} onKeyDown={onKeyDown} className="relative flex min-h-0 min-w-0 flex-1 flex-col outline-none">
      <File key={besideKey(beside)} {...props} known={steps.known?.title} arrows={steps.count > 1} />
      {steps.count > 1 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center pb-(--app-frame-below)">
          <div role="group" aria-label="Files" className="pointer-events-auto flex items-center gap-2 rounded-full surface-frost">
            <IconButton icon="chevron--left" size="icon-lg" label="Previous file" disabled={!steps.before} onClick={steps.before ?? undefined} />
            <span className="type-ui text-text-body">{steps.place}</span>
            <IconButton icon="chevron--right" size="icon-lg" label="Next file" disabled={!steps.after} onClick={steps.after ?? undefined} />
          </div>
        </div>
      )}
    </div>
  );
}

function File({ sessionId, beside, chat, onClose, known, arrows }: FileProps & { /** Its name, before it has loaded. */ known?: string; /** They stand over its end. */ arrows: boolean }) {
  const [actionsAt, setActionsAt] = useState<HTMLElement | null>(null);
  const shown = useShown(sessionId, beside, "cover", actionsAt, onClose);
  const ready = shown.state === "ready" ? shown : null;
  // A doc keeps its own margins.
  const sides = beside.kind === "note" || beside.kind === "canvas" ? "" : "px-4";
  const title = ready?.title ?? known ?? (shown.state === "ready" ? "" : shown.word);
  return (
    <section role="complementary" aria-label={title} data-beside={beside.kind} data-form="cover" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <DetailChrome
        titleAs="h1"
        title={
          <span className="flex min-w-0 flex-col">
            <span className="truncate">{title}</span>
            <span className="truncate type-caption text-text-secondary">{chat}</span>
          </span>
        }
        leading={<IconButton icon="close" size="icon-lg" label="Close" onClick={onClose} />}
        actions={
          <>
            {ready?.large?.actions}
            <span ref={setActionsAt} className="contents" />
          </>
        }
      />
      <div className={`flex min-h-0 flex-1 flex-col overflow-y-auto fade-y pt-2 [--c-artifact-min-height:100%] ${arrows ? "pb-24" : "pb-6"}`}>
        {ready ? (
          <>
            {ready.under && <div className="px-4 pb-4">{ready.under}</div>}
            <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${sides}`}>{ready.body}</div>
          </>
        ) : (
          <div className="px-4">
            {shown.state === "gone" ? (
              <EmptyState title={GONE} actionLabel="Close" onAction={onClose} />
            ) : shown.state === "failed" ? (
              <EmptyState tone="critical" title="This couldn't be loaded" actionLabel="Try again" onAction={shown.again} />
            ) : (
              <Loading label="Opening" />
            )}
          </div>
        )}
      </div>
    </section>
  );
}
