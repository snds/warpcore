import type { ReactNode } from "react";
import { IconButton, Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle, Tabs, TabsList, TabsTrigger, type ContextPanelTab } from "@unicron/ui";
import { PANEL_LABEL, useContextControls } from "./panel-state";
import type { PanelHead } from "./context-panel/slots";
import type { ContextTab } from "./context-panel/state";

export type PanelContent = {
  tabs: ContextPanelTab[];
  value: ContextTab;
  body: ReactNode;
  /** A quiet word after the tab's name: how many files, or which repo. */
  detail?: string;
  /** What the tab shows now, once it has gone into one thing of its own. */
  head: PanelHead | null;
  toolbar: ReactNode;
  foot: ReactNode;
};

function PanelTabs({ tabs, value }: Pick<PanelContent, "tabs" | "value">) {
  const { setTab } = useContextControls();
  return (
    <Tabs value={value} onValueChange={(next) => setTab(next as ContextTab)}>
      <TabsList aria-label={PANEL_LABEL} size="fill">
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value}>
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** The panel on a fold: its tabs, then the chosen one's body. */
export function ContextBody({ tabs, value, body, head, toolbar, foot }: PanelContent) {
  return (
    <div className="flex flex-col gap-4">
      {head ? <Back head={head} /> : <PanelTabs tabs={tabs} value={value} />}
      {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
      <div role="region" aria-label={tabs.find((it) => it.value === value)?.label}>
        {body}
      </div>
      {foot && <div className="flex flex-wrap items-center gap-2 pt-3 rule-t">{foot}</div>}
    </div>
  );
}

const Back = ({ head }: { head: PanelHead }) => (
  <div className="flex min-w-0 items-center gap-2">
    <IconButton icon="arrow--left" label="Back" onClick={head.onBack} />
    <h2 className="min-w-0 truncate type-ui-emphasis">{head.title}</h2>
  </div>
);

/** The panel where there's no room for it beside the chat: the whole screen on a phone and a short screen, a sheet from the side at medium width. */
export function ContextSheet({ open, onOpenChange, covers, tabs, value, body, detail, head, toolbar, foot }: { open: boolean; onOpenChange: (open: boolean) => void; covers: boolean } & PanelContent) {
  const under = head ? head.detail : detail;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={covers ? "bottom" : "right"} size="md" height={covers ? "full" : undefined} data-context-sheet="">
        <SheetHeader>
          <div className="flex min-w-0 items-center gap-2">
            {head && <IconButton icon="arrow--left" label="Back" onClick={head.onBack} />}
            <div className="min-w-0">
              <SheetTitle>{head ? head.title : tabs.find((it) => it.value === value)?.label}</SheetTitle>
              {under && <SheetDescription>{under}</SheetDescription>}
            </div>
          </div>
        </SheetHeader>
        {!head && (
          <div className="px-4">
            <PanelTabs tabs={tabs} value={value} />
          </div>
        )}
        {toolbar && <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-2 rule-b">{toolbar}</div>}
        <SheetBody>{body}</SheetBody>
        {foot && <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-3 rule-t">{foot}</div>}
      </SheetContent>
    </Sheet>
  );
}
