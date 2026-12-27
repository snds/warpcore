import { AdaptiveMenu, AdaptiveMenuItem } from "@unicron/ui";
import type { Message } from "@warpcore/contracts";
import { aliasLabel } from "./auto-alias";

/**
 * A message's menu as a sheet, from a long press on a phone (coverage canvas, decision 3): Reply, Copy, and
 * Edit on the person's last message. The same actions as the buttons under it, within the thumb's reach.
 */
export function MessageMenu({
  message,
  onClose,
  onReply,
  onEdit,
  onOpenAsDoc,
  onCopied,
}: {
  message: Message;
  onClose: () => void;
  onReply: (message: Message) => void;
  onEdit?: () => void;
  onOpenAsDoc?: () => void;
  onCopied: (ok: boolean) => void;
}) {
  const who = message.role === "user" ? "You" : message.alias ? aliasLabel(message.alias) : "Reply";
  const copy = () => {
    if (!navigator.clipboard?.writeText) return onCopied(false);
    navigator.clipboard.writeText(message.content).then(
      () => onCopied(true),
      () => onCopied(false),
    );
  };
  return (
    <AdaptiveMenu
      presentation="sheet"
      open
      onOpenChange={(open) => !open && onClose()}
      overline="Message"
      title={who}
      trigger={<button type="button" hidden tabIndex={-1} aria-hidden="true" />}
    >
      <AdaptiveMenuItem icon="reply" onSelect={() => onReply(message)}>
        Reply
      </AdaptiveMenuItem>
      <AdaptiveMenuItem icon="copy" onSelect={copy}>
        Copy
      </AdaptiveMenuItem>
      {onOpenAsDoc && (
        <AdaptiveMenuItem icon="document" onSelect={onOpenAsDoc}>
          Open as a doc
        </AdaptiveMenuItem>
      )}
      {onEdit && (
        <AdaptiveMenuItem icon="edit" onSelect={onEdit}>
          Edit
        </AdaptiveMenuItem>
      )}
    </AdaptiveMenu>
  );
}
