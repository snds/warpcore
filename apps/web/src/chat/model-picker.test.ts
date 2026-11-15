import { describe, expect, it } from "vitest";
import { aliasDetail, choiceLabel, repoLabel } from "./model-picker";

describe("the model chip's words", () => {
  it("names the choice, and what Auto would pick", () => {
    expect(choiceLabel("general", "general")).toBe("General");
    expect(choiceLabel("frontier", "frontier")).toBe("Strongest");
    expect(choiceLabel("auto", "coding")).toBe("Auto // Coding");
    expect(choiceLabel("auto", null)).toBe("Auto");
  });
});

describe("a picker row's detail line", () => {
  it("is the description, then where it falls back, in order", () => {
    expect(aliasDetail({ alias: "general", description: "Everyday questions", model: "ollama_chat/qwen3.6:35b", fallback: "anthropic/claude-haiku-5-5", hosted: ["openrouter/gpt-oss-120b"] })).toBe(
      "Everyday questions. Then gpt-oss-120b, claude-haiku-5-5.",
    );
  });

  it("says no fallback for an alias that is its own fallback, and keeps one full stop", () => {
    expect(aliasDetail({ alias: "strongest", description: "The strongest model.", model: "anthropic/claude-opus-5-5", fallback: "anthropic/claude-opus-5-5" })).toBe("The strongest model.");
  });
});

describe("the repository chip", () => {
  it("is the repository's path and its base branch", () => {
    expect(repoLabel({ remote: "https://github.com/snds/lockdown.git", baseRef: "main" })).toBe("snds/lockdown // main");
    expect(repoLabel({ remote: "https://git.example.com/team/app", baseRef: "dev" })).toBe("team/app // dev");
  });
});
