import { Fragment } from "react";
import { ResizableHandle, ResizablePane, ResizablePanes, useResizablePanesLayout } from "@unicron/ui";
import { SLOT_LABEL, SLOT_MIN_SIZE, type Slot } from "../layout/layout";
import { SlotPanel } from "./slot-panel";

/**
 * Two or more slots with a draggable line between them. Each set of slots remembers its own sizes,
 * so the laptop's pair and the ultrawide's three don't overwrite each other.
 */
export function SlotPanes({ slots, withGrip }: { slots: Slot[]; withGrip: boolean }) {
  const { defaultLayout, onLayoutChanged } = useResizablePanesLayout({ id: "warpcore.slots", panelIds: [...slots] });

  return (
    <ResizablePanes defaultLayout={defaultLayout} onLayoutChanged={onLayoutChanged}>
      {slots.map((slot, i) => (
        <Fragment key={slot}>
          {i > 0 && (
            <ResizableHandle label={`Resize ${SLOT_LABEL[slots[i - 1]!]} and ${SLOT_LABEL[slot]}`} withGrip={withGrip} />
          )}
          <ResizablePane id={slot} minSize={SLOT_MIN_SIZE}>
            <SlotPanel slot={slot} />
          </ResizablePane>
        </Fragment>
      ))}
    </ResizablePanes>
  );
}
