import { useState } from "react";
import { Button, DropdownMenuItem, SplitButton } from "@unicron/ui";
import { api, wordsFor } from "../chat/api";
import { leftOutOf, leftOutWords } from "../chat/context-panel/changes-tab";
import { useChatTasks } from "../chat/context-panel/data";
import { useToast } from "../shell/toasts";
import { approveWord } from "../tasks/changed-files";
import { useNeedsYou } from "../tasks/tasks-state";

/** VS Code saves a second after the last key. What was just typed goes too. */
export const SAVES_MS = 1_500;

/** Why it wasn't sent. The whole of it is on the pointer too, since the bar has room for one line. */
export const Problem = ({ words }: { words: string | null }) =>
  words && (
    <span role="alert" title={words} className="max-w-80 truncate type-caption text-critical-text">
      {words}
    </span>
  );

/** Sends a chat's changes from beside the code: as a pull request, or by the arrow straight to the branch where the repo allows it. */
export function Finish({ taskId }: { taskId: string }) {
  const { tasks, put } = useChatTasks();
  const { refresh } = useNeedsYou();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const task = tasks?.find((it) => it.id === taskId);
  const proposal = task?.waiting?.kind === "proposal" ? task.waiting : null;
  // While its agent works there's nothing to send yet, but a press on its way keeps its button.
  if (!proposal && !busy) return null;
  const out = leftOutOf(taskId);
  const branch = task?.repo?.baseRef ?? "";
  const send = async (as?: "pull_request") => {
    setBusy(true);
    setProblem(null);
    await new Promise((done) => setTimeout(done, SAVES_MS));
    try {
      const next = await api.approveTask(taskId, out, as);
      const url = next.resultUrl;
      // The server may have opened a pull request after all, when the branch had moved.
      toast(next.outcome?.replace(/\.$/, "") ?? "Sent", url ? { action: { label: "View", onClick: () => window.open(url, "_blank", "noopener") } } : undefined);
      put(next);
      refresh();
    } catch (error) {
      setProblem(wordsFor(error));
    } finally {
      setBusy(false);
    }
  };
  const blocked = proposal?.applyBlocked ?? undefined;
  const word = approveWord("pull_request", branch);
  return (
    <>
      <Problem words={problem} />
      {!problem && out.length > 0 && <span className="max-w-60 truncate type-caption text-text-secondary">{leftOutWords(out)}</span>}
      {proposal?.applyAs === "push" ? (
        <SplitButton
          size="sm"
          loading={busy}
          disabled={blocked !== undefined}
          disabledReason={blocked}
          onClick={() => void send("pull_request")}
          menuLabel="Other ways to finish"
          menu={<DropdownMenuItem onClick={() => void send()}>{approveWord("push", branch)}</DropdownMenuItem>}
        >
          {word}
        </SplitButton>
      ) : (
        <Button size="sm" loading={busy} disabled={blocked !== undefined} disabledReason={blocked} onClick={() => void send("pull_request")}>
          {word}
        </Button>
      )}
    </>
  );
}
