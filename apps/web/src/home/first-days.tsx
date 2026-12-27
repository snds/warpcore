import { useAppFrame } from "@unicron/ui";
import { OnThisPhone } from "./on-this-phone";
import { phoneAnswered, setupAnswered } from "./setup-answered";
import { SetupList } from "./setup-list";
import { WorkspaceOffer } from "./workspace-offer";

/** What Home adds for the first days, loaded apart so Home stays light for everyone after them. */
export function FirstDays({ here }: { here: boolean }) {
  const { phone } = useAppFrame();
  if (here) return <WorkspaceOffer />;
  return (
    <>
      {/* A real phone: a narrow window on a computer has no Home Screen. */}
      {phone && !phoneAnswered() && window.matchMedia("(pointer: coarse)").matches && <OnThisPhone />}
      {setupAnswered() ? null : <SetupList />}
    </>
  );
}
