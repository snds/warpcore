import type { Session } from "@warpcore/contracts";
import { FactoryResponse, FactoryRunResponse, type AnswerStepRequest } from "@warpcore/contracts/project-asks";
import { apiRequest } from "./api";

// Apart from the card, so Home doesn't load what draws it.
export const MAKE = "Make it";
export const NOT_NOW = "Not now";
export const TRY_AGAIN = "Try again";
export const TAKE = "Take it as it is";

export const pressFactory = (id: string, press: "keep" | "decline") => apiRequest(FactoryResponse, `/factories/${id}/${press}`, {}).then((r) => r.factory);
export const pressRun = (id: string, press: string, body: object = {}) => apiRequest(FactoryRunResponse, `/factory-runs/${id}/${press}`, body).then((r) => r.run);

export type StepAsk = NonNullable<NonNullable<Session["factoryAsk"]>["run"]>;
/** What a run asks the person, as a question with its choices. */
export const questionOf = (run: StepAsk) =>
  run.found === null
    ? { question: run.title, choices: run.choices.map((label) => ({ label, what: "" })), recommended: run.choices.length === 1 ? run.choices[0] : undefined }
    : { question: `${run.subject} didn’t pass the check`, choices: [TRY_AGAIN, TAKE].map((label) => ({ label, what: "" })), recommended: TRY_AGAIN };

/** Their own words go back to whoever made it. */
export function answerStep(run: StepAsk, said: AnswerStepRequest) {
  const step = `steps/${run.step}`;
  if (run.found !== null && "choice" in said) return pressRun(run.id, `${step}/${said.choice === TAKE ? "take" : "retry"}`);
  return pressRun(run.id, `${step}/answer`, said);
}
