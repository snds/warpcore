import { addedByHand, type AddedTool } from "@warpcore/contracts/chat-integration";
import type { AbilityRule } from "@warpcore/contracts/connected-apps";
import type { Integration } from "@warpcore/contracts/integrations";

/** The strictest answer first. */
const STRICT: readonly AbilityRule[] = ["never", "ask", "always"];
const RULE = { always: "always", "ask-first": "ask", never: "never" } as const;

/** Whether an integration is meant for this chat: its settings say so, or the person put it here. */
export const isHere = (i: Integration, projectId: string | null, added?: readonly AddedTool[] | null): boolean =>
  addedByHand(added, "integration", i.id) || (projectId === null ? i.chats : i.projects === "all" || (Array.isArray(i.projects) && i.projects.includes(projectId)));

/**
 * What a chat may do with each hosted connection an integration brings, by its address. Off, out of this project,
 * paused and quarantined all mean never. When two integrations bring the same one, the strictest holds. One the person
 * put in this chat by hand (`added`) counts as on here, under the same rules.
 */
export function connectionRules(integrations: readonly Integration[], projectId: string | null, added?: readonly AddedTool[] | null): Map<string, AbilityRule> {
  const rules = new Map<string, AbilityRule>();
  for (const i of integrations) {
    const here = isHere(i, projectId, added);
    for (const part of i.parts) {
      if (part.kind !== "connection" || !part.url) continue;
      const rule = i.on && (here || addedByHand(added, "app", part.url)) && part.on && !part.held ? RULE[part.allowed] : "never";
      const had = rules.get(part.url);
      rules.set(part.url, had && STRICT.indexOf(had) < STRICT.indexOf(rule) ? had : rule);
    }
  }
  return rules;
}
