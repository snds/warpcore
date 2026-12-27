import { AppFrameColumn, AppFrameInset, AppFramePageHead, Button, FloatButton, useAppFrame } from "@unicron/ui";
import { DetailChrome } from "../shell/detail-chrome";
import { goBack } from "../shell/navigation";
import { ShellNotices } from "../shell/notices";
import { TrayPanel } from "./tray";

/** The tray as a screen: where a phone's bell and a push open it. */
export function TrayPage() {
  const { phone } = useAppFrame();
  return (
    <AppFrameColumn aria-label="Notifications" list={!phone}>
      <ShellNotices />
      <AppFrameInset>
        <TrayPanel
          page
          head={({ markAll }) =>
            phone ? (
              <DetailChrome
                back={() => goBack("/")}
                title="Notifications"
                titleAs="h1"
                actions={markAll ? <FloatButton size="l" icon="checkmark--double" label="Mark all as read" onClick={markAll} /> : undefined}
              />
            ) : (
              <AppFramePageHead
                bar
                title="Notifications"
                actions={
                  markAll ? (
                    <Button size="sm" variant="secondary" onClick={markAll}>
                      Mark all as read
                    </Button>
                  ) : undefined
                }
              />
            )
          }
        />
      </AppFrameInset>
    </AppFrameColumn>
  );
}
