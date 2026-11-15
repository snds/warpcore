/** Reading the fenced `html` blocks out of a model's Markdown, without drawing anything. */

/** A page's own name: its `<title>`, or "Page". */
export function pageTitle(source: string): string {
  return /<title[^>]*>([^<]*)<\/title>/i.exec(source)?.[1]?.trim() || "Page";
}

/** How many lines a block has, its last newline not counted. */
export function lineCount(source: string): number {
  const body = source.replace(/\n$/, "");
  return body === "" ? 0 : body.split("\n").length;
}

export type HtmlBlockInText = { source: string; title: string; lines: number; closed: boolean };

const FENCE = /^[ \t]*(?:[-*+]\s+|\d+[.)]\s+|>\s*)*(`{3,}|~{3,})[ \t]*([^\s`]*)[^\n]*$/;

/**
 * The fenced `html` blocks of a model's text, in order, as Markdown reads them: an open fence closes
 * on the same character, at least as long. A block still open at the end (a reply being written) is
 * kept, as Markdown keeps it, with `closed: false`. Other fenced blocks are skipped whole, so an
 * html fence shown inside one isn't counted.
 */
export function htmlBlocksIn(markdown: string): HtmlBlockInText[] {
  const blocks: HtmlBlockInText[] = [];
  const lines = markdown.split("\n");
  let open: { fence: string; html: boolean; body: string[] } | null = null;
  for (const line of lines) {
    if (open) {
      const close = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1]![0] === open.fence[0] && close[1]!.length >= open.fence.length) {
        if (open.html) {
          const source = open.body.join("\n");
          blocks.push({ source, title: pageTitle(source), lines: lineCount(source), closed: true });
        }
        open = null;
      } else open.body.push(line);
      continue;
    }
    const start = FENCE.exec(line);
    if (start) open = { fence: start[1]!, html: start[2]!.toLowerCase() === "html", body: [] };
  }
  if (open?.html) {
    const source = open.body.join("\n");
    blocks.push({ source, title: pageTitle(source), lines: lineCount(source), closed: false });
  }
  return blocks;
}
