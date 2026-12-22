import type { ChatMessage, Gateway } from "../gateway";
import { quoteData } from "../prompt/quote";

/**
 * pi-desktop's suggested next steps (FaqFirebase's version): after a reply, up to three short messages the person
 * might send next. Tapping one fills the box and never sends, so nothing acts without the person. Written by the
 * reply's own alias with thinking off, from the last exchange, both turns quoted so their text can't steer it.
 */
export const NEXT_STEPS = 3;
const MAX_CHARS = 80;
const TIMEOUT_MS = 10_000;

export const NEXT_STEPS_RULE =
  "Suggest up to 3 short messages the person might send next in this conversation, each under 12 words, in their voice. " +
  "One per line, no numbers, bullets or quotes. If nothing useful follows, write NONE.";

/** What the model wrote, as at most three clean lines. */
export function cleanNextSteps(raw: string): string[] {
  if (/^\s*none\s*$/i.test(raw)) return [];
  const seen = new Set<string>();
  const steps: string[] = [];
  for (const line of raw.split("\n")) {
    const step = line
      .trim()
      .replace(/^([-*•]|\d+[.)])\s*/, "")
      .replace(/^["'“‘]+|["'”’]+$/g, "")
      .trim();
    if (!step || step.length > MAX_CHARS || /quoted-data/i.test(step) || /^none$/i.test(step)) continue;
    const key = step.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    steps.push(step);
    if (steps.length === NEXT_STEPS) break;
  }
  return steps;
}

export async function writeNextSteps(gateway: Gateway, alias: string, ask: string, answer: string, localOnly: boolean): Promise<string[]> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const messages: ChatMessage[] = [
      { role: "system", content: NEXT_STEPS_RULE },
      { role: "user", content: `${quoteData("the person's message", ask.slice(-2000))}\n${quoteData("the reply", answer.slice(-3000))}` },
    ];
    const stream = await gateway.stream(alias, messages, abort.signal, { localOnly, thinking: false, helper: "last" });
    let text = "";
    for await (const chunk of stream.chunks) if ("text" in chunk) text += chunk.text;
    return cleanNextSteps(text);
  } catch {
    // A nicety: no suggestions, never an error.
    return [];
  } finally {
    clearTimeout(timer);
  }
}
