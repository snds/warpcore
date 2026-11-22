import { describe, expect, it } from "vitest";
import { BRAIN_CONTRACT } from "@warpcore/contracts";
import { createMemoryBrain } from "./memory";

/** T2.2: the brain contract, run against the reference provider. Each real provider runs this same list. */
describe("the brain contract (T2.2, TX11)", () => {
  for (const check of BRAIN_CONTRACT) {
    it(check.name, async () => {
      await check.run(async () => createMemoryBrain());
    });
  }

  it("fails a provider that breaks it", async () => {
    // A provider that leaks across projects must not pass the scope check.
    const leaky = async () => {
      const brain = createMemoryBrain();
      return { ...brain, context: (req: Parameters<typeof brain.context>[0]) => brain.context({ ...req, projectId: null }) };
    };
    const scope = BRAIN_CONTRACT.find((c) => c.name.startsWith("answers a scoped question"))!;
    await expect(scope.run(leaky)).rejects.toThrow(/outside the scope/);
  });
});
