import type { Clearance } from "./approval";
import type { CustomerScrubber } from "./customer";
import { RULES, type Rule } from "./rules";
import { excerpt, normalize, scrub } from "./scrub";
import { type Finding, type SessionTrace, WallError } from "./types";

/** M1 to M3's wall, kept for callers that read the personal partition only. */
export function assertPersonal(trace: Pick<SessionTrace, "partition" | "sessionId">): void {
  if (trace.partition !== "personal") throw new WallError("The monitor reads the personal partition only.");
}

export type ClassifyOptions = {
  /** M4: a work session's clearance from `clearFor`. Personal sessions need none. */
  clearance?: Clearance;
  /** M4: the customer scrubber. Work text passes through it before anything is kept. */
  clean?: CustomerScrubber;
};

/**
 * The wall, checked again here though the collector already gates: a work session is classified only
 * with its clearance, a full one only with the customer scrubber, and a metadata one only when its text
 * was never read. Returns what to clean text with.
 */
function gate(trace: SessionTrace, options: ClassifyOptions): { clean: (text: string) => string; quotes: boolean } {
  if (trace.partition === "personal") return { clean: (t) => t, quotes: true };
  const { clearance, clean } = options;
  if (!clearance || clearance.sessionId !== trace.sessionId) throw new WallError("A work session is classified only with its clearance.");
  if (clearance.review === "metadata") {
    if (!trace.metadataOnly) throw new WallError("An unapproved work session may only be read as metadata.");
    return { clean: () => "", quotes: false };
  }
  if (!clean) throw new WallError("Work text is classified only after customer data is scrubbed.");
  return { clean, quotes: true };
}

/**
 * Rules first, and only rules: "Deterministic checks catch most issues for free. No model needed to
 * notice the same error 4 times." Sightings of the same thing in a session become one finding with a count.
 */
export function classify(trace: SessionTrace, rules: readonly Rule[] = RULES, options: ClassifyOptions = {}): Finding[] {
  const { clean, quotes } = gate(trace, options);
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
        summary: scrub(clean(hit.summary) || rule.title).replace(/\s+/g, " ").slice(0, 140),
        excerpt: quotes && hit.quote ? quoteOf(hit.quote, clean, trace.partition === "work") : null,
        firstAt: hit.at,
        lastAt: hit.at,
        count: 1,
      });
    }
    findings.push(...grouped.values());
  }
  return findings;
}

/** A work quote is cleaned whole before it's cut, so a cut can't split a name or an address past the scrubber. */
function quoteOf(quote: { text: string; at: number }, clean: (text: string) => string, work: boolean): string | null {
  if (!work) return excerpt(quote.text, quote.at);
  const cleaned = clean(quote.text);
  // Where the match was, roughly: cleaning changes lengths, so scale the offset.
  const at = quote.text.length ? Math.round((quote.at / quote.text.length) * cleaned.length) : 0;
  return excerpt(cleaned, at);
}
