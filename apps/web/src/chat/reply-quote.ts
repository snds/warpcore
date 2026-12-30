/**
 * Reply (TH.8): a quote of a message, or of the words selected in it, put over the composer as one
 * line with ×, and sent as a Markdown quote ahead of what's typed. A quote names who said it.
 */
export type Quote = { who: string; text: string; /** The quoted message: sent as a link, not pasted (pi-desktop's lesson). */ id?: string };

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

/** The quoted words, cut to `QUOTE_CHARS` at a word. */
export function excerptOf(quote: Quote): string {
  const text = quote.text.trim();
  if (text.length <= QUOTE_CHARS) return text;
  const cut = text.slice(0, QUOTE_CHARS);
  const space = cut.lastIndexOf(" ");
  return `${(space > QUOTE_CHARS / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * What's sent, and how: a quote of a message goes as a link beside the words (`replyTo`), which the server
 * keeps apart and gives the model as a quote. One with no message to link (older drafts) is pasted as Markdown.
 */
export function outgoing(quote: Quote | null, typed: string): { content: string; replyTo?: { id: string; excerpt: string } } {
  if (quote?.id) return { content: typed, replyTo: { id: quote.id, excerpt: excerptOf(quote) } };
  return { content: withQuote(quote, typed) };
}

/** The quote pasted ahead of the message as Markdown, then a blank line and the message. */
export function withQuote(quote: Quote | null, content: string): string {
  if (!quote) return content;
  const text = excerptOf(quote);
  const quoted = text
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
  return `${quoted}\n\n${content}`;
}

/**
 * A sent reply, split back into its quote and the words typed under it, so the bubble shows the quote as a
 * quote, not as Markdown. A `>` that came back escaped (`&gt;`) counts too. Null when it starts with no quote.
 */
export function quotedParts(content: string): { quote: string; body: string } | null {
  const lines = content.split("\n");
  const isQuote = (line: string) => /^(>|&gt;)( |$)/.test(line);
  let at = 0;
  while (at < lines.length && isQuote(lines[at]!)) at++;
  if (at === 0 || lines[at]?.trim() !== "") return null;
  const quote = lines
    .slice(0, at)
    .map((line) => line.replace(/^(>|&gt;) ?/, ""))
    .join("\n")
    .trim();
  const body = lines.slice(at + 1).join("\n").trim();
  return quote && body ? { quote, body } : null;
}

/** What a project's chat gave its thread, without the marks that tell a model which words are another project's. */
export const withoutMarks = (content: string) => content.replace(/<\/?quoted-data[^>]*>\n?/g, "").trim();
