import type { AbilityRule } from "@warpcore/contracts/connected-apps";
import type { Integration } from "@warpcore/contracts/integrations";

/** The strictest answer first. */
const STRICT: readonly AbilityRule[] = ["never", "ask", "always"];
const RULE = { always: "always", "ask-first": "ask", never: "never" } as const;

/**
 * What a chat may do with each hosted connection an integration brings, by its address. Off, out of this project,
 * paused and quarantined all mean never. When two integrations bring the same one, the strictest holds.
 */
export function connectionRules(integrations: readonly Integration[], projectId: string | null): Map<string, AbilityRule> {
  const rules = new Map<string, AbilityRule>();
  for (const i of integrations) {
    const here = projectId === null ? i.chats : i.projects === "all" || (Array.isArray(i.projects) && i.projects.includes(projectId));
    for (const part of i.parts) {
      if (part.kind !== "connection" || !part.url) continue;
      const rule = i.on && here && part.on && !part.held ? RULE[part.allowed] : "never";
      const had = rules.get(part.url);
      rules.set(part.url, had && STRICT.indexOf(had) < STRICT.indexOf(rule) ? had : rule);
    }
  }
  return rules;
}
