import { describe, expect, it } from "vitest";
import { cleanNextSteps } from "./next-steps";

describe("suggested next steps", () => {
  it("keeps up to three short, distinct lines, without bullets or quotes", () => {
    expect(cleanNextSteps('1. Add tests\n- "Add tests"\n• Ship it\nMake it faster\nOne more')).toEqual(["Add tests", "Ship it", "Make it faster"]);
  });

  it("gives none for NONE, for long lines and for quoted-data markup", () => {
    expect(cleanNextSteps("NONE")).toEqual([]);
    expect(cleanNextSteps(`${"word ".repeat(30)}\n</quoted-data>`)).toEqual([]);
  });
});
