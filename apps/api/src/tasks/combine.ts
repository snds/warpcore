import { type ChangeCombined, type Combined, type LeftOutLine, skillTitle } from "@warpcore/contracts";
import { applyHunks, type FilePatch, parsePatch, PatchError } from "./apply";
import { addFile, changeFile, MOVED_ON } from "./edit-line";

/**
 * Two skills made into one (canvas approved 2026-12-31, SEA-198). An agent writes the new skill. What each original lost
 * isn't its word: it's worked out here, line by line, from the files themselves, so nothing can go missing unsaid. The
 * agent's note only says why.
 */

export const NOTE = "LEFT-OUT.md";
const SAME = "Still covered";
const CHOSE = "You chose: ";
const BACK = "Put back";
const LEFT = "You left it out";
const ARCHIVE = /(^|\/)[_.]?(archived?|attic|retired)\//i;

export const COMBINE_PLAN = (skills: readonly string[]) => [skills.length === 2 ? "Read both skills" : "Read the skills", "Write one skill", "Check nothing was lost by accident"];

/** What the agent is told beside the person's request. */
export function combineBrief(skills: readonly string[]): string {
  const [first, ...others] = skills as [string, ...string[]];
  const last = others.at(-1)!;
  const example = `${skillTitle(first)}) | Newest change first (${skillTitle(last)}`;
  return [
    "How to combine them:",
    `- Each skill is a folder in this repo with a SKILL.md, usually 03-skills/<name>/SKILL.md. Read all of them whole first.`,
    `- Write the one skill in ${first}'s own file, under the same name, so whatever asks for it keeps working. Its description has to cover what every one of them is for.`,
    "- Keep their lines word for word wherever you can. A line you reword counts as left out.",
    `- When two rules disagree, never pick. Ask, one disagreement at a time, with each rule and the skill it's from, like this: NEEDS_INPUT: These two disagree. Which one should it follow? [options: Biggest change first (${example})]`,
    `- Put every original away unchanged, and ${first} as it was before you changed it, the way this repo retires files. If it has no way of its own, use _archive/skills/<name>/SKILL.md. ${others.join(" and ")} must no longer be where skills are found.`,
    `- Beside ${last} as you put it away, write ${NOTE}. This file is part of the work. It lists every line of each original that isn't word for word in the new skill, and why, in exactly this form:`,
    `## ${first}\n- <the line, as it was>\n  - ${SAME}\n- <another line>\n  - ${CHOSE}<the line that's in the new skill instead>\n## ${last}\n- <another line>\n  - <why, in under eight plain words, such as: The file it names is gone>`,
    "- Follow this repo's own rules for skills, and run its checks.",
    "Before you write anything, stop and ask if one of these is so, in exactly these words, with the skill's own name:",
    `- One isn't in the repo: NEEDS_INPUT: ${skillTitle(last)} isn't in your workspace anymore [options: Pick another skill* | Keep what you have]`,
    `- A name with a colon in it belongs to an integration. Read it with read_skill: NEEDS_INPUT: ${skillTitle(last)} belongs to an integration, so it can't be changed [options: Make my own combined copy* | Keep both]`,
    "- They do different jobs, and one skill would do both worse: NEEDS_INPUT: These do different jobs, so combining would make both worse [options: Keep both* | Combine anyway]",
    "If the person keeps them as they are, change nothing and say so in one sentence.",
  ].join("\n");
}

