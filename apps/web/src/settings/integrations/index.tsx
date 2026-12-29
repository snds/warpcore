import { FIND_INTEGRATIONS, INTEGRATION_APPROVALS, INTEGRATION_SAFETY, INTEGRATION_UPDATES } from "../../chat/route";
import { ApprovalsPage } from "./approvals";
import { FindPage } from "./find";
import { IntegrationsList } from "./list";
import { IntegrationPage } from "./page";
import { SafetyPage } from "./safety";
import { UpdatesPage } from "./updates";

/** Settings › Integrations, loaded when it's first opened: the list as a section, or the page its address names. */
export default function Integrations({ item }: { item: string | null }) {
  if (!item) return <IntegrationsList />;
  if (item === FIND_INTEGRATIONS) return <FindPage />;
  if (item === INTEGRATION_APPROVALS) return <ApprovalsPage />;
  if (item === INTEGRATION_UPDATES) return <UpdatesPage />;
  if (item === INTEGRATION_SAFETY) return <SafetyPage />;
  return <IntegrationPage key={item} id={item} />;
}
