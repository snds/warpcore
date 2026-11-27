/**
 * A conversation moved into a project arrives in the project's chat as one message: a line naming it, then the
 * conversation in a quoted-data envelope for the model (apps/api projects/continue.ts). People see the line and
 * the conversation, never the envelope's tags.
 */
const HANDOFF = /^Brought in from a conversation: "([\s\S]*?)"\.[^\n]*\n\n<quoted-data source="handoff packet"[^>]*>\n([\s\S]*)\n<\/quoted-data>\s*$/;

export type Handoff = { title: string; body: string };

/** The moved conversation's title and text, or null when the message is anything else. */
export function handoffParts(content: string): Handoff | null {
  const found = HANDOFF.exec(content);
  if (!found) return null;
  // The envelope escapes a tag-like `<` inside the text as `&lt;`; show it as it was written.
  return { title: found[1]!, body: found[2]!.replace(/&lt;/g, "<") };
}