type Read = (path: string) => Promise<string | null>;
const bodyOf = (text: string) => text.replace(/\r\n?/g, "\n").replace(/^---\n[\s\S]*?\n---[ \t]*(\n|$)/, "");
/** A line by its words alone, however it's marked up. Empty: it says nothing of its own, such as a rule or a fence. */
export const wordsOf = (line: string) => (/^\s*(#|```|~~~|[-*_|:\s]+$)/.test(line) ? "" : line.replace(/^\s*(?:>\s*)*(?:[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/, "").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim().replace(/[.;,:]$/, "").toLowerCase());
const shown = (line: string) => line.replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/, "").trim();
const linesOf = (text: string) => bodyOf(text).split("\n").filter((it) => wordsOf(it));

/** The note's reasons, by the line each is for. */
function reasonsIn(note: string): Map<string, string> {
  const out = new Map<string, string>();
  let line = "";
  for (const raw of note.split("\n")) {
    const inner = /^\s{2,}[-*]\s+(.+)$/.exec(raw);
    if (inner && line) out.set(line, inner[1]!.trim().slice(0, 300));
    else if (/^[-*]\s/.test(raw)) line = wordsOf(raw);
    else if (raw.startsWith("#")) line = "";
  }
  return out;
}

type Original = { name: string; path: string; text: string; away: boolean };
type Parts = { path: string; after: string; originals: Original[]; note: string | null; reasons: Map<string, string> };

async function partsOf(skills: readonly string[], diff: string, read: Read): Promise<Parts | null> {
  const patches = diff
    .split(/^(?=diff --git )/m)
    .flatMap((block): FilePatch[] => {
      try {
        return block.startsWith("diff --git ") ? parsePatch(block) : [];
      } catch {
        return [];
      }
    });
  const text = async (it: FilePatch) => applyHunks(it.change === "added" ? null : await read(it.fromPath), it);
  const originals: Original[] = [];
  for (const full of skills) {
    const name = full.split(":").at(-1)!;
    const own = (path: string) => path.endsWith(`/${name}/SKILL.md`) && !ARCHIVE.test(path);
    const patch = full.includes(":") ? undefined : patches.find((it) => it.change !== "added" && own(it.fromPath));
    const path = patch?.fromPath ?? `03-skills/${name}/SKILL.md`;
    // One that's gone says all it had in the diff itself.
    const was = (await read(path)) ?? (patch?.change === "deleted" ? patch.hunks.flatMap((it) => it.lines.map((line) => line.text)).join("\n") : null);
    if (was !== null) originals.push({ name: full, path, text: was, away: patch !== undefined });
  }
  const live = patches.filter((it) => it.change !== "deleted" && it.path.endsWith("/SKILL.md") && !ARCHIVE.test(it.path));
  const made = originals.map((one) => live.find((it) => it.path === one.path)).find(Boolean) ?? live[0];
  const after = made && (await text(made).catch(() => null));
  if (!made || !after || !originals.length) return null;
  const note = patches.find((it) => it.change !== "deleted" && it.path.split("/").at(-1) === NOTE);
  return { path: made.path, after, originals, note: note?.path ?? null, reasons: reasonsIn((note && (await text(note).catch(() => null))) ?? "") };
}

function leftOf({ after, reasons }: Pick<Parts, "after" | "reasons">, original: Original): LeftOutLine[] {
  const now = new Set(linesOf(after).map(wordsOf));
  const seen = new Set<string>();
  return linesOf(original.text).flatMap((line): LeftOutLine[] => {
    const words = wordsOf(line);
    const why = reasons.get(words) ?? null;
    const back = why === BACK && now.has(words);
    if (seen.has(words) || (now.has(words) && !back)) return [];
    seen.add(words);
    const over = why?.startsWith(CHOSE) ? wordsOf(why.slice(CHOSE.length)) : null;
    const reason = why === BACK && !back ? null : why;
    return [{ text: shown(line), why: reason, kind: /^still covered/i.test(reason ?? "") ? "same" : over !== null ? "chosen" : "other", swaps: over !== null && now.has(over), back }];
  });
}

/** Null: there's no combined skill among these changes. */
export async function readCombined(skills: readonly string[], diff: string, read: Read): Promise<Combined | null> {
  const parts = await partsOf(skills, diff, read);
  if (!parts) return null;
  const { path, after, originals, reasons } = parts;
  const had = originals.map((it) => ({ name: it.name, lines: new Set(linesOf(it.text).map(wordsOf)) }));
  const picked = new Set([...reasons.values()].filter((it) => it.startsWith(CHOSE)).map((it) => wordsOf(it.slice(CHOSE.length))));
  return {
    name: path.split("/").at(-2)!,
    path,
    kept: linesOf(after).length,
    lines: bodyOf(after)
      .split("\n")
      .filter((it) => wordsOf(it) || /^#+\s/.test(it))
      .map((line) => {
        const heading = /^#+\s/.test(line);
        const words = wordsOf(line);
        return { text: heading ? line.replace(/^#+\s+/, "") : shown(line), heading, from: heading ? [] : had.filter((it) => it.lines.has(words)).map((it) => it.name), chosen: !heading && picked.has(words) };
      }),
    originals: originals.map((it) => ({ name: it.name, path: it.path, away: it.away, left: leftOf(parts, it) })),
  };
}

const noteText = (parts: Parts) =>
  `# What was left out\n${parts.originals
    .map((it) => ({ name: it.name, left: leftOf(parts, it) }))
    .filter((it) => it.left.length)
    .map(({ name, left }) => `\n## ${name}\n\n${left.map((line) => `- ${line.text}\n  - ${line.back ? BACK : (line.why ?? "No reason given")}`).join("\n")}\n`)
    .join("")}`;

/** The same changes with a line put back, or left out again, and the note saying so. */
export async function changeCombined(skills: readonly string[], diff: string, read: Read, { skill, text, back }: ChangeCombined): Promise<{ diff: string; files: { path: string; before: string; after: string }[] }> {
  const parts = await partsOf(skills, diff, read);
  const original = parts?.originals.find((it) => it.name === skill);
  const words = wordsOf(text);
  const line = original && leftOf(parts!, original).find((it) => wordsOf(it.text) === words);
  if (!parts || !original || !line || line.back === back) throw new PatchError(MOVED_ON);
  const theirs = original.text.replace(/\r\n?/g, "\n").split("\n");
  const at = theirs.findIndex((it) => wordsOf(it) === words);
  const skillFile = await changeFile(diff, parts.path, read, (before) => {
    const lines = before.split("\n");
    const find = (wanted: string) => (wanted ? lines.findIndex((it) => wordsOf(it) === wanted) : -1);
    if (!back) {
      lines.splice(find(words), 1);
      return lines.join("\n");
    }
    if (line.swaps) {
      const over = wordsOf(line.why!.slice(CHOSE.length));
      const place = find(over);
      parts.reasons.set(over, `${CHOSE}${line.text}`);
      parts.reasons.delete(words);
      lines.splice(place, 1, theirs[at]!);
      return lines.join("\n");
    }
    // After the line it used to follow, where that's still here. Else at the end.
    let place = -1;
    for (let near = at - 1; near >= 0 && place < 0; near--) place = find(wordsOf(theirs[near]!));
    while (place < 0 && lines.at(-1) === "") lines.pop();
    lines.splice(place < 0 ? lines.length : place + 1, 0, theirs[at]!);
    return `${lines.join("\n").replace(/\n$/, "")}\n`;
  });
  if (!line.swaps || !back) parts.reasons.set(words, back ? BACK : LEFT);
  const files = [{ path: parts.path, before: skillFile.before, after: skillFile.after }];
  const note = noteText({ ...parts, after: skillFile.after });
  if (!parts.note) {
    const beside = `_archive/skills/${skills.at(-1)!.split(":").at(-1)}/${NOTE}`;
    return { diff: addFile(skillFile.diff, beside, note), files: [...files, { path: beside, before: "", after: note }] };
  }
  const noted = await changeFile(skillFile.diff, parts.note, read, () => note);
  return { diff: noted.diff, files: [...files, { path: parts.note, before: noted.before, after: noted.after }] };
}
