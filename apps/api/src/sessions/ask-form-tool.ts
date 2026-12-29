import { ASK_FORM_TOOL, AskForm, readAskForm } from "@warpcore/contracts/ask-form";
import { z } from "zod";
import type { ChatTool } from "./replies";

const DESCRIPTION = [
  "Ask the person for a few details at once, as a small form drawn in your message, instead of a paragraph of questions.",
  "Use it when you need two or more specific details to go on (a task's repo and branch, a reminder's time and wording), never for a single question: ask_person does that.",
  "Don't use it for one open question you can just ask, or for anything you can work out yourself.",
  "Fields: text (one line, or several with multiline), select (one of many), radio (one of a few), checkbox, toggle (a yes or no), choice (2 to 4 one-click options, one recommended).",
  "After calling it, write at most one short sentence and stop. The person's answers arrive as their next message.",
].join(" ");

/** The parameters, from the same schema the answer is read with, so the two can't disagree. */
const { $schema: _dialect, ...PARAMETERS } = z.toJSONSchema(AskForm, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;

/**
 * The ask form (docs/a2ui-catalog.md): the model sends a form, the app draws it from Unicron parts in the message,
 * and the person's answers come back as their next message. Nothing waits here, so a reply never hangs on a person,
 * and a restart loses nothing: the form is kept on the message (`keepCall`) and drawn from there.
 */
export function askFormTool(): ChatTool {
  return {
    name: ASK_FORM_TOOL,
    here: true,
    description: DESCRIPTION,
    parameters: PARAMETERS,
    keepCall: (args) => readAskForm(parse(args)) !== null,
    async run(args) {
      const form = readAskForm(parse(args));
      if (!form) return JSON.stringify({ shown: false, reason: "The form needs a title and at least one field the catalog knows (text, select, radio, checkbox, toggle, choice)." });
      return JSON.stringify({ shown: true, fields: form.fields.length, next: "Write at most one short sentence, then stop. The answers come as the person's next message." });
    },
  };
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return null;
  }
};
