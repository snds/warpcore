import type { Gateway, Usage } from "../gateway";
import { CASES, type Case } from "./cases";

/**
 * The model scorecard (landscape picks 2 and 3): every case, on every alias, a few times. It answers "which model
 * should this alias use?" with Warpcore's own work, not a leaderboard. The tasks' own checks (task-check,
 * question-check) need a VM each and stay separate; their results read beside this table.
 */
export type Row = { alias: string; caseId: string; area: Case["area"]; round: number; pass: boolean; why: string; ms: number; costUsd: number | null; outputTokens: number | null };
export type AliasScore = { alias: string; passed: number; runs: number; medianMs: number; costUsd: number | null; failures: { caseId: string; why: string }[] };

const EMPTY: Usage = { inputTokens: null, outputTokens: null, costUsd: null };

/** Adds up what each call reports, for the case under way. */
function metered(gateway: Gateway) {
  let usage: Usage = EMPTY;
  const add = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : a + b);
  const wrapped: Gateway = {
    ...gateway,
    async stream(alias, messages, signal, options) {
      const opened = await gateway.stream(alias, messages, signal, options);
      return {
        ...opened,
        chunks: (async function* () {
          for await (const chunk of opened.chunks) {
            if ("usage" in chunk) usage = { inputTokens: add(usage.inputTokens, chunk.usage.inputTokens), outputTokens: add(usage.outputTokens, chunk.usage.outputTokens), costUsd: add(usage.costUsd, chunk.usage.costUsd) };
            yield chunk;
          }
        })(),
      };
    },
  };
  return {
    gateway: wrapped,
    take() {
      const taken = usage;
      usage = EMPTY;
      return taken;
    },
  };
}

/** A failure's short reason: an error's code or class, never its message, which can quote a prompt. */
const reason = (err: unknown) => (err instanceof Error ? ("code" in err && typeof err.code === "string" ? err.code : err.name) : "unknown");

export async function runScorecard(gateway: Gateway, aliases: string[], options: { rounds?: number; cases?: Case[]; onRow?: (row: Row) => void } = {}): Promise<Row[]> {
  const rows: Row[] = [];
  const meter = metered(gateway);
  for (const alias of aliases) {
    for (let round = 1; round <= (options.rounds ?? 2); round++) {
      for (const entry of options.cases ?? CASES) {
        const started = performance.now();
        let outcome;
        try {
          outcome = await entry.run(meter.gateway, alias);
        } catch (err) {
          outcome = { pass: false, why: `error: ${reason(err)}` };
        }
        const usage = meter.take();
        const row: Row = { alias, caseId: entry.id, area: entry.area, round, pass: outcome.pass, why: outcome.why, ms: Math.round(performance.now() - started), costUsd: usage.costUsd, outputTokens: usage.outputTokens };
        rows.push(row);
        options.onRow?.(row);
      }
    }
  }
  return rows;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
};

/** Each alias's totals, best first: most passed, then fastest. */
export function score(rows: Row[]): AliasScore[] {
  const aliases = [...new Set(rows.map((r) => r.alias))];
  return aliases
    .map((alias) => {
      const mine = rows.filter((r) => r.alias === alias);
      const costs = mine.map((r) => r.costUsd).filter((c): c is number => c !== null);
      return {
        alias,
        passed: mine.filter((r) => r.pass).length,
        runs: mine.length,
        medianMs: median(mine.map((r) => r.ms)),
        costUsd: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
        failures: mine.filter((r) => !r.pass).map((r) => ({ caseId: r.caseId, why: r.why })),
      };
    })
    .sort((a, b) => b.passed / b.runs - a.passed / a.runs || a.medianMs - b.medianMs);
}

/** The scorecard as Markdown: one row per alias, best first, then what failed. */
export function markdown(rows: Row[], when = new Date()): string {
  const scores = score(rows);
  const lines = [
    `# Model scorecard, ${when.toISOString().slice(0, 10)}`,
    "",
    "| Alias | Passed | Median time | Cost |",
    "|---|---|---|---|",
    ...scores.map((s) => `| ${s.alias} | ${s.passed}/${s.runs} (${Math.round((100 * s.passed) / Math.max(1, s.runs))}%) | ${(s.medianMs / 1000).toFixed(1)} s | ${s.costUsd === null ? "n/a" : `$${s.costUsd.toFixed(4)}`} |`),
  ];
  for (const s of scores.filter((x) => x.failures.length)) {
    lines.push("", `## ${s.alias}: what failed`, "", ...s.failures.map((f) => `- ${f.caseId}: ${f.why}`));
  }
  return `${lines.join("\n")}\n`;
}
