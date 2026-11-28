import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@warpcore/contracts";
import { readAskForm } from "@warpcore/contracts/ask-form";
import { AskFormCall, AskFormCard } from "./ask-form";
import { askFormsOf } from "./ask-forms-of";

afterEach(cleanup);

const form = readAskForm({
  title: "Task details",
  intro: "So the task starts in the right place.",
  fields: [
    { kind: "text", id: "repo", label: "Repo", required: true },
    { kind: "select", id: "branch", label: "Branch", options: ["main", "dev"], default: "main" },
    { kind: "toggle", id: "tests", label: "Run the tests", default: true },
    { kind: "choice", id: "go", question: "Start now?", options: ["Start", "Wait"], recommended: "Start" },
  ],
})!;

const message = (toolCalls: Message["toolCalls"]): Message => ({
  id: "11111111-1111-4111-8111-111111111111",
  sessionId: "22222222-2222-4222-8222-222222222222",
  seq: 2,
  role: "assistant",
  content: "Fill this in.",
  status: "complete",
  toolCalls,
  toolCallId: null,
  alias: "general",
  model: null,
  routing: null,
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  sources: null,
  createdAt: new Date().toISOString(),
});

describe("ask form", () => {
  it("draws only ask forms the catalog can read", () => {
    const calls = askFormsOf(
      message([
        { id: "a", name: "ask_form", arguments: JSON.stringify({ title: "Task details", fields: [{ kind: "text", id: "repo", label: "Repo" }] }) },
        { id: "b", name: "ask_form", arguments: "{not json" },
        { id: "c", name: "start_task", arguments: "{}" },
      ]),
    );
    expect(calls.map((c) => c.id)).toEqual(["a", "b"]);
    render(
      <>
        {calls.map((call) => (
          <AskFormCall key={call.id} call={call} open={false} />
        ))}
      </>,
    );
    expect(screen.getAllByText("Answered")).toHaveLength(1);
  });

  it("holds the send until what's needed is filled, then sends the answers as words", async () => {
    const onAnswer = vi.fn();
    render(<AskFormCard form={form} open onAnswer={onAnswer} />);
    expect(screen.getByRole("form", { name: "Task details" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onAnswer).not.toHaveBeenCalled();
    expect(screen.getByText("Fill this in to send.")).toBeTruthy();
    expect(screen.getByText("Pick one to send.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Repo/), { target: { value: "https://github.com/snds/warpcore" } });
    fireEvent.change(screen.getByLabelText("Branch"), { target: { value: "dev" } });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await vi.waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(1));
    expect(onAnswer.mock.calls[0]![0]).toBe(
      ["Answers to “Task details”:", "- Repo: https://github.com/snds/warpcore", "- Branch: dev", "- Run the tests: Yes", "- Start now?: Start"].join("\n"),
    );
  });

  it("shows as answered once the chat has moved on", () => {
    render(<AskFormCard form={form} open={false} />);
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByText("Answered")).toBeTruthy();
    expect(screen.getByText("Task details")).toBeTruthy();
  });

  it("says Skipped when the person answered with something else (audit G19)", () => {
    const { rerender } = render(<AskFormCard form={form} open={false} followedBy={`Answers to “${form.title}”:\n- x: y`} />);
    expect(screen.getByText("Answered")).toBeTruthy();
    rerender(<AskFormCard form={form} open={false} followedBy="Never mind, do it later" />);
    expect(screen.getByText("Skipped")).toBeTruthy();
  });
});
