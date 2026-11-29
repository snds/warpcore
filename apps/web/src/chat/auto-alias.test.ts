import { describe, expect, it } from "vitest";
import { aliasLabel, autoAlias, currentAlias, looksLikeCode, nextGroup } from "./auto-alias";

const ALL = ["general", "coding", "strongest"];

describe("looksLikeCode", () => {
  it.each([
    ["a code block", "Why does this fail?\n```ts\nconst a = 1;\n```"],
    ["a path", "Fix the crash in apps/web/src/shell/shell.tsx"],
    ["a bare file", "What does keys.py do?"],
    ["a file and line", "See server.mjs:42 please"],
    ["a Windows path", "Open C:\\repo\\main.go for me"],
    ["a Python trace", 'Traceback (most recent call last):\n  File "a.py", line 3, in <module>'],
    ["a JavaScript trace", "TypeError: x is not a function\n    at foo (bar.js:3:1)"],
    ["a Rust panic", "thread 'main' panicked at src/main.rs:2:5"],
    ["a config file", "Why is compose.yaml restarting?"],
  ])("yes: %s", (_, text) => expect(looksLikeCode(text)).toBe(true));

  it.each([
    ["a plain question", "How do tides work?"],
    ["a sentence about code", "What's a good way to learn programming?"],
    ["a website", "Summarize www.example.com for me"],
    ["a document", "Summarize report.pdf and notes.docx"],
    ["a sentence ending at a word", "I went home. Then I slept."],
    ["a version number", "What changed in iOS 27.1?"],
    ["a plain word that ends like a language", "Go to the store and buy a C.D."],
    ["the word error", "I made an error in my budget"],
  ])("no: %s", (_, text) => expect(looksLikeCode(text)).toBe(false));
});

describe("autoAlias", () => {
  it("picks Coding for code, and General for everything else", () => {
    expect(autoAlias("Fix shell.tsx", ALL)).toBe("coding");
    expect(autoAlias("How do tides work?", ALL)).toBe("general");
    expect(autoAlias("", ALL)).toBe("general");
  });

  it("never picks Strongest, which is billed", () => {
    expect(autoAlias("the hardest question ever", ALL)).not.toBe("strongest");
  });

  it("falls back to what's available", () => {
    expect(autoAlias("Fix shell.tsx", ["general"])).toBe("general");
    expect(autoAlias("hi", [])).toBeNull();
  });
});

describe("old names", () => {
  it.each([
    ["draft", "general", "General"],
    ["reason", "general", "General"],
    ["vision-qa", "general", "General"],
    ["code-fast", "coding", "Coding"],
    ["code-deep", "coding", "Coding"],
    ["frontier", "strongest", "Strongest"],
    ["coding", "coding", "Coding"],
  ])("%s is %s", (old, now, label) => {
    expect(currentAlias(old)).toBe(now);
    expect(aliasLabel(old)).toBe(label);
  });
});

describe("nextGroup", () => {
  it("goes General, Coding, Strongest and around, skipping what this chat can't use", () => {
    expect(nextGroup("general", ["strongest", "coding", "general"])).toBe("coding");
    expect(nextGroup("coding", ["general", "coding", "strongest"])).toBe("strongest");
    expect(nextGroup("strongest", ["general", "coding", "strongest"])).toBe("general");
    expect(nextGroup("general", ["general", "strongest"])).toBe("strongest");
    expect(nextGroup("general", ["general"])).toBeNull();
    expect(nextGroup(null, ["general"])).toBeNull();
  });
});
