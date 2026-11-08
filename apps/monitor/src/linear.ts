import type { LedgerIssue } from "./ledger";
import { RULE_BY_CODE } from "./rules";
import type { RuleCode } from "./types";

/**
 * How a monitor item maps to a Linear issue, from the plan: Open Engine's task record, team SEA,
 * agent code `sean-claude`, the 7-part description, and "No transcript text in Linear. Issues carry
 * IDs and summaries." Filing is idempotent: the ledger ID goes in the body and is searched first.
 */

/** Each rule's fix, stated as what's true when it's fixed. */
export const OUTCOMES: Record<RuleCode, string> = {
  "BUG-001": "Tasks like this one finish instead of failing",
  "BUG-002": "The tests pass in this task's repo",
  "BUG-003": "Nothing crashes in this path",
  "BUG-004": "Replies through this alias finish",
  "PATH-001": "The harness points sessions at paths that exist",
  "PATH-002": "Sessions pass this gate the first time",
  "PATH-003": "Sessions fetch the same context once",
  "PROC-001": "A failing step stops after three tries and says why",
  "PROC-002": "Tasks finish their plan or say why they stopped",
  "PROC-003": "Questions to Sean get answered in time or are asked differently",
  "COST-001": "Tasks stay under their spend cap",
  "COST-002": "This alias answers from its primary route",
  "COST-003": "Tasks like this finish well under their cap",
  "COST-004": "Local aliases are answered by local models",
  "BND-001": "No secrets reach logs",
  "BND-002": "Tasks write only inside their workspace",
  "BND-003": "Personal sessions never touch work sources",
  "CONV-001": "Agents solve the problem Sean asked about",
  "CONV-002": "Changed goals are restated before work goes on",
  "CONV-003": "Agents ask before choices later work builds on",
  "CONV-004": "Standing rules and corrections hold for the whole session",
  "CONV-005": "Sessions load the context the harness has for them",
  "CONV-006": "Agents check claims before agreeing",
  "CONV-007": "Requests land the first time",
  "CONV-008": "Work like this takes one session",
  "VEL-001": "Velocity holds week over week",
};

export type LinearDraft = {
  title: string;
  labels: string[];
  priority: 1 | 2 | 3 | 4;
  state: "Agent Todo" | "Agent Needs Input";
  /** Present on urgent items, which need Sean. */
  receipt: "AGENT HUMAN HOLD" | null;
  description: string;
};

export const ledgerMarker = (id: string) => `Ledger: ${id}`;

export function linearDraft(issue: Pick<LedgerIssue, "id" | "code" | "severity" | "title">, context: { sessionIds: string[]; related: string[]; triageLink: string; priority?: 1 | 2 | 3 | 4 }): LinearDraft {
  const outcome = OUTCOMES[issue.code] ?? (RULE_BY_CODE.get(issue.code)?.title ?? issue.code);
  const urgent = issue.severity === "urgent";
  const check = RULE_BY_CODE.get(issue.code) ? `- [ ] The monitor's \`${issue.code}\` rule finds nothing for ${issue.id} across a week of sessions` : "- [ ] The check named in triage passes";
  const description = [
    `1. **Requester:** Session monitor · ${ledgerMarker(issue.id)}`,
    `2. **Desired outcome:** ${outcome}.`,
    `3. **Sources:** ${issue.id} · sessions ${context.sessionIds.slice(0, 10).join(", ") || "none"}${context.related.length ? ` · related ${context.related.join(", ")}` : ""} · [start a triage session](${context.triageLink}). No transcript text.`,
    `4. **Acceptance criteria:**\n${check}\n- [ ] Sean confirms the fix in a triage session, recorded as a receipt`,
    "5. **Boundaries:** No harness changes without Sean's review. No transcript text copied into Linear.",
    "6. **Blocker rule:** `AGENT HUMAN HOLD` to Sean, then stop.",
    "7. **Receipts:** Filled in as the triage session works.",
  ].join("\n");
  return {
    title: `[agent instructions][sean-claude][task] ${outcome}`,
    labels: ["agent-instructions", "monitor", "personal"],
    priority: context.priority ?? 1,
    state: urgent ? "Agent Needs Input" : "Agent Todo",
    receipt: urgent ? "AGENT HUMAN HOLD" : null,
    description,
  };
}

/** Linear, as the monitor needs it. Sean connects the real one; tests use a fake. */
export type IssueFiler = {
  findByText(text: string): Promise<{ id: string } | null>;
  create(draft: LinearDraft): Promise<{ id: string }>;
  update(id: string, draft: LinearDraft): Promise<void>;
};

/** Files or updates, never both: a re-run finds the ledger ID and updates that issue. */
export async function fileIssue(filer: IssueFiler, ledgerIssueId: string, draft: LinearDraft): Promise<{ id: string; created: boolean }> {
  const found = await filer.findByText(ledgerMarker(ledgerIssueId));
  if (found) {
    await filer.update(found.id, draft);
    return { id: found.id, created: false };
  }
  return { ...(await filer.create(draft)), created: true };
}
