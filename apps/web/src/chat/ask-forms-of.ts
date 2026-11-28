import type { Message, ToolCall } from "@warpcore/contracts";

/** The tool's name, as `ASK_FORM_TOOL` in the contracts, spelled here so the first download stays small. */
const ASK_FORM = "ask_form";

/**
 * The ask forms a reply sent. Only the calls are picked out here: the card reads each one through the catalog
 * when it loads, and draws nothing for one it can't read. Kept apart from the card, so a chat without forms never
 * loads the form's parts (the radios, boxes and switches stay out of the first download).
 */
export function askFormsOf(message: Message): ToolCall[] {
  return (message.toolCalls ?? []).filter((call) => call.name === ASK_FORM);
}
