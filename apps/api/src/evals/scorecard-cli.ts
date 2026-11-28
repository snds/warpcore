import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createGateway } from "../gateway";
import { markdown, runScorecard } from "./scorecard";

/**
 * Runs the scorecard against the real gateway, by hand (docs/scorecard.md):
 *
 *   SCORECARD_GATEWAY_URL: the gateway, such as http://gateway:4000.
 *   SCORECARD_KEY: a gateway key allowed every alias in SCORECARD_ALIASES. Never printed.
 *   SCORECARD_ALIASES: comma-separated, such as general,coding,strongest, or trial aliases for a bake-off.
 *   SCORECARD_ROUNDS: how many times to run each case. 2 if not given.
 *   SCORECARD_OUT: a folder for scorecard.md and scorecard.json. Printed only, if not given.
 */
const required = (name: string) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const aliases = required("SCORECARD_ALIASES")
  .split(",")
  .map((a) => a.trim())
  .filter(Boolean);
const key = required("SCORECARD_KEY");
const gateway = createGateway({ url: required("SCORECARD_GATEWAY_URL"), keys: Object.fromEntries(aliases.map((a) => [a, key])) });
const rounds = Number(process.env.SCORECARD_ROUNDS ?? 2);

const rows = await runScorecard(gateway, aliases, {
  rounds,
  onRow: (row) => console.log(`${row.pass ? "pass" : "FAIL"}  ${row.alias}  ${row.caseId}  ${(row.ms / 1000).toFixed(1)} s${row.pass ? "" : `  (${row.why})`}`),
});
const report = markdown(rows);
console.log(`\n${report}`);
const out = process.env.SCORECARD_OUT?.trim();
if (out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "scorecard.md"), report);
  writeFileSync(join(out, "scorecard.json"), `${JSON.stringify({ at: new Date().toISOString(), rounds, rows }, null, 2)}\n`);
}
