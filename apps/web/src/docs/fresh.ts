/**
 * Docs made here, this session, to open ready to type in (U-16): whoever makes one marks it, and the reader takes
 * the mark once. `text` is Markdown to start it with (a reply opened as a doc).
 */
const fresh = new Map<string, { text?: string }>();
export const markFresh = (docId: string, text?: string) => void fresh.set(docId, { text });
export function takeFresh(docId: string): { text?: string } | null {
  const mark = fresh.get(docId) ?? null;
  fresh.delete(docId);
  return mark;
}

/** A reply as a doc: its first `#` line is the title, and the rest is the text. */
export function docFrom(markdown: string): { title: string | null; text: string } {
  const found = /^\s*#\s+(.+?)\s*#*\s*(?:\n|$)/.exec(markdown);
  if (!found) return { title: null, text: markdown.trim() };
  return { title: found[1]!.replace(/[*_`]/g, "").trim().slice(0, 200) || null, text: markdown.slice(found[0].length).trim() };
}
