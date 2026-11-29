/**
 * How Auto picks an alias for a new conversation: plain rules, so it costs nothing and can't fail. It
 * decides once, from the first message, and a wrong guess is one tap to change. A model-based router
 * earns its delay once aliases carry different skills and tools (W4, W6).
 */
export const AUTO = "auto";
export const GENERAL = "general";
export const CODING = "coding";

const CODE_FILE = /(^|[\s("'`])[\w./\\:-]*\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|rb|php|sh|ps1|sql|css|scss|vue|svelte|ya?ml|toml|lock|tf)(:\d+)?(?=$|[\s)"'`,:;.?!])/im;
const STACK_TRACE = /Traceback \(most recent call last\)|^\s+at\s+\S.*[(:]\S*:\d+|^\s*File ".+", line \d+|\b\w*(Error|Exception):\s|panicked at /m;

export function looksLikeCode(text: string): boolean {
  return text.includes("```") || CODE_FILE.test(text) || STACK_TRACE.test(text);
}

export function autoAlias(text: string, available: string[]): string | null {
  const wanted = looksLikeCode(text) ? CODING : GENERAL;
  return available.includes(wanted) ? wanted : (available[0] ?? null);
}

/** Names from before the aliases were consolidated, which old messages still carry. */
const RENAMED: Record<string, string> = {
  draft: GENERAL,
  reason: GENERAL,
  "vision-qa": GENERAL,
  "code-fast": CODING,
  "code-deep": CODING,
  frontier: "strongest",
};

export const currentAlias = (alias: string) => RENAMED[alias] ?? alias;

/** "general" to "General", and an old name to what it's called now. */
export function aliasLabel(alias: string) {
  const name = currentAlias(alias);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The job groups in the order a failed reply tries them next: General, then Coding, then Strongest. */
const GROUP_ORDER = [GENERAL, CODING, "strongest"];

/**
 * Where a reply goes next when its whole job group failed (failover 1): the next group in that order
 * that this chat can use, around to the start, or null when there's no other. Unknown groups go last.
 */
export function nextGroup(current: string | null, available: readonly string[]): string | null {
  if (!current) return null;
  const rank = (a: string) => (GROUP_ORDER.indexOf(currentAlias(a)) + 1 || GROUP_ORDER.length + 1);
  const ordered = [...new Set(available)].sort((a, b) => rank(a) - rank(b));
  const at = ordered.indexOf(current);
  const rest = at === -1 ? ordered : [...ordered.slice(at + 1), ...ordered.slice(0, at)];
  return rest.find((a) => a !== current) ?? null;
}
