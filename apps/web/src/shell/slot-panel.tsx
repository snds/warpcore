import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Icon } from "@unicron/ui";
import { Conversation } from "../chat/conversation";
import { SLOT_LABEL, type Slot } from "../layout/layout";

const ICON = { canvas: "article", tasks: "task_alt" } as const;

/** What each slot will hold, and the milestone that brings it. */
const ARRIVES: Record<Exclude<Slot, "conversation">, string> = {
  canvas: "Live docs, artifacts and diagrams you and agents edit together. Arrives in W2.",
  tasks: "Agent jobs with their files, diffs and terminal output. Arrives in W4.",
};

export function SlotPanel({ slot }: { slot: Slot }) {
  return (
    <section
      aria-label={SLOT_LABEL[slot]}
      data-slot={slot}
      className="flex h-full min-w-0 flex-1 flex-col bg-surface-slot"
    >
      <h2 className="sr-only">{SLOT_LABEL[slot]}</h2>
      {slot === "conversation" ? (
        <Conversation />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Icon name={ICON[slot]} />
              </EmptyMedia>
              <EmptyTitle>{SLOT_LABEL[slot]}</EmptyTitle>
              <EmptyDescription>{ARRIVES[slot]}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      )}
    </section>
  );
}
