import { useState } from "react";
import { Button, NeedsYou } from "@unicron/ui";
import type { Budget, BudgetPaused } from "@warpcore/contracts/budgets";
import { useLimits } from "../limits/store";
import { lineName, pausedWords } from "../limits/words";
import { navigate } from "../shell/navigation";
import { useConversation } from "./conversation-state";
import { settingsPath } from "./route";

/** How many other agents it names. The rest are in the chat box's list. */
const NAMED = 3;

/** A limit stopped this chat (canvas, "A 5-hour limit runs out"): until when, and who can go on now. */
export function PausedCard({ paused }: { paused: BudgetPaused }) {
  const { retry } = useConversation();
  const { data } = useLimits();
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) return null;
  const nameOf = (it: Budget) => {
    const agent = data.usage.agents.find((other) => other.id === it.agentId);
    return agent ? lineName(it, agent) : it.name;
  };
  const goOn = paused.goOn.slice(0, NAMED).map((it) => (
    <Button
      key={it.id}
      variant="secondary"
      loading={busy === it.id}
      onClick={() => {
        setBusy(it.id);
        void retry({ budgetId: it.id }).finally(() => setBusy(null));
      }}
    >
      {`Use ${nameOf(it)}`}
    </Button>
  ));
  const providers = (
    <Button variant="secondary" onClick={() => navigate(settingsPath("models", paused.budget.agentId))}>
      Open Providers
    </Button>
  );
  return <NeedsYou data-paused={paused.why} look="card" title={pausedWords(paused, nameOf(paused.budget))} action={goOn[0] ?? providers} secondaryActions={goOn[1] ? [goOn[1], goOn[2]] : undefined} />;
}
