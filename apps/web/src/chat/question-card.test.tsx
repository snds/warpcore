import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuestionCard } from "./question-card";

vi.mock("./conversation-state", () => ({ useConversation: () => ({}) }));
afterEach(cleanup);

const question = { question: "Where to?", choices: [{ label: "Settings" }, { label: "Help" }], recommended: "Help" };

describe("a question with choices", () => {
  it("answers once, however often it's pressed", async () => {
    let done = () => {};
    const choose = vi.fn(() => new Promise<void>((go) => (done = go)));
    render(<QuestionCard question={question} onChoose={choose} onElse={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    expect(choose.mock.calls).toEqual([["Settings"]]);
    done();
  });

  it("opens a field for something else where there's no chat box, and Escape closes it", () => {
    const say = vi.fn();
    render(<QuestionCard question={question} onChoose={() => {}} onSay={say} />);
    fireEvent.click(screen.getByRole("button", { name: "Something else" }));
    const field = screen.getByRole("textbox", { name: "Your answer: Where to?" });
    expect(field).toHaveFocus();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    fireEvent.change(field, { target: { value: " Home " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(say).toHaveBeenCalledWith("Home");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Something else" })).toBeInTheDocument();
  });

  it("says what each of three or more does", () => {
    render(<QuestionCard question={{ ...question, choices: [...question.choices, { label: "Remove it", what: "The page loses a line" }] }} onChoose={() => {}} onElse={() => {}} />);
    expect(screen.getByRole("list", { name: "Choices" }).children).toHaveLength(4);
    expect(screen.getByText("The page loses a line")).toBeInTheDocument();
    expect(screen.getByText("Recommended")).toBeInTheDocument();
  });
});
