import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger, FloatButton, Icon } from "@unicron/ui";
import { CREATE_LABEL, useOpenCreate, type CreateKind } from "./create";

/** How far up a finger must travel on a button before it counts as a swipe, not a tap. */
const SWIPE_UP = 24;

/**
 * A swipe up on a button: the finger travels up past `SWIPE_UP`, more up than sideways. The click
 * the lift makes is swallowed, so the swipe doesn't also tap. Spread onto the button.
 */
export function useSwipeUp(onSwipe: () => void) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const swiped = useRef(false);
  return {
    onPointerDown: (event: PointerEvent) => {
      start.current = event.isPrimary ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
      swiped.current = false;
    },
    onPointerMove: (event: PointerEvent) => {
      const s = start.current;
      if (!s || s.id !== event.pointerId || swiped.current) return;
      const up = s.y - event.clientY;
      if (up > SWIPE_UP && up > Math.abs(event.clientX - s.x)) {
        swiped.current = true;
        start.current = null;
        onSwipe();
      }
    },
    onPointerUp: () => {
      start.current = null;
    },
    onPointerCancel: () => {
      start.current = null;
    },
    onClickCapture: (event: MouseEvent) => {
      if (!swiped.current) return;
      swiped.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

/** The quick-create rows, in the order States 03 draws them. */
const ROWS: { kind: CreateKind; icon: "task" | "chat" | "document" }[] = [
  { kind: "task", icon: "task" },
  { kind: "chat", icon: "chat" },
  { kind: "doc", icon: "document" },
];

/**
 * The phone's create button (States 03, `51:6120`): a tap makes the section's thing (a chat, the
 * New doc form, the New task screen). Held, or swiped up, it opens quick create instead: a menu
 * over the menu scrim with New task, New chat and New doc, and the button turns into a primary
 * Close while it's open.
 *
 * Every gesture has a key: the button says `aria-haspopup="menu"`, Arrow Up opens the menu, and so
 * do Shift+F10 and the context-menu key (the float button's long-press keys since Unicron 1.1).
 */
export function QuickCreate({ kind }: { kind: CreateKind }) {
  const openCreate = useOpenCreate();
  const [open, setOpen] = useState(false);
  const swipe = useSwipeUp(() => setOpen(true));

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next, details) => {
        // A plain tap makes the thing; only a hold, a swipe or a key opens the menu. A tap while it's open closes it.
        if (next && details.reason === "trigger-press") return;
        setOpen(next);
      }}
    >
      <DropdownMenuTrigger
        render={
          <FloatButton
            size="l"
            kind="primary"
            icon={open ? "close" : "add"}
            label={open ? "Close quick create" : CREATE_LABEL[kind]}
            longPressLabel="Quick create"
            onLongPress={() => setOpen(true)}
            onClick={() => {
              if (!open) openCreate(kind);
            }}
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key !== "ArrowUp" || open) return;
              event.preventDefault();
              setOpen(true);
            }}
            {...swipe}
          />
        }
      />
      <DropdownMenuContent side="top" align="end" sideOffset={8} width="auto" scrim aria-label="Create" data-quick-create="">
        <DropdownMenuLabel>Create // long press</DropdownMenuLabel>
        {ROWS.map((row) => (
          <DropdownMenuItem key={row.kind} onClick={() => openCreate(row.kind)}>
            <Icon name={row.icon} />
            {CREATE_LABEL[row.kind]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
