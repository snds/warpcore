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

describe("a sign-in", () => {
  const ask = JSON.stringify({ integration: "motion", name: "Motion Lab", why: "Exporting a video needs an account" });
  it("is the app's own question, with an answer for each way it ends", () => {
    expect(questionIn([{ id: "1", name: "sign_in_to_integration", arguments: ask }])).toEqual({ callId: "1", question: "Sign in to Motion Lab?", choices: [{ label: "Signed in" }, { label: "Not now" }], signIn: { integration: "motion", why: "Exporting a video needs an account" } });
    expect(questionIn([{ id: "1", name: "sign_in_to_integration", arguments: "null" }])).toBeNull();
  });
  it("can't be written by a model into a question of its own", () => {
    const need = (more: object = {}) => ({ app: "https://mcp.notion.com/mcp", name: "Notion", why: "The plan is there", had: [], ...more });
    const asks = (...needs: object[]) => questionIn([{ id: "1", name: "ask_to_connect", arguments: JSON.stringify({ needs, project: null }) }])?.question;
    expect([asks(need()), asks(need({ had: ["a"] })), asks(need({ had: ["a"], account: { id: "a", name: "Ann" } })), asks(need(), need()), asks()]).toEqual(["Connect Notion?", "Add another Notion account?", "Reconnect Notion?", "Two connections are missing for this", undefined]);
    const theirs = need({ outOf: "Client site" });
    expect(asks(theirs)).toBe("Use Notion in Client site?");
    const said = (thread: boolean) => questionIn([{ id: "1", name: "ask_to_connect", arguments: JSON.stringify({ needs: [theirs], project: "p", thread }) }])?.choices.map((it) => it.label);
    expect([said(true), said(false)]).toEqual([["Use it", "Only in this thread", "Not now"], ["Use it", "Only in this chat", "Not now"]]);
    expect(readQuestion({ question: "Sign in?", choices: ["Yes", "No"], connect: { needs: [need()], project: null } })).not.toHaveProperty("connect");
    expect(readQuestion({ question: "Sign in?", choices: ["Yes", "No"], signIn: { integration: "motion", why: "x" } })).not.toHaveProperty("signIn");
  });
});

describe("an offer to make skills", () => {
  it("is the app's own question, and nothing without its offer", () => {
    const ask = (args: object) => questionIn([{ id: "1", name: "offer_skills", arguments: JSON.stringify(args) }]);
    expect(ask({ offer: "66666666-6666-4666-8666-666666666666", field: "Sound" })).toEqual({ callId: "1", question: "There are no skills for Sound yet. Make some?", choices: [{ label: "Make them" }, { label: "Not now" }] });
    // What the model wrote, before the app has looked at it.
    expect(ask({ field: "Sound", covers: "Music", main: true })).toBeNull();
  });
});
