/**
 * Reply (TH.8): a quote of a message, or of the words selected in it, put over the composer as one
 * line with ×, and sent as a Markdown quote ahead of what's typed. A quote names who said it.
 */
export type Quote = { who: string; text: string };

/** The longest quote sent: enough to say which words are meant, never a whole long reply again. */
export const QUOTE_CHARS = 280;

/** Markdown and runs of space folded out, for the one line shown over the composer. */
export function quoteLine(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[`*_#>]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** What's sent: the quote, cut to `QUOTE_CHARS` at a word, as Markdown, then a blank line and the message. */
export function withQuote(quote: Quote | null, content: string): string {
  if (!quote) return content;
  let text = quote.text.trim();
  if (text.length > QUOTE_CHARS) {
    const cut = text.slice(0, QUOTE_CHARS);
    const space = cut.lastIndexOf(" ");
    text = `${(space > QUOTE_CHARS / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
  }
  const quoted = text
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
  return `${quoted}\n\n${content}`;
}
