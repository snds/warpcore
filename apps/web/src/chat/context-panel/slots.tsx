import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** What a sheet's head says while a tab shows one thing of its own, and the way back from it. */
export type PanelHead = { title: string; detail?: string; onBack: () => void };

/**
 * The panel's fixed parts, for the tab inside it to fill: a row above its scrolling body and one below it. The same tab
 * then works beside the chat, over the whole page, and in a sheet.
 */
export type PanelSlots = {
  /** `beside`: the panel. `full`: the panel with the conversation's room too. `sheet`: from the side. `phone`: the whole screen. */
  form: "beside" | "full" | "sheet" | "phone";
  toolbar: HTMLElement | null;
  foot: HTMLElement | null;
  setHead: (head: PanelHead | null) => void;
  /** A part draws itself only while a tab fills it. */
  want: (part: "toolbar" | "foot", on: boolean) => void;
};
const SlotsContext = createContext<PanelSlots>({ form: "beside", toolbar: null, foot: null, setHead: () => {}, want: () => {} });
export const PanelSlotsProvider = SlotsContext.Provider;
export const usePanelSlots = () => useContext(SlotsContext);

function InPart({ part, children }: { part: "toolbar" | "foot"; children: ReactNode }) {
  const slots = usePanelSlots();
  const { want } = slots;
  useLayoutEffect(() => {
    want(part, true);
    return () => want(part, false);
  }, [part, want]);
  const at = slots[part];
  return at && createPortal(children, at);
}
export const AboveBody = ({ children }: { children: ReactNode }) => <InPart part="toolbar">{children}</InPart>;
export const BelowBody = ({ children }: { children: ReactNode }) => <InPart part="foot">{children}</InPart>;

/** For what draws the panel: the parts to put above and below the body, each null until a tab fills it, and the head a tab gave it. */
export function usePanelParts(form: PanelSlots["form"]) {
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const [head, setHead] = useState<PanelHead | null>(null);
  const [wanted, setWanted] = useState({ toolbar: 0, foot: 0 });
  const want = useCallback((part: "toolbar" | "foot", on: boolean) => setWanted((was) => ({ ...was, [part]: was[part] + (on ? 1 : -1) })), []);
  const slots = useMemo<PanelSlots>(() => ({ form, toolbar, foot, setHead, want }), [foot, form, toolbar, want]);
  return {
    slots,
    head,
    toolbar: wanted.toolbar > 0 ? <div ref={setToolbar} className="contents" /> : null,
    foot: wanted.foot > 0 ? <div ref={setFoot} className="contents" /> : null,
  };
}

/** Names the sheet after what the tab shows now, until it shows its list again. */
export function usePanelHead(head: PanelHead | null) {
  const { setHead } = usePanelSlots();
  const { title, detail, onBack } = head ?? {};
  useEffect(() => {
    setHead(title && onBack ? { title, detail, onBack } : null);
    return () => setHead(null);
  }, [detail, onBack, setHead, title]);
}
