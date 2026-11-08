// A fixed piece of JavaScript work, timed: how fast this CPU is, for e2e/perf.e2e.ts. It runs in the throttled
// phone page, so CI runners of different speeds can be compared. Self-contained, because Playwright sends it to
// the page as source text. Returns the median of 5 timings, in ms.
//
// `node scripts/cpu-bench.mjs` prints this machine's figure.
export function cpuBench() {
  const once = () => {
    const start = performance.now();
    let rows = [];
    for (let i = 0; i < 60000; i++) rows.push({ id: i, key: `k${(i * 7919) % 60000}`, value: Math.sqrt(i) });
    rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    let text = "";
    for (const row of rows) text += row.key.length > 3 ? row.key[1] : "";
    rows = JSON.parse(JSON.stringify(rows.slice(0, 15000)));
    return { ms: performance.now() - start, check: text.length + rows.length };
  };
  const times = [];
  for (let run = 0; run < 5; run++) times.push(once().ms);
  return times.sort((a, b) => a - b)[2];
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/").replace(/^(?=[A-Za-z]:)/, "/")}`) {
  cpuBench();
  console.log(`cpu bench: ${cpuBench().toFixed(1)} ms (median of 5)`);
}
