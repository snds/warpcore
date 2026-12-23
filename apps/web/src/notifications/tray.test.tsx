import { describe, expect, it } from "vitest";
import { withResults } from "./tray";
import { bellMark, type TrayItem } from "./tray-state";

const item = (id: string, over: Partial<TrayItem> = {}): TrayItem => ({ id, kind: "automation", tone: "info", title: id, body: "", at: new Date(0).toISOString(), dueAt: null, unread: true, fresh: true, snoozedUntil: null, canSnooze: true, action: null, ...over });

describe("the bell's mark", () => {
  it("is the most serious new one's colour, and its name says how many", () => {
    expect(bellMark([item("a"), item("b", { tone: "soon" })])).toMatchObject({ tone: "soon", said: "2 new" });
    expect(bellMark([item("a"), item("b", { tone: "stopped" })])).toMatchObject({ tone: "stopped", said: "2 new, something stopped" });
  });

  it("leaves out what was seen, read or put off, and says nothing before the first answer", () => {
    expect(bellMark([item("a", { fresh: false }), item("b", { unread: false }), item("c", { snoozedUntil: new Date(1).toISOString() })])).toBeNull();
    expect(bellMark(null)).toBeNull();
  });
});

describe("a finished action", () => {
  const b = item("b", { action: { kind: "retry" } });
  const done = { b: { done: { title: "Models are answering", body: "" }, item: b, index: 1 } };

  it("stays in its place once the server has cleared it, with nothing left to press", () => {
    const rows = withResults([item("a"), item("c")], done);
    expect(rows.map((it) => it.title)).toEqual(["a", "Models are answering", "c"]);
    expect(rows[1]).toMatchObject({ action: null, canSnooze: false });
  });

  it("takes its own row's place while the server still has it", () => {
    expect(withResults([item("a"), b, item("c")], done).map((it) => it.title)).toEqual(["a", "Models are answering", "c"]);
  });
});
