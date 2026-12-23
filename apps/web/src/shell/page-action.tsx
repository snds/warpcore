import { Button, FloatButton, Icon, type IconName } from "@unicron/ui";

/**
 * A page's own action (New chat, New project). On a phone it is the round icon button on the title's
 * row, the size of the photo and every other floating control beside it (Sean, 2026-12-22). On a desktop it stands in the title row (AppFramePageHead `bar`) as a labelled rounded button,
 * since every action should look like a button and say what it does (page review, 2026-11-28).
 */
export function PageAction({ phone, icon, label, onClick, primary = false }: { phone: boolean; icon: IconName; label: string; onClick: () => void; primary?: boolean }) {
  if (phone) return <FloatButton size="l" icon={icon} label={label} onClick={onClick} />;
  return (
    <Button size="sm" variant={primary ? "default" : "secondary"} onClick={onClick}>
      <Icon name={icon} size="sm" />
      {label}
    </Button>
  );
}
