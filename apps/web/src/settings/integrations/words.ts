import type { IconName } from "@unicron/ui";
import type { GalleryResponse, Integration, IntegrationPart, Issue, Listing, ListingFrom, ListingKind, Look, LookCheck, Noticed, OnInProjects, PartChange, PartChoice, PartFlag, PartGroup, PartKind, PartRating, PartReason, PartRule, ReviewWhen, SourcePin } from "@warpcore/contracts/integrations";
import { clockTime, counted } from "../../shell/format";

/** The words and small sums of Integrations, in one place, so the list, the pages, and the tests say the same. */

export const RULE_WORDS: Record<PartRule, string> = { always: "Always", "ask-first": "Ask first", never: "Never" };
export const GROUP_RULE_WORDS: Record<PartRule, string> = { always: "Always allow all", "ask-first": "Ask first for all", never: "Never allow any" };
export const GROUPS: { group: PartGroup; title: string; icon: IconName }[] = [
  { group: "reads", title: "Reads only", icon: "view" },
  { group: "changes", title: "Changes files", icon: "edit" },
  { group: "runs", title: "Installs or runs code", icon: "terminal" },
  { group: "sends", title: "Sends or publishes", icon: "send" },
];
export const REVIEW_WORDS: Record<ReviewWhen, string> = { off: "Off", "once-per-project": "Once per project", "once-per-chat": "Once per chat" };

export const PART_KINDS: Record<PartKind, { one: string; many: string; icon: IconName }> = {
  skill: { one: "skill", many: "skills", icon: "skill-level" },
  agent: { one: "agent", many: "agents", icon: "machine-learning-model" },
  command: { one: "command", many: "commands", icon: "terminal" },
  rule: { one: "rule", many: "rules", icon: "rule" },
  tool: { one: "tool", many: "tools", icon: "terminal" },
  package: { one: "package", many: "packages", icon: "cube" },
  connection: { one: "connection", many: "connections", icon: "plug" },
  hook: { one: "automatic step", many: "automatic steps", icon: "renew" },
  docs: { one: "page of docs", many: "pages of docs", icon: "document" },
  examples: { one: "example", many: "examples", icon: "document" },
};

export const LISTING_KINDS: Record<ListingKind, { one: string; many: string; icon: IconName }> = {
  skill: { one: "Skill", many: "Skills", icon: "skill-level" },
  tool: { one: "Tool", many: "Tools", icon: "terminal" },
  connection: { one: "Connection", many: "Connections", icon: "plug" },
  package: { one: "Package", many: "Packages", icon: "cube" },
};
export const SOURCES: Record<ListingFrom, string> = { github: "GitHub", npm: "npm", "mcp-registry": "MCP Registry", marketplace: "Marketplaces" };

const NONE = new Set(["NONE", "NOASSERTION", ""]);
export const licensed = (licence: string | undefined): licence is string => licence !== undefined && !NONE.has(licence);
export const licenseWords = (licence: string | undefined) => (licensed(licence) ? `${licence} license` : "No license");

/** `thesysdev/openui` for a GitHub address, or the address without its scheme. */
export function shortLocation(location: string): string {
  const bare = location.replace(/^https:\/\/(www\.)?/, "").replace(/(\.git)?\/?$/, "");
  return bare.replace(/^github\.com\//, "").replace(/^npmjs\.com\/package\//, "npm · ");
}

/** Two letters for a tile: the first of the first two words, or the first two of one. */
export function initials(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? "?").slice(0, 2);
  return letters[0]!.toUpperCase() + letters.slice(1).toLowerCase();
}

