import { lazy, Suspense } from "react";
import { FloatButton, IconButton, Popover, PopoverContent, PopoverTrigger } from "@unicron/ui";
import { NOTIFICATIONS_PATH } from "../chat/route";
import { loadAgain } from "../shell/load-again";
import { navigate } from "../shell/navigation";
import { bellMark, SEVERITY, useTray } from "./tray-state";

// The list, its menus and its actions load when it's first opened.
const TrayPanel = lazy(() => loadAgain(() => import("./tray")).then((m) => ({ default: m.TrayPanel })));

const LABEL = "Notifications";

/**
 * The bell: beside Settings at the sidebar's foot, or at the title row's start while the sidebar is hidden or down to icons. A coloured mark,
 * never a number; its name says how many are new.
 */
export function Bell({ side = "top" }: { side?: "top" | "bottom" }) {
  const { items, open, setOpen } = useTray();
  const mark = open ? null : bellMark(items);
  return (
    <Popover open={open} onOpenChange={(next) => setOpen(next)}>
      <PopoverTrigger
        render={<IconButton icon="notification" label={LABEL} size="icon-sm" data-bell="" indicator={mark ? { kind: "unread", said: mark.said, severity: SEVERITY[mark.tone] } : undefined} />}
      />
      <PopoverContent side={side} align="start" width="wide" bleed aria-label={LABEL}>
        <Suspense fallback={null}>
          <TrayPanel onLeave={() => setOpen(false)} />
        </Suspense>
      </PopoverContent>
    </Popover>
  );
}

/** The phone's bell, on Home's head beside New chat. The tray is a screen of its own there. */
export function PhoneBell() {
  const { items } = useTray();
  const mark = bellMark(items);
  return (
    <FloatButton
      size="l"
      icon="notification"
      label={LABEL}
      data-bell=""
      mark={mark ? { square: true, severity: SEVERITY[mark.tone], label: mark.said } : undefined}
      onClick={() => navigate(NOTIFICATIONS_PATH)}
    />
  );
}
