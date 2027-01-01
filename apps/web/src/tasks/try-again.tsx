import { Button } from "@unicron/ui";
import type { TaskView } from "@warpcore/contracts";
import { useConversation } from "../chat/conversation-state";

/** A failed row's one action: a new chat with the same words in its box and the same repo. Nothing is sent until the person sends it. */
export function TryAgain({ task }: { task: TaskView }) {
  const { draftNew } = useConversation();
  return (
    <Button variant="secondary" size="sm" aria-label={`Try again: ${task.title}`} onClick={() => draftNew(task.instructions, task.repo)}>
      Try again
    </Button>
  );
}
