import type { BudgetService } from "../budgets/service";
import { type Gateway, GatewayError } from "../gateway";
import type { Claude } from "./fits";

/** Claude on the person's plan, then on their key. */
const IDS = ["claude-code", "anthropic"];
const JOB = "general";

type Computer = { /** Who can be asked now. */ asked: () => { id: string }[]; can: (id: string, alias: string) => boolean; budgets: Pick<BudgetService, "choose"> | null; owner: string };

/**
 * Claude, for the helper's check. Nobody else answers in its place: the person picked who reads this. On one computer it
 * keeps to their budgets. A server asks a model its gateway has straight from Anthropic, if there is one.
 */
export function createClaude(gateway: Gateway | null, computer: Computer | null): Claude {
  const able = () => (computer ? IDS.filter((id) => computer.asked().some((it) => it.id === id) && computer.can(id, JOB)) : []);
  const alias = () => (computer ? JOB : gateway?.aliases().find((it) => it.model.startsWith("anthropic/") && it.fallback.startsWith("anthropic/"))?.alias);
  return {
    can: () => gateway !== null && (computer ? able().length > 0 : alias() !== undefined),
    async ask(messages, signal) {
      const job = alias();
      if (!gateway || !job) throw new GatewayError("unreachable");
      let agents = able();
      if (computer) {
        const choice = await computer.budgets?.choose(computer.owner, { alias: JOB, use: "chats", projectId: null, picked: null });
        if (choice) agents = "paused" in choice ? [] : agents.filter((id) => choice.agents.includes(id));
        if (!agents.length) throw new GatewayError("budget_exceeded");
      }
      const stream = await gateway.stream(job, messages, signal, { thinking: false, ...(computer && { agents }) });
      let text = "";
      for await (const chunk of stream.chunks) if ("text" in chunk) text += chunk.text;
      return text;
    },
  };
}
