import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage, Button, Checkbox, EmptyState, IconButton, ListRow, SegmentedToggle, SegmentedToggleItem, Skeleton } from "@unicron/ui";
import type { Comment } from "@warpcore/contracts/session-requests";
import { rowTime } from "../../shell/format";
import { displayName, initialsOf, useProfile } from "../../shell/profile";
import { useViewer } from "../../shell/status";
import { useConversation } from "../conversation-state";
import { useContextControls } from "../panel-state";
import { howItWent, type Comments } from "./comments-state";
import { useChatTasks } from "./data";
import { AboveBody, BelowBody, usePanelHead, usePanelSlots } from "./slots";

type Which = "open" | "notes" | "resolved";
const IS: Record<Which, (it: Comment) => boolean> = { open: (it) => !it.resolved, notes: (it) => !it.resolved && !it.messageId, resolved: (it) => it.resolved };
const NONE: Record<Which, string> = { open: "No open comments", notes: "No notes", resolved: "Nothing resolved" };

export function Face() {
  const profile = useProfile();
  const name = displayName(profile, useViewer()) ?? "You";
  return (
    <Avatar size="sm" aria-label={name} role="img">
      {profile?.image && <AvatarImage src={profile.image} alt="" />}
      <AvatarFallback>{initialsOf(name)}</AvatarFallback>
    </Avatar>
  );
}

/** Every comment in the chat, newest first. Pressing one goes to its line; notes can be picked and sent together. */
export function CommentsList({ comments, canSend, onBack, onGo }: { comments: Comments; canSend: boolean; onBack: () => void; onGo: (comment: Comment) => void }) {
  const { messages } = useConversation();
  const { tasks } = useChatTasks();
  const { showChanges } = useContextControls();
  const { form } = usePanelSlots();
  const [which, setWhich] = useState<Which>("open");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);
  const named = form === "phone" || form === "sheet";
  usePanelHead(named ? { title: "Comments", onBack } : null);
  const all = comments.all ?? [];
  const shown = all.filter(IS[which]).reverse();
  const going = all.filter((it) => IS.notes(it) && picked.has(it.id));
  const pick = (id: string, on: boolean) =>
    setPicked((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const stateOf = (it: Comment) => {
    if (!it.messageId) return "Note";
    const { answer, working } = howItWent(it, messages, tasks?.find((task) => task.id === it.place.taskId));
    return working ? "Working on it" : answer ? "Replied" : "Sent";
  };
  return (
    <div data-tab="comments" className={`flex flex-col ${named ? "-mx-4" : ""}`}>
      <AboveBody>
        {!named && <IconButton icon="arrow--left" size="icon-sm" label="Back to changes" onClick={onBack} />}
        <SegmentedToggle size="sm" aria-label="Which comments" value={which} onValueChange={(next) => setWhich(next as Which)}>
          {(["open", "notes", "resolved"] as const).map((it) => (
            <SegmentedToggleItem key={it} value={it}>
              {`${{ open: "Open", notes: "Notes", resolved: "Resolved" }[it]} ${all.filter(IS[it]).length}`}
            </SegmentedToggleItem>
          ))}
        </SegmentedToggle>
      </AboveBody>
      {comments.all === null ? (
        comments.problem ? (
          <p role="alert" className="px-4 py-3 type-caption text-critical-text">
            {comments.problem}
          </p>
        ) : (
          <div role="status" aria-label="Loading comments" className="p-4">
            <Skeleton variant="row" />
          </div>
        )
      ) : shown.length === 0 ? (
        <EmptyState size="sm" icon="chat" title={NONE[which]} />
      ) : (
        <div role="list" aria-label="Comments" className="flex flex-col">
          {shown.map((it) => (
            <ListRow
              key={it.id}
              role="listitem"
              size="compact"
              metaStyle="plain"
              data-comment={it.id}
              leading={which === "notes" && canSend ? <Checkbox className="relative z-10" aria-label={`Pick ${it.body}`} checked={picked.has(it.id)} onCheckedChange={(on) => pick(it.id, on === true)} /> : <Face />}
              title={<span className="line-clamp-2 wrap-anywhere">{it.body}</span>}
              meta={`${stateOf(it)} · ${it.place.path.split("/").at(-1)}, line ${it.place.line}`}
              status={rowTime(it.createdAt)}
              onClick={() => {
                onGo(it);
                showChanges(it.place.taskId, it.place.path);
              }}
              action={<IconButton icon={it.resolved ? "undo" : "checkmark--outline"} size="icon-sm" label={it.resolved ? "Open again" : "Resolve"} onClick={() => void comments.change(it.id, { resolved: !it.resolved })} />}
            />
          ))}
        </div>
      )}
      {which === "notes" && going.length > 0 && canSend && (
        <BelowBody>
          <span className={form === "phone" ? "grid flex-1" : undefined}>
            <Button
              size={form === "phone" ? "default" : "sm"}
              loading={sending}
              onClick={() => {
                setSending(true);
                void comments
                  .send(going)
                  .then((sent) => sent && setPicked(new Set()))
                  .finally(() => setSending(false));
              }}
            >
              {`Send ${going.length} to agent`}
            </Button>
          </span>
        </BelowBody>
      )}
    </div>
  );
}
