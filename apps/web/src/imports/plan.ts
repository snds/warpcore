import type { ImportPick, ImportPlan, ImportPreviewProject, ImportSuggestion } from "@warpcore/contracts";

/** Where each source project goes: a new personal project, the Work space, one already here, or nowhere. */
export type Choice = "skip" | "personal" | "work" | "into";

/**
 * The first pick for a project (decision 3): work goes to the Work space, personal to a project, and an unclear
 * one starts on Skip, so nothing from work joins personal projects unless the person says so. One imported before
 * goes back where it went.
 */
export function firstChoice(p: Pick<ImportPreviewProject, "work" | "match" | "skipped">): Choice {
  if (p.skipped) return "skip";
  if (p.match?.imported) return "into";
  if (p.work.guess === "work") return "work";
  if (p.work.guess === "personal") return p.match && p.match.partition === "personal" ? "into" : "personal";
  return "skip";
}

/** The plan a set of choices makes. An "into" whose project is work stays work, and the other way round. */
export function planFor(projects: readonly ImportPreviewProject[], choices: Record<string, Choice>): ImportPick[] {
  return projects.map((p) => {
    const choice = choices[p.sourceId] ?? "skip";
    if (choice === "skip") return { sourceId: p.sourceId, to: "skip", partition: "personal" };
    if (choice === "into" && p.match) return { sourceId: p.sourceId, to: { projectId: p.match.projectId }, partition: p.match.partition };
    return { sourceId: p.sourceId, to: "new", partition: choice === "work" ? "work" : "personal" };
  });
}

/** Where a suggested group goes: nowhere until approved, a new project, or the project it named. */
export type GroupChoice = "skip" | "new" | "into";

/** The approved suggestions as the plan's groups. `into` needs the project's id, from its name. */
export function groupsFor(suggestions: readonly ImportSuggestion[], choices: Record<string, GroupChoice>, idOf: (name: string) => string | null): NonNullable<ImportPlan["groups"]> {
  return suggestions.flatMap((g): NonNullable<ImportPlan["groups"]> => {
    const choice = choices[g.name] ?? "skip";
    const id = g.into ? idOf(g.into) : null;
    if (choice === "skip") return [];
    if (choice === "into" && id) return [{ name: g.name, chats: g.chats, to: { projectId: id } }];
    return [{ name: g.name, chats: g.chats, to: "new" as const }];
  });
}

/** Where a project goes once it's ticked: where it went before, else its own side of the line. */
export const placeFor = (p: Pick<ImportPreviewProject, "work" | "match">): Exclude<Choice, "skip"> => {
  if (p.match && (p.match.imported || p.work.guess !== "work" || p.match.partition === "work")) return "into";
  return p.work.guess === "work" ? "work" : "personal";
};
