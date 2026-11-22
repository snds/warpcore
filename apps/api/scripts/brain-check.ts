/**
 * Checks someone's own brain service (T2.5, D20) against the contract every Warpcore brain passes.
 *
 *   pnpm --filter @warpcore/api exec tsx scripts/brain-check.ts <url> [--read-only]
 *
 * The token comes from BRAIN_TOKEN, so it isn't in your shell history. Point it at a scratch copy of the service
 * with an empty notes folder: the full check writes test notes ("p1", "p2" and your own) through proposals.
 * `--read-only` (or a service whose /v1/about says `writes: false`) runs only the read checks, on the notes it has.
 */
import { BRAIN_CONTRACT } from "@warpcore/contracts";
import { createRemoteBrain } from "../src/brain/remote";
import { READ_ONLY_CHECKS } from "../src/brain/remote-checks";

const [url, ...flags] = process.argv.slice(2);
const token = process.env.BRAIN_TOKEN ?? "";
if (!url || !token) {
  console.error("Usage: BRAIN_TOKEN=<token> tsx scripts/brain-check.ts <url> [--read-only]");
  process.exit(2);
}
const make = async () => createRemoteBrain({ url, token, person: "brain-check", projects: async () => [] });
const about = await (await make()).about().catch((err: unknown) => {
  console.error(`No answer from ${url}/v1/about: ${String(err)}`);
  process.exit(1);
});
const readOnly = flags.includes("--read-only") || !about.writes;
console.log(`${about.name}: ${readOnly ? "read-only, so the read checks" : "takes changes, so the full contract"}`);
let failed = 0;
for (const check of readOnly ? READ_ONLY_CHECKS : BRAIN_CONTRACT) {
  try {
    await check.run(make);
    console.log(`ok    ${check.name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${check.name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
console.log(failed ? `${failed} failed` : "All passed");
process.exit(failed ? 1 : 0);
