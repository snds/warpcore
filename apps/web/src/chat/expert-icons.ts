import type { IconName } from "@unicron/ui";
import { EXPERTS, expertOf, type ExpertId } from "@warpcore/contracts";
import type { OwnExpert } from "@warpcore/contracts/project-asks";
import { useOwnExperts } from "./own-experts";

const ICONS: Record<ExpertId, IconName> = { design: "pen", front_end: "screen", back_end: "data--base", checker: "task", general: "asterisk" };
export const OWN_ICON: IconName = "skill-level";
export type ShownExpert = { id: string; name: string; icon: IconName };

/** The expert in charge of a chat, with its icon. Null for nobody, and for one this version doesn't know. */
export function expertIn(id: string | null | undefined, own: readonly OwnExpert[] = []): ShownExpert | null {
  const expert = expertOf(id);
  if (expert) return { ...expert, icon: ICONS[expert.id] };
  const added = own.find((it) => it.id === id);
  return added ? { id: added.id, name: added.name, icon: OWN_ICON } : null;
}
/** The same, with the ones the person added, which are asked for only when it isn't one of Warpcore's. */
export const useExpert = (id: string | null | undefined) => expertIn(id, useOwnExperts(Boolean(id) && !expertOf(id)));
/** Everyone that can be picked: Warpcore's, then the person's. */
export function useExperts(): ShownExpert[] {
  const own = useOwnExperts();
  return [...EXPERTS.map((it) => ({ ...it, icon: ICONS[it.id] })), ...own.filter((it) => !it.removed).map((it) => ({ id: it.id, name: it.name, icon: OWN_ICON }))];
}