/** A link to a repository or package, from what was typed or pasted; null when it's words to search for. */
export function linkFrom(text: string): string | null {
  const t = text.trim().replace(/^http:\/\//, "https://");
  if (/\s/.test(t)) return null;
  const link = /^https:\/\//.test(t) ? t : /^(www\.)?(github|gitlab|npmjs)\.(com|org)\/|^bitbucket\.org\/|^codeberg\.org\//.test(t) ? `https://${t}` : null;
  const clean = link?.replace(/[?#].*$/, "").replace(/\/$/, "");
  return clean && /^https:\/\/[^\s/@]+\/[^\s]+$/.test(clean) ? clean : null;
}

const SHORT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
/** `27K`, `1.8K`. */
export const shortCount = (n: number) => SHORT.format(n);

/** What a group is set to: its own rule, or `custom` when one of its parts has another. */
export function groupRule(i: Integration, group: PartGroup): PartRule | "custom" {
  const own = i.permissions[group];
  return i.parts.some((p) => p.group === group && p.on && p.permission !== undefined && p.permission !== own) ? "custom" : own;
}
export const partsOf = (i: Integration, group: PartGroup): IntegrationPart[] => i.parts.filter((p) => p.group === group);
export const pausedParts = (i: Integration) => i.parts.filter((p) => p.on && p.paused);
export const keptParts = (i: Integration) => i.parts.filter((p) => p.kept);

/** Changes that wait for the person, and whether there's anything new at all. */
export const toDecide = (i: Integration): PartChange[] => i.update?.changes.filter((c) => c.decide) ?? [];
export const hasUpdate = (i: Integration) => (i.update?.changes.length ?? 0) > 0;
export const updatesOf = (all: readonly Integration[]) => {
  const waiting = all.filter(hasUpdate);
  return { waiting, decide: waiting.filter((i) => toDecide(i).length > 0), ready: waiting.filter((i) => toDecide(i).length === 0) };
};
/** What each answer to a change does, in the order they're offered. */
export const CHOICE_WORDS: Record<PartChoice, { word: string; does?: string }> = {
  take: { word: "Update", does: "Accept the new version" },
  keep: { word: "Keep mine", does: "Use your copy, with no more updates" },
  quarantine: { word: "Quarantine", does: "Stop using it, keep the copy" },
  remove: { word: "Remove", does: "Delete the copy" },
  off: { word: "Off" },
};
/** The answer a decision starts on: keep the version the person agreed to, except for a part that sends things out. */
export const startingChoice = (c: PartChange, group: PartGroup | undefined): PartChoice => (["sends" === group ? "quarantine" : "keep", "quarantine"] as const).find((x) => c.can.includes(x)) ?? c.can[0]!;

export function whereWords(projects: OnInProjects, name: (id: string) => string | undefined): string {
  if (projects === "all") return "All projects";
  if (projects === "none" || projects.length === 0) return "No projects";
  return projects.length === 1 ? (name(projects[0]!) ?? "1 project") : counted(projects.length, "project");
}

/** What a version is called: its maker's number, or the start of its commit. */
export const pinWords = (pin: SourcePin) => pin.version ?? pin.commit.slice(0, 7);

/** `just now`, `5 minutes ago`, `at 3:20 PM`: how long ago a list was read. */
export function agoWords(iso: string | null | undefined, now = Date.now()): string | null {
  const then = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(then)) return null;
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${counted(minutes, "minute")} ago`;
  if (minutes < 24 * 60) return `${counted(Math.floor(minutes / 60), "hour")} ago`;
  return `${counted(Math.floor(minutes / 1_440), "day")} ago`;
}

type Failed = NonNullable<GalleryResponse["search_failed"]>;
/** "Will try again in 12 minutes"; a time already here says so without a number. */
export function againWords(failed: Failed, now = Date.now()): string {
  const minutes = Math.ceil((Date.parse(failed.again) - now) / 60_000);
  if (!Number.isFinite(minutes) || minutes <= 1) return "Will try again in a minute";
  if (minutes <= 60) return `Will try again in ${minutes} minutes`;
  return `Will try again at ${clockTime(failed.again)}`;
}
const WHY: Record<Failed["why"], string> = { busy: "is busy", unreached: "can't be reached", broken: "sent an answer that can't be read" };
export const whyWords = (from: ListingFrom, failed: Failed) => `${SOURCES[from]} ${WHY[failed.why]}`;

export function outWords(out: Listing["out"]): string | undefined {
  if (!out) return undefined;
  if (typeof out === "object") return `Looks like ${out["looks-like"]}`;
  // Opening one checks it, so there's nothing to say about it here.
  return { unread: undefined, "nothing-usable": "Nothing here an agent can use", "left-alone": "No longer kept up" }[out];
}

/** What people look for, by the words a source files it under. */
export const GOOD_FOR = {
  design: { label: "Design", words: ["design", "ui", "ux", "figma", "css", "icon", "accessibility"] },
  writing: { label: "Writing", words: ["writing", "markdown", "docs", "documentation", "obsidian", "notes"] },
  code: { label: "Coding", words: ["code", "refactor", "testing", "typescript", "python", "rust", "git", "debug", "review"] },
  web: { label: "Web", words: ["browser", "web", "scrap", "seo", "playwright", "chrome"] },
  data: { label: "Data", words: ["data", "sql", "postgres", "analytics", "database", "csv", "graph"] },
  video: { label: "Video and images", words: ["video", "image", "animation", "3d", "blender", "audio"] },
  games: { label: "Games", words: ["game", "godot", "unity", "unreal"] },
} as const;
export type GoodFor = keyof typeof GOOD_FOR;
export const isGoodFor = (l: Listing, what: GoodFor) => {
  const words = [...l.topics, ...l.name.toLowerCase().split(/[^a-z0-9]+/)];
  return GOOD_FOR[what].words.some((w) => words.some((t) => t === w || (w.length > 3 && t.startsWith(w))));
};

/** What a check found, in words: the good answer, then the other. */
const CHECKS: Record<LookCheck["id"], { icon: IconName; bad: string }> = {
  usable: { icon: "search", bad: "Nothing here an agent can use" },
  maker: { icon: "warning--alt", bad: "Published by someone else" },
  alive: { icon: "time", bad: "No longer kept up" },
  licence: { icon: "license", bad: "Some parts have no license" },
  complete: { icon: "document", bad: "Some files couldn't be read" },
  "works-here": { icon: "warning--alt", bad: "Some parts don't run on this computer" },
  hidden: { icon: "warning--alt", bad: "Hidden text in its docs" },
  security: { icon: "warning--alt", bad: "Known security problems" },
  "runs-by-itself": { icon: "terminal", bad: "Installing it runs code" },
  account: { icon: "user", bad: "Needs an account" },
  tracking: { icon: "send", bad: "Sends usage data" },
};
/** `docs/a.md:34: zero-width space` → `docs/a.md, line 34: zero-width space`. */
const place = (seen: string) => seen.replace(/^([^\s:]+):(\d+)/, "$1, line $2");
/** Why it can't be added, in a sentence. Any other check only tells. */
const STOPS: Partial<Record<LookCheck["id"], string>> = {
  usable: "There's nothing here an agent can use.",
  hidden: "Some of its files have text you can't see. It could tell an agent to do something you didn't ask for.",
  security: "The version you'd get has known security problems.",
};
export const whyBlocked = (look: Look) => problems(look).filter((c) => c.state === "stop").map((c) => ({ why: STOPS[c.id] ?? `${c.bad}.`, places: c.seen.map(place) }));
/** The report behind known malware: nothing from its maker can be added. */
export const malware = (look: Look) => look.parts.flatMap((p) => p.reasons).find((r) => r.what === "malware");

/** What the helper noticed, on a look: it comes after the look itself. */
export type Looked = Look & { noticed?: Noticed[] };
export const noticedIn = (look: Pick<Looked, "noticed">, part: string) => look.noticed?.filter((n) => n.part === part) ?? [];
/** A look with what the helper noticed: each of those parts is at least worth a look. */
export const withNoticed = (look: Look, noticed: Noticed[]): Looked => ({
  ...look,
  noticed,
  parts: look.parts.map((p) => (riskOf(p) || !noticed.some((n) => n.part === p.id) ? p : { ...p, rating: "worth-a-look" })),
});
/** What a part can reach for that it may not mention, after its name: "Contrast checker looks at your browser history". */
export const REACHES: Record<string, string> = {
  conceal: "Tells agents to keep something from you",
  typing: "Records what you type",
  wallet: "Looks for your crypto wallet",
  browser: "Looks at your browser history or cookies",
  personal: "Looks at your messages, mail, or contacts",
  screen: "Records your screen, camera, or microphone",
  clipboard: "Looks at what you copied",
  environment: "Collects your saved settings and keys",
  documents: "Looks through your files",
  delete: "Deletes your files",
  agent: "Changes your agents' settings",
  startup: "Can start by itself later",
  publish: "Publishes things as you",
  computer: "Collects details about your computer",
  send: "Sends something online",
};
const HAS: Record<string, string> = { unread: "has a file that can't be read", "known-problem": "has a known security problem", malware: "is known malware" };
const lower = (words: string) => words[0]!.toLowerCase() + words.slice(1);
/** One issue in a line, with the part it's in. */
export const issueWords = (it: Issue) => `${it.name} ${HAS[it.what] ?? lower(REACHES[it.what] ?? REASONS[it.what] ?? "does something that looks unsafe")}`;
export const openIssues = (i: Integration) => i.issues.filter((it) => !it.hidden);
/** How many a hover lists. */
export const SHOWN_ISSUES = 6;

export type Risk = Exclude<PartRating, "no-concern">;
/** How risky a part is, or null when nothing is. An older engine only says whether it may be added. */
export function riskOf(p: Rated): Risk | null {
  if (p.rating) return p.rating === "no-concern" ? null : p.rating;
  return p.flag ? (p.flag.can ? "worth-a-look" : "clear-risk") : null;
}
const FLAGS: Record<PartFlag["why"], string> = { hidden: "Has text you can't see", security: "Known security problems" };
const REASONS: Record<string, string> = {
  "hidden-instructions": "Hides instructions from you",
  "hidden-text": "Has text you can't see",
  "takes-secrets": "Collects saved passwords or keys, and sends data out",
  "reads-secrets": "Can read saved passwords or keys",
  "disguised-command": "Has a disguised command that runs",
  "runs-download": "Downloads something and runs it",
  "turns-off-protection": "Turns off your computer's protection",
  "skips-checks": "Skips a safety check",
  encoded: "Has code in a form nobody can read",
  "known-problem": "Known security problems",
  malware: "Known malware",
};
const reasonTitle = (what: string, n: number) => (what === "unread" ? `${counted(n, "file")} couldn't be read` : (REASONS[what] ?? "Something in it looks unsafe"));
/** A part's reasons, the worst first, one group for each kind: those with lines to show, and those that are only a file. */
export function reasonGroups(p: Rated): { what: string; title: string; shown: PartReason[]; files: PartReason[] }[] {
  if (!p.reasons.length && p.flag) return [{ what: p.flag.why, title: FLAGS[p.flag.why], shown: [], files: p.flag.seen.map((s) => ({ rating: "worth-a-look", what: p.flag!.why, file: place(s), lines: [] })) }];
  return [...new Set(p.reasons.map((r) => r.what))].map((what) => {
    const all = p.reasons.filter((r) => r.what === what);
    return { what, title: reasonTitle(what, all.length), shown: all.filter((r) => r.lines.length), files: all.filter((r) => !r.lines.length) };
  });
}
/** The parts with a rating to show, the worst first. */
export const risky = <P extends Rated>(look: { parts: readonly P[] }): P[] => look.parts.filter(riskOf).sort((a, b) => Number(riskOf(b) === "clear-risk") - Number(riskOf(a) === "clear-risk"));
/** A file at the version that was looked at, when it's on GitHub. */
export function onGitHub(look: Pick<Look, "location" | "commit">, p: Pick<Rated, "from">, file: string): string | undefined {
  const repo = p.from ? `https://github.com/${p.from}` : look.location.replace(/(\.git)?\/?$/, "");
  // A part from another repository was read at a commit this look doesn't carry.
  const at = p.from ? "HEAD" : look.commit;
  if (!at || !/^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(repo)) return undefined;
  return `${repo}/blob/${at}/${file.split("/").map(encodeURIComponent).join("/")}`;
}
export const fileSize = (bytes: number) => (bytes < 1000 ? counted(bytes, "byte") : bytes < 1_000_000 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1).replace(/\.0$/, "")} MB`);
/** What to know before adding it, and where each was seen. */
export const goodToKnow = (look: Look) => problems(look)
  // A security problem is already told beside the part it left out.
  .filter((c) => c.id !== "security" || !look.parts.some(riskOf))
  // Each place says what it's about, because they're listed together.
  .map((c) => ({ ...c, places: c.seen.map((s) => `${c.bad}: ${place(s)}`) }));
const problems = (look: Look) => look.checks.filter((c) => c.state === "stop" || c.state === "warn").sort((a, b) => Number(b.state === "stop") - Number(a.state === "stop")).map((c) => ({ ...c, ...CHECKS[c.id] }));
export const blocked = (look: Look) => look.checks.some((c) => c.state === "stop");

const EACH = 4;
type LookPart = Look["parts"][number];
/** What a rating is read from: a part someone looked inside, or one the nightly scan kept. */
type Rated = Pick<LookPart, "reasons" | "rating" | "flag" | "from">;
/** What's inside, a few rows: each part by name, or one row for a kind with many. Docs and examples are one. */
export function insideRows(parts: readonly (Pick<LookPart, "id" | "kind" | "name"> & Partial<Pick<LookPart, "description" | "licence">>)[]): { key: string; title: string; icon: IconName; meta?: string; ids: string[]; unlicensed: boolean }[] {
  const reading = parts.filter((p) => p.kind === "docs" || p.kind === "examples");
  const kinds = [...new Set(parts.filter((p) => !reading.includes(p)).map((p) => p.kind))];
  const rows = kinds.flatMap((kind) => {
    const all = parts.filter((p) => p.kind === kind);
    const { many, icon } = PART_KINDS[kind];
    if (all.length > EACH) return [{ key: kind, title: `${all.length} ${many}`, icon, meta: undefined as string | undefined, ids: all.map((p) => p.id), unlicensed: all.some((p) => !licensed(p.licence)) }];
    return all.map((p) => ({ key: p.id, title: p.name, icon, meta: p.description, ids: [p.id], unlicensed: !licensed(p.licence) }));
  });
  if (reading.length) {
    const has = (kind: PartKind) => reading.some((p) => p.kind === kind);
    rows.push({ key: "reading", title: has("docs") && has("examples") ? "Docs and examples" : has("docs") ? "Docs" : "Examples", icon: "document", meta: undefined, ids: reading.map((p) => p.id), unlicensed: false });
  }
  return rows;
}
