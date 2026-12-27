import type { ChatMessage, Gateway } from "../gateway";
import { quoteData } from "../prompt/quote";

/**
 * Conversations are always named for you (T1.3; teardown E.1, rules 1–3 and 6). After the first real exchange,
 * one nobody has named gets a name from its work if it has any (its task's title), else a short title a model
 * writes from that exchange, else its first words. A person's own name always wins and is never replaced.
 */

const MAX_WORDS = 7;
const MAX_CHARS = 60;
/** A title is a handful of words; anything longer means the model ignored the brief. */
const MAX_MODEL_TITLE = 80;
const TITLE_TIMEOUT_MS = 8_000;

/** A short title from text a person wrote: the first sentence, no markdown or links, a few words. */
export function titleFromText(text: string): string {
  const firstLine =
    text
      .replace(/```[\s\S]*?```/g, " ")
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  const plain = firstLine
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[`*_#>[\]()]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentence = plain.split(/(?<=[.?!])\s/)[0] ?? plain;
  const words = sentence.replace(/[.?!:;,]+$/, "").split(" ").filter(Boolean).slice(0, MAX_WORDS);
  let title = words.join(" ");
  if (title.length > MAX_CHARS) title = `${title.slice(0, MAX_CHARS - 1).replace(/\s+\S*$/, "")}…`;
  return title ? title[0]!.toUpperCase() + title.slice(1) : "";
}

/** Cleans what a model wrote into one title line, or null if it isn't one. */
export function cleanModelTitle(raw: string): string | null {
  const line = raw
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean);
  if (!line) return null;
  const title = line
    .replace(/^(title|name)\s*:\s*/i, "")
    .replace(/^["'“‘]+|["'”’.]+$/g, "")
    .trim();
  if (!title || title.length > MAX_MODEL_TITLE || /<\s*\/?\s*quoted-data/i.test(title)) return null;
  return title.length > MAX_CHARS ? `${title.slice(0, MAX_CHARS - 1).replace(/\s+\S*$/, "")}…` : title;
}

const NAMING_RULE =
  "Name this conversation for a list of chats, in 2 to 6 plain words, the way a person would label a folder. " +
  "Say what it is about, not what was asked. No quotes, no full stop, nothing else.";

/** A title written by a model from the first exchange. Both turns are quoted, so text in them can't steer it. */
export async function modelTitle(gateway: Gateway, alias: string, firstAsk: string, firstAnswer: string, localOnly: boolean): Promise<string | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TITLE_TIMEOUT_MS);
  try {
    const messages: ChatMessage[] = [
      { role: "system", content: NAMING_RULE },
      { role: "user", content: `${quoteData("first message", firstAsk.slice(0, 2000))}\n${quoteData("the first answer", firstAnswer.slice(0, 2000))}` },
    ];
    const stream = await gateway.stream(alias, messages, abort.signal, { localOnly, thinking: false, helper: "first" });
    let text = "";
    for await (const chunk of stream.chunks) if ("text" in chunk) text += chunk.text;
    return cleanModelTitle(text);
  } catch {
    // Naming is a nicety: a failure falls back to the first words, never to an error the person sees.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type NamingInput = {
  /** The title of a task started from this conversation, if any (E.1, rule 2: name from the work). */
  taskTitle: string | null;
  firstAsk: string;
  firstAnswer: string;
  alias: string;
  localOnly: boolean;
};

/** The name a conversation gets, in E.1's order. Never empty while the first message has a word in it. */
export async function nameFor(gateway: Gateway | null, input: NamingInput): Promise<string> {
  if (input.taskTitle?.trim()) return input.taskTitle.trim().slice(0, MAX_CHARS);
  const written = gateway ? await modelTitle(gateway, input.alias, input.firstAsk, input.firstAnswer, input.localOnly) : null;
  return written ?? titleFromText(input.firstAsk);
}
