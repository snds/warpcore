import { ASK_PERSON_TOOL, readQuestion } from "@warpcore/contracts/question";
import type { ChatTool } from "./replies";

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return null;
  }
};

/**
 * One question with choices (coordination canvas, "Answers"). Like the ask form, nothing waits here: the question is
 * kept on the message, and the answer is the person's next one, from whichever screen they press it on.
 */
export function askPersonTool(): ChatTool {
  return {
    name: ASK_PERSON_TOOL,
    here: true,
    description: [
      "Ask the person one question they can answer by pressing a choice. Use it when you can't go on without a decision that's theirs to make, and you can name 2 to 5 good answers.",
      "Don't use it for what you can find out or decide yourself, or for a question with no clear choices: ask that in words.",
      "They can always answer in their own words, so never add a choice like \"Something else\".",
      "Before calling it, say in a sentence or two what you found that makes it a question, but not the question itself. After calling it, stop.",
    ].join(" "),
    parameters: {
      type: "object",
      properties: {
        question: { type: "string", description: "One short question, clear to someone who hasn't read the rest." },
        choices: {
          type: "array",
          minItems: 2,
          maxItems: 5,
          items: { type: "object", properties: { label: { type: "string", description: "The answer, in one to five words." }, what: { type: "string", description: "What happens if they pick it, in under twelve words." } }, required: ["label"] },
        },
        recommended: { type: "string", description: "The label of the choice you'd pick, if there is one." },
      },
      required: ["question", "choices"],
    },
    written: true,
    ends: true,
    keepCall: (args) => readQuestion(parse(args)) !== null,
    async run(args) {
      return readQuestion(parse(args)) ? JSON.stringify({ shown: true, next: "Stop here. The answer comes as the person's next message." }) : JSON.stringify({ shown: false, reason: "It needs a question and at least two different choices, each under 40 characters." });
    },
  };
}
