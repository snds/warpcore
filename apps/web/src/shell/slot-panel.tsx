import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Icon } from "@unicron/ui";
import { SLOT_LABEL, type Slot } from "../layout/layout";

const ICON = { conversation: "forum", canvas: "article", tasks: "task_alt" } as const;

/** What each slot will hold, and the milestone that brings it. Honest placeholders for W0. */
const ARRIVES: Record<Slot, string> = {
  conversation: "Chat with any model through your task aliases. Arrives in W1.",
  canvas: "Live docs, artifacts and diagrams you and agents edit together. Arrives in W2.",
  tasks: "Agent jobs with their files, diffs and terminal output. Arrives in W4.",
};

export function SlotPanel({ slot }: { slot: Slot }) {
  return (
    <section
      aria-label={SLOT_LABEL[slot]}
      data-slot={slot}
      className="flex min-w-0 flex-1 flex-col border-[var(--c-slot-border)] bg-surface-slot not-last:border-r"
    >
      <h2 className="sr-only">{SLOT_LABEL[slot]}</h2>
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon name={ICON[slot]} />
          </EmptyMedia>
          <EmptyTitle>{SLOT_LABEL[slot]}</EmptyTitle>
          <EmptyDescription>{ARRIVES[slot]}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </section>
  );
}
