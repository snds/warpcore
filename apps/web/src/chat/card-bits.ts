import type { ToolCall } from "@warpcore/contracts";
import { messageBox } from "./message-box";

/** What the reply's call keeps. Null for one that wasn't taken on, which still has the model's own words in it. */
export function keptIn<K extends string>(call: ToolCall, ...keys: K[]): Record<K, string> | null {
  try {
    const it = JSON.parse(call.arguments) as Record<K, unknown>;
    return keys.every((key) => typeof it[key] === "string") && !("instructions" in it) ? (it as Record<K, string>) : null;
  } catch {
    return null;
  }
}

/** To the message box, with something to finish. */
export function toBox(kept: string | null) {
  // Once the box has the words.
  requestAnimationFrame(() => {
    const box = messageBox(kept);
    box?.focus();
    box?.setSelectionRange?.(box.value.length, box.value.length);
  });
}
