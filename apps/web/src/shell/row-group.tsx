import type { ReactNode } from "react";
import { Icon, SectionHeader } from "@unicron/ui";

/**
 * Rows in one rounded group, as the page review draws every list (2026-11-28, shared fix 2: rows sit in
 * rounded groups with no dividers). The same card Unicron's SettingsFrame landing draws, so Home, Board,
 * Chats and Projects match Settings. A Unicron candidate once a second app needs it.
 *
 * `title` is the overline above the card ("Needs you"); `action` sits on its row (Hide).
 */
export function RowGroup({ label, title, action, children, ...props }: { label: string; title?: string; action?: ReactNode; children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  return (
    <section aria-label={label} className="flex flex-col gap-1" {...props}>
      {title !== undefined && <SectionHeader title={title} level={2} action={action} />}
      <div role="list" aria-label={label} className="flex flex-col rounded-xl bg-surface-sunken py-1">
        {children}
      </div>
    </section>
  );
}

/** The row's way in on a phone, where rows open by a tap and carry no buttons (page review, phone frames). */
export function RowChevron() {
  // Drawn only: the row's own link takes the tap, through it.
  return (
    <span aria-hidden className="pointer-events-none flex items-center">
      <Icon name="chevron--right" tone="muted" />
    </span>
  );
}
