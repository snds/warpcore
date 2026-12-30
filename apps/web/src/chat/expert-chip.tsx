import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger, FilterChip, Icon } from "@unicron/ui";
import { EXPERTS, type ExpertId, type Session } from "@warpcore/contracts";
import { useToast } from "../shell/toasts";
import { wordsFor } from "./api";
import { useConversation } from "./conversation-state";
import { expertIn, iconOf } from "./expert-icons";

/** How long the menu takes to close. */
const FOCUS_MS = 200;

/** Who's in charge of this thread, beside its name (agent roles canvas, "Picking one yourself"). Another takes over from the next message. */
export function ExpertChip({ session }: { session: Session }) {
  const { changeSession, draft, setDraft } = useConversation();
  const toast = useToast();
  const now = expertIn(session.expert);
  if (!now) return null;
  const pick = (expert: string) => {
    if (expert === now.id) return;
    void changeSession(session.id, { expert: expert as ExpertId }, { stay: true }).catch((err: unknown) => toast("Couldn't change the expert", { description: wordsFor(err) }));
  };
  // The person says what for, and the expert finds who. An agent in a repo works by itself, and General has no field.
  const mayBringIn = now.id !== "general" && !session.repo;
  const bringIn = () => {
    setDraft([draft.trim(), "Bring in someone for "].filter(Boolean).join("\n\n"));
    // After the menu has given the focus back.
    setTimeout(() => {
      const box = document.querySelector<HTMLTextAreaElement>('[data-slot="composer-field"]');
      box?.focus();
      box?.setSelectionRange?.(box.value.length, box.value.length);
    }, FOCUS_MS);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <FilterChip kind="trigger" icon={now.icon} keepCase data-expert-chip="" className="shrink-0" aria-label={`Expert: ${now.name}`}>
            {now.name}
          </FilterChip>
        }
      />
      <DropdownMenuContent align="start" width="auto">
        <DropdownMenuRadioGroup value={now.id} onValueChange={pick}>
          {EXPERTS.map((it) => (
            <DropdownMenuRadioItem key={it.id} value={it.id} closeOnClick>
              <Icon name={iconOf(it.id)} />
              {it.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {mayBringIn && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={bringIn}>
              <Icon name="add" />
              Bring in someone
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
