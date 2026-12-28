import { FIND_INTEGRATIONS, INTEGRATION_UPDATES } from "../../chat/route";
import { FindPage } from "./find";
import { IntegrationsList } from "./list";
import { IntegrationPage } from "./page";
import { UpdatesPage } from "./updates";

/** Settings › Integrations, loaded when it's first opened: the list as a section, or the page its address names. */
export default function Integrations({ item }: { item: string | null }) {
  if (!item) return <IntegrationsList />;
  if (item === FIND_INTEGRATIONS) return <FindPage />;
  if (item === INTEGRATION_UPDATES) return <UpdatesPage />;
  return <IntegrationPage key={item} id={item} />;
}
