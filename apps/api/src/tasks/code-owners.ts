/**
 * A repo's CODEOWNERS file, read the way GitHub reads it: the last line that matches a path decides, and a line with no
 * owner takes the path back out. The comment over a run of lines names the group its files are shown under.
 */
export type OwnerRule = { group: string; owners: string[]; matches: (path: string) => boolean };

const MOST_RULES = 1_000;
const DEFAULT_GROUP = "Needs your approval";
const special = /[.+^${}()|[\]\\]/g;

/** GitHub's patterns: gitignore's, without `!`, `[ ]` or an escaped `#`. */
function matcher(pattern: string): (path: string) => boolean {
  const inFolder = pattern.endsWith("/");
  const bare = pattern.replace(/^\//, "").replace(/\/$/, "");
  // A slash anywhere but the end ties it to the repo's root.
  const anchored = pattern.startsWith("/") || bare.includes("/");
  const body = bare
    .split("/")
    .map((part) => (part === "**" ? "**" : part.replace(special, "\\$&").replace(/\*+/g, "[^/]*").replace(/\?/g, "[^/]")))
    .join("/")
    .replace(/^\*\*\//, "(?:.*/)?")
    .replace(/\/\*\*\//g, "/(?:.*/)?")
    .replace(/\/\*\*$/, "/.*")
    .replace(/^\*\*$/, ".*");
  // `docs/*` is the files right in docs. Any other name is a file, or a folder and all that's in it.
  const end = inFolder ? "/.*" : /(^|\/)\*$/.test(bare) && bare !== "*" ? "" : "(?:/.*)?";
  const made = new RegExp(`^${anchored ? "" : "(?:.*/)?"}${body}${end}$`);
  return (path) => made.test(path);
}

export function readCodeOwners(text: string): OwnerRule[] {
  const rules: OwnerRule[] = [];
  let group = DEFAULT_GROUP;
  let comment: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#")) {
      comment.push(line.replace(/^#+\s*/, ""));
      continue;
    }
    if (!line) {
      // One line over the rules is a heading. More is an explanation, or stands alone.
      comment = [];
      continue;
    }
    if (comment.length) group = comment.length === 1 && comment[0] && comment[0].length <= 60 ? comment[0] : DEFAULT_GROUP;
    comment = [];
    const [pattern, ...rest] = line.replace(/\s+#.*$/, "").split(/\s+/);
    // GitHub skips a line it can't read.
    if (!pattern || /[![\]]/.test(pattern) || rules.length >= MOST_RULES) continue;
    rules.push({ group, owners: rest.filter((it) => it.includes("@")).map((it) => it.replace(/^@/, "").toLowerCase()), matches: matcher(pattern) });
  }
  return rules;
}

/** The rule that gives this path its owners, or null when it has none. */
export function ownedBy(rules: readonly OwnerRule[], path: string): OwnerRule | null {
  const last = [...rules].reverse().find((it) => it.matches(path));
  return last?.owners.length ? last : null;
}
