import type { ReactNode } from "react";
import { AdaptiveDialog, FieldRow, FieldRowValue, Kbd, KbdGroup, SectionHeader } from "@unicron/ui";
import { modKey } from "./keys";

/** A key press: one key, or keys held together ("mod" is Cmd on a Mac, Ctrl elsewhere). */
type Press = string[];
type Row = { keys: Press[]; does: string; where?: string };

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Everywhere",
    rows: [
      { keys: [["/"]], does: "Search" },
      { keys: [["mod", "K"]], does: "Commands and search" },
      { keys: [["mod", ","]], does: "Settings" },
      { keys: [["mod", "\\"]], does: "Show or hide the sidebar" },
      { keys: [["?"]], does: "This list" },
      { keys: [["Esc"]], does: "Close the top layer" },
      { keys: [["Menu"], ["Shift", "F10"]], does: "A row's menu" },
    ],
  },
  {
    title: "Chat",
    rows: [
      { keys: [["mod", "."]], does: "Show or hide the panel" },
      { keys: [["Enter"]], does: "Send" },
      { keys: [["Shift", "Enter"]], does: "New line" },
    ],
  },
  {
    title: "Tasks",
    rows: [
      { keys: [["Y"]], does: "Allow once" },
      { keys: [["N"]], does: "Deny" },
      { keys: [["3"]], does: "Always allow" },
      { keys: [["mod", "Enter"]], does: "Plan" },
    ],
  },
  {
    title: "Library",
    rows: [
      { keys: [["/"]], where: "in a doc", does: "Block menu" },
      { keys: [["mod", "Enter"]], does: "Send a comment" },
    ],
  },
];

/** The key shortcuts are held with: ⌘ on a Mac, named "Command" for a screen reader, as Mac apps show it; Ctrl elsewhere (Warpcore 5). */
function ModKey({ mod }: { mod: "Cmd" | "Ctrl" }) {
  if (mod === "Ctrl") return <>Ctrl</>;
  return (
    <>
      <span aria-hidden="true">⌘</span>
      <span className="sr-only">Command</span>
    </>
  );
}

/** The keys of one row, each in its own key cap: "Cmd K", or "Menu or Shift F10". */
function keysOf(row: Row, mod: "Cmd" | "Ctrl"): ReactNode {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {row.keys.map((press, at) => (
        <span key={press.join("+")} className="inline-flex items-center gap-1">
          {at > 0 && <span>or</span>}
          <KbdGroup>
            {press.map((key) => (
              <Kbd key={key}>{key === "mod" ? <ModKey mod={mod} /> : key}</Kbd>
            ))}
          </KbdGroup>
        </span>
      ))}
      {row.where && <span>{row.where}</span>}
    </span>
  );
}

/**
 * Every keyboard shortcut the app has, by where it works. Opened by `?` outside a field, and from
 * the command menu. It shows Ctrl on Windows and Linux, ⌘ on a Mac. Two columns where there's room.
 */
export function KeysList({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const mod = modKey();
  return (
    <AdaptiveDialog open={open} onOpenChange={onOpenChange} size="form" overline="Keys" title="Keyboard shortcuts">
      <div className="grid grid-cols-2 gap-x-6 gap-y-6">
        {GROUPS.map((group) => (
          <section key={group.title} aria-label={group.title} className="flex min-w-0 flex-col">
            <SectionHeader title={group.title} level={3} />
            {group.rows.map((row, at) => (
              <FieldRow key={`${row.does}`} label={keysOf(row, mod)} rule={at === 0 ? "none" : "top"}>
                {/* A few plain words: they wrap, where a path or an address would be cut in the middle. */}
                <FieldRowValue truncate="wrap">{row.does}</FieldRowValue>
              </FieldRow>
            ))}
          </section>
        ))}
      </div>
    </AdaptiveDialog>
  );
}
