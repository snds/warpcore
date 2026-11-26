import { useId, type ReactNode } from "react";
import { FilterChip, FilterChipGroup, Sheet, SheetBody, SheetContent, SheetHeader, SheetOverline, SheetTitle, useViewport, type ContextPanelTab } from "@unicron/ui";
import { meta } from "../shell/format";
import { useConversation } from "./conversation-state";
import { useContextControls } from "./panel-state";
import { UNTITLED_CHAT } from "./title";
import type { ContextTab } from "./context-panel/state";

/** The panel's name, everywhere it shows: beside the chat, as a sheet, on a fold. */
export const CONTEXT_LABEL = "Context";

/** Each tab's title at the head of the sheet (chat workspace M2 and M4). */
const SHEET_TITLE: Record<ContextTab, string> = { threads: "Threads", overview: "Context", tasks: "Tasks", artifacts: "Artifacts", envs: "Environment", files: "Files" };

/**
 * Outside the beside panel (a sheet, a fold) the tabs are Filter Chips choosing one of four. The
 * chips beside the chat are Unicron's tab strip, which only `ContextPanel` draws.
 */
function TabChips({ tabs }: { tabs: ContextPanelTab[] }) {
  const panel = useContextControls();
  return (
    <FilterChipGroup label="Context tabs" value={panel.tab} onValueChange={(value) => panel.setTab(value as ContextTab)}>
      {tabs.map((tab) => (
        <FilterChip key={tab.value} value={tab.value} count={tab.count}>
          {tab.label}
        </FilterChip>
      ))}
    </FilterChipGroup>
  );
}

/** The chips, then the chosen tab's body: the same four bodies as the panel beside the chat. */
export function ContextBody({ tabs, body }: { tabs: ContextPanelTab[]; body: ReactNode }) {
  const { tab } = useContextControls();
  const label = tabs.find((t) => t.value === tab)?.label ?? tab;
  return (
    <div className="flex flex-col gap-4">
      <TabChips tabs={tabs} />
      <div role="region" aria-label={label}>
        {body}
      </div>
    </div>
  );
}

/**
 * The context sheet (Warpcore U-09; chat workspace M2 and M4): the chat's context where there's no
 * room beside it. On a phone it rises from the bottom to its content's height, on a short screen over the whole screen; at
 * medium width it is a side sheet. Its head says whose context it is (`OPAQUE login · context`) and
 * which tab shows; the four chips switch the body. The Envs body stands where M4 draws its sheet,
 * with what the server knows and no machine list.
 */
export function ContextSheet({ open, onOpenChange, covers, tabs, body }: { open: boolean; onOpenChange: (open: boolean) => void; covers: boolean; tabs: ContextPanelTab[]; body: ReactNode }) {
  const { session } = useConversation();
  const { tab } = useContextControls();
  // On a phone it rises to its content, over a scrim with the chat above it (chat workspace M2, M4), and its
  // body scrolls past the sheet's cap; on a short screen there is no room for that, so it takes the screen.
  const { short } = useViewport();
  // Named by its overline and title together: "OPAQUE login // context, Tasks".
  const overlineId = useId();
  const titleId = useId();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={covers ? "bottom" : "right"} size="md" height={covers && short ? "full" : undefined} aria-labelledby={`${overlineId} ${titleId}`} data-context-sheet="">
        <SheetHeader>
          <SheetOverline id={overlineId}>{meta(session ? (session.title ?? UNTITLED_CHAT) : null, CONTEXT_LABEL.toLowerCase())}</SheetOverline>
          <SheetTitle id={titleId}>{SHEET_TITLE[tab]}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <ContextBody tabs={tabs} body={body} />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
