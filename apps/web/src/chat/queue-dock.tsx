import { Button, Icon, IconButton, ListRow } from "@unicron/ui";
import type { QueuedMessage } from "@warpcore/contracts";
import { useConversation } from "./conversation-state";

/** One line of a queued message: its words, cut to fit the row. */
const firstLine = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * pi-desktop's follow-up queue, docked above the composer: each message sent while a reply was being
 * written, in the order it will go. Send now puts one first, where the reply reads it at its next step;
 * Remove takes it out. Stop never clears it. Rows are Unicron List Rows, edge to edge in one box.
 */
export function QueueDock() {
  const { queue, removeQueued, sendQueuedNow } = useConversation();
  if (queue.length === 0) return null;
  return (
    <div role="list" aria-label={queue.length === 1 ? "1 message waiting" : `${queue.length} messages waiting`} data-queue-dock="" className="flex flex-col overflow-hidden rounded-lg rule-box">
      {queue.map((item) => (
        <QueueRow key={item.id} item={item} onRemove={() => void removeQueued(item.id)} onNow={() => void sendQueuedNow(item.id)} />
      ))}
    </div>
  );
}

function QueueRow({ item, onRemove, onNow }: { item: QueuedMessage; onRemove: () => void; onNow: () => void }) {
  return (
    <ListRow
      role="listitem"
      size="compact"
      metaStyle="plain"
      leading={<Icon name={item.steer ? "arrow--right" : "time"} />}
      title={firstLine(item.content)}
      meta={item.steer ? "Next" : "Queued"}
      action={
        <span className="flex items-center gap-1">
          {!item.steer && (
            <Button variant="ghost" size="sm" onClick={onNow}>
              Send now
            </Button>
          )}
          <IconButton icon="close" size="icon-sm" label="Remove" onClick={onRemove} />
        </span>
      }
    />
  );
}
