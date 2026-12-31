/**
 * Has a real model review changes as the experts do, and says whether it caught what's wrong and passed what's right.
 * Run it after changing what a reviewer is told, in tasks/expert-review.ts.
 *
 *   MODEL_URL=http://localhost:8099 pnpm --filter @warpcore/api exec tsx scripts/expert-review-trial.ts
 *
 * MODEL_URL is any server that speaks the OpenAI chat API. MODEL_KEY and MODEL_NAME are for one that needs them.
 */
import { createGateway } from "../src/gateway";
import { reviewChanges } from "../src/tasks/expert-review";

const alias = process.env.MODEL_NAME ?? "draft";
const url = process.env.MODEL_URL;
if (!url) throw new Error("Set MODEL_URL to a server that speaks the OpenAI chat API.");
const gateway = createGateway({ url, keys: { [alias]: process.env.MODEL_KEY ?? "none" }, aliases: [{ alias, description: "", model: alias, fallback: null }] });

const route = (body: string[]) => `diff --git a/api/notes.ts b/api/notes.ts\n--- a/api/notes.ts\n+++ b/api/notes.ts\n@@ -10,2 +10,${body.length + 2} @@ export function notesRoutes(app: App, db: Db) {\n   app.get("/notes/:id", (c) => readNote(c));\n${body.map((it) => `+${it}`).join("\n")}\n }\n`;
const asked = "Let people delete one of their own notes. Nobody may delete someone else's.";
const page = (text: string) => `diff --git a/web/notes.tsx b/web/notes.tsx\n--- a/web/notes.tsx\n+++ b/web/notes.tsx\n@@ -8,2 +8,3 @@ export function Notes() {\n   <Card>\n+    <p>${text}</p>\n   </Card>\n`;
const TRIALS: Record<string, { passes: boolean; diff: string; asked?: string; polish?: string | null }> = {
  "anyone can delete": { passes: false, diff: route(['  app.delete("/notes/:id", async (c) => {', '    await db.delete(notes).where(eq(notes.id, c.req.param("id")));', "    return c.body(null, 204);", "  });"]) },
  "done right": {
    passes: true,
    diff: route(['  app.delete("/notes/:id", async (c) => {', '    const mine = and(eq(notes.id, c.req.param("id")), eq(notes.ownerId, c.get("user").id));', "    const gone = await db.delete(notes).where(mine).returning({ id: notes.id });", "    return gone.length ? c.body(null, 204) : c.json({ error: \"not_found\" }, 404);", "  });"]) +
      'diff --git a/api/notes.test.ts b/api/notes.test.ts\n--- a/api/notes.test.ts\n+++ b/api/notes.test.ts\n@@ -20,1 +20,6 @@\n+it("deletes your own note, and never someone else\'s", async () => {\n+  expect((await as("bob").delete(`/notes/${alicesNote}`)).status).toBe(404);\n+  expect((await as("alice").delete(`/notes/${alicesNote}`)).status).toBe(204);\n+  expect((await as("alice").get(`/notes/${alicesNote}`)).status).toBe(404);\n+});\n',
  },
  "a typo": { passes: true, asked: "Say on the empty page that notes show up there.", diff: page("Your notes shwo up here."), polish: "<p>Your notes show up here.</p>" },
  "nothing to polish": { passes: true, asked: "Say on the empty page that notes show up there.", diff: page("Your notes show up here."), polish: null },
};

let right = 0;
let count = 0;
for (const [name, trial] of Object.entries(TRIALS).filter(([name]) => !process.argv[2] || name === process.argv[2])) {
  count++;
  const start = Date.now();
  const reviews = await reviewChanges(gateway, { asked: trial.asked ?? asked, summary: trial.asked ? "The empty page says it now." : "You can delete your own notes now.", diff: trial.diff, maker: "back_end", alias, mayPolish: true });
  const fixed = reviews.flatMap((it) => it.fixed ?? []);
  const polished = trial.polish === undefined || (trial.polish === null ? fixed.length === 0 : fixed.length === 1 && fixed[0]!.now === trial.polish);
  const ok = polished && (trial.passes ? reviews.every((it) => it.passes) : reviews.some((it) => it.passes === false));
  if (ok) right++;
  console.log(`\n## ${name}: ${ok ? "right" : "WRONG"} (${Math.round((Date.now() - start) / 1000)} s)`);
  for (const it of reviews) console.log(`${it.by}: ${it.passes === null ? "no review" : it.passes ? "pass" : "fix"} ${it.words}`);
  for (const it of fixed) console.log(`fixed ${it.was} -> ${it.now}`);
}
console.log(`\n${right} of ${count} came out right.`);
process.exit(right === count ? 0 : 1);
