import { AdaptiveMenu, AdaptiveMenuRadioGroup, AdaptiveMenuRadioItem, FilterChip } from "@unicron/ui";
import { EXPERTS, expertOf } from "@warpcore/contracts";
import { useConversation } from "./conversation-state";
import { expertIn, iconOf } from "./expert-icons";

const NOBODY = "none";

/**
 * Who a new chat starts with, under `+` (agent roles canvas, "Picking one yourself"). Nobody has to pick, so the way
 * back to nobody shows only once someone has. The canvas draws a second menu to the side. Unicron's AdaptiveMenu has
 * none (a Unicron gap), and one list is a press shorter.
 */
export function ExpertRows({ label }: { label?: string }) {
  const { newExpert, setNewExpert } = useConversation();
  return (
    <AdaptiveMenuRadioGroup label={label} value={newExpert ?? NOBODY} onValueChange={(it) => setNewExpert(expertOf(it)?.id ?? null)}>
      {newExpert && <AdaptiveMenuRadioItem value={NOBODY}>No expert</AdaptiveMenuRadioItem>}
      {EXPERTS.map((it) => (
        <AdaptiveMenuRadioItem key={it.id} value={it.id} icon={iconOf(it.id)}>
          {it.name}
        </AdaptiveMenuRadioItem>
      ))}
    </AdaptiveMenuRadioGroup>
  );
}

/** The pick, in the composer's row until the first message. After that it's beside the chat's name. */
export function NewExpertChip() {
  const { session, newExpert } = useConversation();
  const picked = session ? null : expertIn(newExpert);
  if (!picked) return null;
  return (
    <AdaptiveMenu
      title="Expert"
      side="top"
      align="start"
      trigger={
        <FilterChip kind="trigger" icon={picked.icon} keepCase data-new-expert="" aria-label={`Expert: ${picked.name}`}>
          {picked.name}
        </FilterChip>
      }
    >
      <ExpertRows />
    </AdaptiveMenu>
  );
}
