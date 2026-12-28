import { describe, expect, it } from "vitest";
import { AnswerQuestionRequest, questionIn, readQuestion } from "./question";

describe("one question for the person", () => {
  it("reads what a model wrote, without its own Something else", () => {
    expect(readQuestion({ question: " Where to? ", choices: ["Settings", { label: "Help", what: "Explains it" }, "Settings", "something else", 4], recommended: "Nowhere" })).toEqual({ question: "Where to?", choices: [{ label: "Settings" }, { label: "Help", what: "Explains it" }] });
    expect(readQuestion({ question: "Which?", choices: ["a", "b", "c", "d", "e", "f"], recommended: "b" })).toMatchObject({ choices: { length: 5 }, recommended: "b" });
  });

  it("isn't a question without words and two choices", () => {
    for (const raw of [null, "Where?", {}, { question: "Where?" }, { question: "Where?", choices: ["Here", "Other"] }, { question: " ", choices: ["a", "b"] }]) expect(readQuestion(raw)).toBeNull();
    expect(questionIn([{ id: "1", name: "ask_person", arguments: "{" }])).toBeNull();
    expect(questionIn([{ id: "1", name: "ask_form", arguments: '{"question":"Where?","choices":["a","b"]}' }])).toBeNull();
    expect(questionIn(null)).toBeNull();
  });

  it("takes a choice or words, never both", () => {
    expect(AnswerQuestionRequest.safeParse({ callId: "c", choice: "a" }).success).toBe(true);
    expect(AnswerQuestionRequest.safeParse({ callId: "c", words: "a" }).success).toBe(true);
    for (const bad of [{ callId: "c" }, { callId: "c", choice: "a", words: "b" }, { callId: "c", words: "  " }]) expect(AnswerQuestionRequest.safeParse(bad).success).toBe(false);
  });
});
