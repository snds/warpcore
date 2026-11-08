import { scrub } from "./scrub";

/**
 * M4: customer and critical data, taken out of work text before anything keeps it or any model reads it.
 * dec-01: "Customer or critical data is scrubbed before any model reads a transcript, and never stored."
 *
 * Patterns catch the shapes (people's emails and phone numbers, addresses, card and account numbers,
 * hosts). Names can't be caught by shape, so customer and critical terms come from a list Sean keeps in
 * the work store's config; each term is replaced wherever it appears, whole words, any case.
 */
export const CUSTOMER_PATTERNS: readonly { kind: string; pattern: RegExp }[] = [
  { kind: "email", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { kind: "card", pattern: /\b(?:\d[ -]?){13,19}\b/g },
  { kind: "phone", pattern: /(?<![\w.])(?:\+?\d{1,3}[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}\b/g },
  { kind: "ip", pattern: /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g },
  { kind: "iban", pattern: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}\b/g },
  { kind: "ssn", pattern: /\b\d{3}-\d{2}-\d{4}\b/g },
  { kind: "address", pattern: /\b\d{1,5} (?:[A-Z][a-z]+ ){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Way)\b\.?/g },
];

const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type CustomerScrubber = (text: string) => string;

/**
 * A scrubber for work text: secrets first, then customer shapes, then the named terms. What it returns
 * says only what kind of thing was there: `[customer:email]`, `[customer:term]`.
 */
export function customerScrubber(terms: readonly string[] = []): CustomerScrubber {
  const named = terms
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);
  const termPattern = named.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${named.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "giu") : null;
  return (text) => {
    let out = scrub(text);
    if (termPattern) out = out.replace(termPattern, "[customer:term]");
    for (const { kind, pattern } of CUSTOMER_PATTERNS) out = out.replace(pattern, `[customer:${kind}]`);
    return out;
  };
}

/** True when work text still holds something the scrubber would take out. For tests and for a last check before storing. */
export function holdsCustomerData(text: string, terms: readonly string[] = []): boolean {
  return customerScrubber(terms)(text) !== scrub(text);
}
