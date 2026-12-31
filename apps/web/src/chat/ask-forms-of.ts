import type { Message, ToolCall } from "@warpcore/contracts";

/** The tool's name, as `ASK_FORM_TOOL` in the contracts, spelled here so the first download stays small. */
const ASK_FORM = "ask_form";

/** The call that asks the person one question, `ASK_PERSON_TOOL`, `SIGN_IN_TOOL`, `CONNECT_TOOL` or `OFFER_SKILLS_TOOL` in the contracts, picked out the same way. */
export const questionCallOf = (message: Message): ToolCall | undefined => message.toolCalls?.find((call) => call.name === "ask_person" || call.name === "sign_in_to_integration" || call.name === "ask_to_connect" || call.name === "offer_skills");

/** The calls that brought others in, `BRING_IN_TOOL` in the contracts. */
export const crewCallsOf = (message: Message): ToolCall[] => (message.toolCalls ?? []).filter((call) => call.name === "bring_in");

/** The call that planned a goal shared with other projects, `GOAL_TOOL` in the contracts. */
export const goalCallOf = (message: Message): ToolCall | undefined => message.toolCalls?.find((call) => call.name === "propose_goal");

/** The call that offered one more part for it, `GOAL_ADD_TOOL`. */
export const goalAddCallOf = (message: Message): ToolCall | undefined => message.toolCalls?.find((call) => call.name === "add_to_goal");

/** The call that drafted a factory or ran one, `FACTORY_TOOL` and `FACTORY_RUN_TOOL`. */
export const factoryCallOf = (message: Message): ToolCall | undefined => message.toolCalls?.find((call) => call.name === "make_factory" || call.name === "run_factory");

/** The calls that added an expert, `ADD_EXPERT_TOOL`. */
export const addedExpertsOf = (message: Message): ToolCall[] => (message.toolCalls ?? []).filter((call) => call.name === "add_expert");

/** The call that asks whether a term meant an integration, `NEAR_MISS_CALL` in the contracts. */
export const nearMissCallOf = (message: Message): ToolCall | undefined => message.toolCalls?.find((call) => call.name === "integration_near_miss");

/**
 * The ask forms a reply sent. Only the calls are picked out here: the card reads each one through the catalog
 * when it loads, and draws nothing for one it can't read. Kept apart from the card, so a chat without forms never
 * loads the form's parts (the radios, boxes and switches stay out of the first download).
 */
export function askFormsOf(message: Message): ToolCall[] {
  return (message.toolCalls ?? []).filter((call) => call.name === ASK_FORM);
}
