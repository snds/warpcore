/**
 * Takes secrets out of text before the monitor keeps or shows any of it. The plan: "Keys, tokens,
 * credentials ... are removed before any model reads a transcript." Patterns, so a new kind of key
 * gets a line here and a test.
 */
export const SECRET_PATTERNS: readonly { kind: string; pattern: RegExp }[] = [
  { kind: "private-key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  { kind: "anthropic", pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}/g },
  { kind: "openai", pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g },
  { kind: "github", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g },
  { kind: "aws", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { kind: "slack", pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
  { kind: "linear", pattern: /\blin_(?:api|oauth)_[A-Za-z0-9]{20,}/g },
  { kind: "jwt", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { kind: "bearer", pattern: /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{16,}/gi },
  { kind: "assignment", pattern: /(?<!\[)\b((?:api[_-]?key|secret|token|password|passwd)\s*[=:]\s*)["']?(?!\[secret:)[^\s"'&]{8,}/gi },
  { kind: "url-credentials", pattern: /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]{3,}(@)/gi },
];

/** True when the text holds something that looks like a secret. */
export function findSecrets(text: string): string[] {
  const kinds: string[] = [];
  for (const { kind, pattern } of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) kinds.push(kind);
    pattern.lastIndex = 0;
  }
  return kinds;
}

/** The text with every secret replaced by `[secret:<kind>]`. Prefixes such as `token=` stay, so it still reads. */
export function scrub(text: string): string {
  let out = text;
  for (const { kind, pattern } of SECRET_PATTERNS) {
    out = out.replace(pattern, (...match: unknown[]) => {
      const groups = match.slice(1, -2).filter((g): g is string => typeof g === "string");
      if (kind === "url-credentials") return `${groups[0] ?? ""}[secret:${kind}]${groups[1] ?? "@"}`;
      return `${groups[0] ? `${groups[0]}${kind === "bearer" ? " " : ""}` : ""}[secret:${kind}]`;
    });
  }
  return out;
}

/** A short quote: scrubbed, on one line, and cut to `max` characters around `at`. */
export function excerpt(text: string, at = 0, max = 160): string {
  const flat = text.replace(/\s+/g, " ");
  const start = Math.max(0, Math.min(at - Math.floor(max / 3), flat.length - max));
  const cut = flat.slice(start, start + max * 2);
  const clean = scrub(cut).trim();
  const clipped = clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
  return `${start > 0 ? "…" : ""}${clipped}`;
}

/** Takes out what varies between two sightings of the same problem: ids, hashes, numbers, times. */
export function normalize(text: string): string {
  return scrub(text)
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>")
    .replace(/\b[0-9a-f]{7,40}\b/g, "<hex>")
    .replace(/\d+(?:\.\d+)?/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}
