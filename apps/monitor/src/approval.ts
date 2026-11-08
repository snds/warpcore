import type { SessionTrace } from "./types";
import { WallError } from "./types";

/**
 * M4: the approval record, as data. dec-01 (Sean, 2026-11-03): "The session monitor may store and
 * review work session transcripts for projects on its approval record, using Sean's personal Claude
 * account, after removing customer and critical data."
 *
 * "Repo rules are exact. Topic rules need a tag. ... The monitor never decides on its own that a
 * conversation is 'related enough.'" So every rule here is an exact match on something the workspace
 * set: a repo remote, a project tag, or the machine. Nothing reads the conversation to decide.
 */
export type ApprovalRule =
  /** Any repo in a GitHub org. */
  | { scope: string; kind: "org"; org: string }
  /** Named repos, matched by name under any owner (they predate the org move). */
  | { scope: string; kind: "repos"; repos: string[] }
  /** A project tag set at session start. Past names are listed as tags of their own. */
  | { scope: string; kind: "tag"; tags: string[] }
  /** Any repo on a named machine. */
  | { scope: string; kind: "machine"; machine: string };

export type ApprovalRecord = {
  /** The account reviews run under. dec-01: Sean's personal Claude account. */
  account: string;
  rules: ApprovalRule[];
  /** "If Centric narrows or revokes the approval, the work partition switches to metadata only." */
  revoked: boolean;
};

/**
 * The record as of 2026-11-03, from the monitor's README. Adding a project is a one-line change here,
 * reviewed by Sean, mirrored from the README's approval record.
 */
export const APPROVAL_RECORD: ApprovalRecord = {
  account: "sean-personal-claude",
  revoked: false,
  rules: [
    { scope: "CPES-SOFTWARE GitHub org", kind: "org", org: "CPES-SOFTWARE" },
    { scope: "Old C8 and its design systems", kind: "repos", repos: ["c8", "c8-cds-handoff", "c8-plm", "design-system"] },
    { scope: "SaaS PLM", kind: "tag", tags: ["saas-plm", "mcs"] },
    { scope: "SMB version of C8", kind: "tag", tags: ["c8-smb"] },
    { scope: "Repos on the Work MBP", kind: "machine", machine: "work-mbp" },
  ],
};

/** What the monitor may do with one work session. */
export type WorkScope = { review: "full"; scope: string; account: string } | { review: "metadata"; reason: "revoked" | "untagged" | "unapproved" };

/** `owner/name` from a git remote, or null. https, ssh and scp forms. */
export function repoOf(remote: string): { owner: string; name: string } | null {
  const m = /(?:github\.com[:/]|^[\w.-]+@[\w.-]+:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(remote.trim());
  return m ? { owner: m[1]!, name: m[2]! } : null;
}

const tagOf = (tag: string) => tag.trim().toLowerCase();

/**
 * Decides a work session's scope from what the workspace set: its project tag, its tasks' repos, and
 * its machine. Called before any of its text is read: an unapproved session is collected as metadata
 * only, so its words never reach the monitor at all.
 */
export function workScope(session: { projectTag: string | null; repos: string[]; machine?: string | null }, record: ApprovalRecord = APPROVAL_RECORD): WorkScope {
  if (record.revoked) return { review: "metadata", reason: "revoked" };
  const repos = session.repos.map(repoOf).filter((r): r is { owner: string; name: string } => r !== null);
  const tag = session.projectTag ? tagOf(session.projectTag) : null;
  for (const rule of record.rules) {
    const matched =
      rule.kind === "org"
        ? repos.length > 0 && repos.every((r) => r.owner.toLowerCase() === rule.org.toLowerCase())
        : rule.kind === "repos"
          ? repos.length > 0 && repos.every((r) => rule.repos.some((name) => name.toLowerCase() === r.name.toLowerCase()))
          : rule.kind === "tag"
            ? tag !== null && rule.tags.some((t) => tagOf(t) === tag)
            : Boolean(session.machine) && session.machine!.toLowerCase() === rule.machine.toLowerCase();
    if (matched) return { review: "full", scope: rule.scope, account: record.account };
  }
  return { review: "metadata", reason: tag || repos.length ? "unapproved" : "untagged" };
}

/** Proof that a session may be read in full. Only `clearFor` makes one, and the classifier asks for it. */
export type Clearance = { readonly sessionId: string; readonly review: "full" | "metadata"; readonly scope: string | null };

/**
 * The wall, per session. Personal sessions are always cleared in full. A work session is cleared in full
 * only when its scope says so; otherwise it must have been collected as metadata only.
 */
export function clearFor(trace: Pick<SessionTrace, "sessionId" | "partition" | "metadataOnly">, scope: WorkScope | null): Clearance {
  if (trace.partition === "personal") return { sessionId: trace.sessionId, review: "full", scope: null };
  if (!scope) throw new WallError("A work session needs its scope from the approval record.");
  if (scope.review === "full") return { sessionId: trace.sessionId, review: "full", scope: scope.scope };
  if (!trace.metadataOnly) throw new WallError("An unapproved work session may only be read as metadata.");
  return { sessionId: trace.sessionId, review: "metadata", scope: null };
}
