import type { IconName } from "@unicron/ui";
import { expertOf, type ExpertId } from "@warpcore/contracts";

const ICONS: Record<ExpertId, IconName> = { design: "pen", front_end: "screen", back_end: "data--base", checker: "task", general: "asterisk" };

/** The expert in charge of a chat, with its icon. Null for nobody, and for one this version doesn't know. */
export function expertIn(id: string | null | undefined) {
  const expert = expertOf(id);
  return expert && { ...expert, icon: ICONS[expert.id] };
}
export const iconOf = (id: ExpertId): IconName => ICONS[id];
