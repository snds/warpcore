import { describe, expect, it } from "vitest";
import { askFormAnswerText, missingAnswers, readAskForm, startingAnswer } from "./ask-form";

describe("ask form", () => {
  it("drops what the catalog doesn't name, never guesses it", () => {
    const form = readAskForm({
      title: "Task details",
      color: "#ff0000",
      fields: [
        { kind: "text", id: "repo", label: "Repo", required: true, style: { fontSize: 40 } },
        { kind: "slider", id: "level", label: "Level" },
        { kind: "text", id: "repo", label: "Repo again" },
        { kind: "select", id: "branch", label: "Branch", options: ["main", "dev"], default: "release" },
        { kind: "choice", id: "go", question: "Start now?", options: ["Start", "Wait"], recommended: "Maybe" },
      ],
    });
    expect(form).toEqual({
      title: "Task details",
      fields: [
        { kind: "text", id: "repo", label: "Repo", required: true },
        { kind: "select", id: "branch", label: "Branch", options: ["main", "dev"] },
        { kind: "choice", id: "go", question: "Start now?", options: ["Start", "Wait"] },
      ],
    });
  });

  it("is null when nothing usable is left", () => {
    expect(readAskForm(null)).toBeNull();
    expect(readAskForm({ title: "x", fields: [] })).toBeNull();
    expect(readAskForm({ title: "", fields: [{ kind: "checkbox", id: "a", label: "A" }] })).toBeNull();
    expect(readAskForm({ title: "x", fields: [{ kind: "checkbox", id: "1bad", label: "A" }] })).toBeNull();
  });

  it("keeps at most eight fields", () => {
    const fields = Array.from({ length: 12 }, (_, i) => ({ kind: "checkbox", id: `f${i}`, label: `F${i}` }));
    expect(readAskForm({ title: "x", fields })!.fields).toHaveLength(8);
  });

  it("starts from defaults, asks for what's required, and answers in plain words", () => {
    const form = readAskForm({
      title: "Reminder",
      fields: [
        { kind: "text", id: "what", label: "What", required: true },
        { kind: "radio", id: "when", label: "When", options: ["Tonight", "Tomorrow"], default: "Tomorrow" },
        { kind: "toggle", id: "repeat", label: "Every week", default: false },
        { kind: "choice", id: "how", question: "How should it reach you?", options: ["Phone", "Email"], recommended: "Phone" },
        { kind: "text", id: "note", label: "Note" },
      ],
    })!;
    const answers = Object.fromEntries(form.fields.map((f) => [f.id, startingAnswer(f)]));
    expect(answers).toEqual({ what: "", when: "Tomorrow", repeat: false, how: "", note: "" });
    expect(missingAnswers(form, answers)).toEqual(["what", "how"]);
    const done = { ...answers, what: " Check the chili ", how: "Phone" };
    expect(missingAnswers(form, done)).toEqual([]);
    expect(askFormAnswerText(form, done)).toBe(
      ["Answers to “Reminder”:", "- What: Check the chili", "- When: Tomorrow", "- Every week: No", "- How should it reach you?: Phone", "- Note: (left empty)"].join("\n"),
    );
  });
});
