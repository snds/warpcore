import { RULES, type Rule } from "./rules";
import { excerpt, normalize, scrub } from "./scrub";
import { type Finding, type SessionTrace, WallError } from "./types";

/**
 * The wall, checked again here though the collector already filters: the monitor reads the personal
 * partition only. Work sessions are M4, held for Sean (dec-01's scope and scrubbing come first).
 */
export function assertPersonal(trace: Pick<SessionTrace, "partition" | "sessionId">): void {
  if (trace.partition !== "personal") throw new WallError("The monitor reads the personal partition only.");
}

/**
 * Rules first, and only rules: "Deterministic checks catch most issues for free. No model needed to
 * notice the same error 4 times." Sightings of the same thing in a session become one finding with a count.
 */
export function classify(trace: SessionTrace, rules: readonly Rule[] = RULES): Finding[] {
  assertPersonal(trace);
  const findings: Finding[] = [];
  for (const rule of rules) {
    const grouped = new Map<string, Finding>();
    for (const hit of rule.check(trace)) {
      const signature = `${rule.code}:${normalize(hit.key)}`;
      const seen = grouped.get(signature);
      if (seen) {
        seen.count += 1;
        seen.refs = [...new Set([...seen.refs, ...hit.refs])];
        if (hit.at > seen.lastAt) seen.lastAt = hit.at;
        if (hit.at < seen.firstAt) seen.firstAt = hit.at;
        continue;
      }
      grouped.set(signature, {
        code: rule.code,
        severity: rule.severity,
        category: rule.category,
        sessionId: trace.sessionId,
        taskId: hit.taskId,
        refs: [...hit.refs],
        signature,
        summary: scrub(hit.summary).replace(/\s+/g, " ").slice(0, 140),
        excerpt: hit.quote ? excerpt(hit.quote.text, hit.quote.at) : null,
        firstAt: hit.at,
        lastAt: hit.at,
        count: 1,
      });
    }
    findings.push(...grouped.values());
  }
  return findings;
}
