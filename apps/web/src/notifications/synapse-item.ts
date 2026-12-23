import { WORKSPACE_PATH } from "../chat/route";
import { navigate } from "../shell/navigation";
import type { TrayItem } from "./tray-state";

/** Synapse's upkeep: where an item goes that has no link of its own. */
const SYNAPSE_UPKEEP = "sy-app://health?show=upkeep";

/** Opens one of Synapse's items: in Synapse on a computer, on the Workspace page on a phone, which can't open it. */
export function openSynapseItem(item: TrayItem, { phone }: { phone: boolean }): void {
  if (phone) navigate(WORKSPACE_PATH);
  else if (item.action?.kind === "synapse") window.location.assign(item.action.link ?? SYNAPSE_UPKEEP);
}
