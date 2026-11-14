import { AppFrameColumn } from "@unicron/ui";
import { useAppStatus } from "../chat/conversation-state";
import { ShellNotices } from "../shell/notices";
import { SpendSettings } from "./spend-settings";

/**
 * Spend, as a page of its own: today against the cap, each alias, and the caps. The same parts the
 * Settings sheet held. The top bar's status is the way in, and it reads the same figure, so a
 * change to the caps here is asked for again there.
 */
export function SpendPage() {
  const { refreshSpend } = useAppStatus();
  return (
    <AppFrameColumn aria-label="Spend">
      <div className="mx-auto flex w-full max-w-(--c-app-frame-reading) flex-col gap-6 px-3 pb-6">
        <ShellNotices />
        <SpendSettings onSaved={refreshSpend} />
      </div>
    </AppFrameColumn>
  );
}
