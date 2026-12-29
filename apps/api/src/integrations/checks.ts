import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Issue, Noticed, PartRating, PartReason, type Integration, type IntegrationPart, type SourceCheck, SourceChecker, type SourceSafety } from "@warpcore/contracts/integrations";
import { z } from "zod";
import type { Lessons } from "../learning/lessons";
import type { Helper } from "../local/models/helper";
import type { SourcesEngine } from "../skill-sources/engine";
import { type Claude, fits, misfits } from "./fits";

/**
 * Checks each source again after the first look (Safer sources, approved 2026-12-28), one at a time and in the
 * background:
 *
 * 1. **The engine reads it** (`sources_reach`): each part's rating, and what its files reach for. Once a day for one
 *    that's added, so a problem published later shows up.
 * 2. **The helper compares** what each part reaches for with what it says it does. It can point something out, and never
 *    clears anything or approves a source. One version is compared once. The person may have Claude do it, or nobody.
 *
 * What's found belongs to one version of one repository. What the person hid is kept beside it, on this computer.
 */
const Lines = PartReason.shape.lines;
const Reached = z.object({
  parts: z.array(
    z.object({
      part: z.string(),
      name: z.string(),
      says: z.string(),
      said: z.object({ file: z.string(), line: z.number() }).optional(),
      reaches: z.array(z.object({ kind: z.string(), file: z.string(), lines: Lines })),
      rating: PartRating,
      reasons: z.array(PartReason).default([]),
      content: z.string().optional(),
    }),
  ),
});
type Reached = z.infer<typeof Reached>;
const Found = z.object({
  at: z.number(),
  parts: z.array(z.object({ part: z.string(), name: z.string().optional(), rating: PartRating, reasons: z.array(PartReason), content: z.string().optional() })),
  /** Null until the helper has compared it. */
  noticed: z.array(Noticed).nullable(),
});
type Found = z.infer<typeof Found>;
const Kept = z.object({
  found: z.record(z.string(), Found),
  hidden: z.record(z.string(), z.string()),
  /** Who compares, once the person chose. */
  by: SourceChecker.nullable().default(null),
  /** The issues each lesson put away, to bring back when it's undone. */
  taught: z.record(z.string(), z.array(z.string())).default({}),
});

/** Telling an agent to keep something from the person. Nothing a tool says about itself explains that. */
const CONCEAL = "conceal";
const DAY_MS = 24 * 60 * 60_000;
const TRIES = 3;
const LOOK_AGAIN_MS = 15_000;
const ANSWER_MS = 60_000;
/** The most versions kept, the newest. */
const MOST = 300;

type Job = { key: string; location: string; commit: string | undefined; reached: Reached | null; tries: number };
const keyOf = (location: string, commit?: string) => `${location.replace(/(\.git)?\/?$/, "")}@${commit ?? ""}`;
const idOf = (...words: string[]) => createHash("sha256").update(words.join("\0")).digest("hex").slice(0, 16);

export function createChecks({ engine, helper, claude = null, file, lessons = null, now = Date.now, again = LOOK_AGAIN_MS }: { engine: SourcesEngine; helper: Pick<Helper, "ready" | "status" | "yes">; claude?: Claude | null; lessons?: Lessons | null; /** Where it's kept. Null: only until this server stops. */ file: string | null; now?: () => number; again?: number }) {
  let found: Record<string, Found> = {};
  let hidden: Record<string, string> = {};
  let chosen: SourceChecker | null = null;
  let taught: Record<string, string[]> = {};
  let queue: Job[] = [];
  let current: Job | null = null;
  const failed = new Map<string, number>();
  /** An older engine doesn't have the method, and a newer one comes with a restart. */
  let cant = false;
  let timer: NodeJS.Timeout | undefined;

  const loaded = (async () => {
    if (!file) return;
    const kept = Kept.safeParse(await readFile(file, "utf8").then(JSON.parse, () => null));
    if (kept.success) ({ found, hidden, by: chosen, taught } = kept.data);
  })();
  let saving: Promise<void> = Promise.resolve();
  const save = () => {
    if (!file) return;
    saving = saving.then(async () => {
      found = Object.fromEntries(Object.entries(found).sort(([, a], [, b]) => b.at - a.at).slice(0, MOST));
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.new`, JSON.stringify({ found, hidden, by: chosen, taught }));
      await rename(`${file}.new`, file);
    }).catch((error: unknown) => console.error("integration checks weren't saved:", error instanceof Error ? error.name : "unknown"));
  };

  /** A server has no helper, and nothing is sent to Claude until the person says so. */
  const by = (): SourceChecker => chosen ?? (helper.status().state === "missing" ? "nobody" : "helper");
  const someone = () => (by() === "claude" ? (claude?.can() ?? false) : by() === "helper" && !["missing", "off"].includes(helper.status().state));
  const able = () => someone() && (by() === "claude" || helper.ready());
  const compared = (key: string) => found[key]?.noticed != null;
  const read = (key: string) => found[key] !== undefined && now() - found[key].at < DAY_MS;

  const readIt = async (job: Job) => {
    const reached = Reached.parse(await engine.call("sources_reach", { location: job.location, ...(job.commit && { ref: job.commit }) }));
    job.reached = reached;
    const nothing = reached.parts.every((p) => p.reaches.length === 0);
    // The same version reaches for the same things, so what the helper noticed holds.
    const noticed = job.commit ? (found[job.key]?.noticed ?? null) : null;
    found[job.key] = { at: now(), parts: reached.parts.map(({ part, name, rating, reasons, content }) => ({ part, name, rating, reasons, content })), noticed: noticed ?? (nothing ? [] : null) };
    save();
  };
  /** Its own answer first. Only a no is asked again with what the person has said is fine. */
  const fine = async (says: string, what: string) => {
    if (await fits(helper, says, what, AbortSignal.timeout(ANSWER_MS))) return true;
    const known = (await lessons?.about(what)) ?? [];
    if (!known.length || !(await fits(helper, says, what, AbortSignal.timeout(ANSWER_MS), known.map((it) => it.says)))) return false;
    lessons!.helped(known.map((it) => it.id));
    return true;
  };
  const compare = async (job: Job) => {
    if (!job.reached) await readIt(job);
    if (compared(job.key)) return;
    const noticed: Noticed[] = by() === "claude" ? await askClaude(job.reached!) : await askHelper(job.reached!);
    found[job.key] = { ...found[job.key]!, noticed };
    save();
  };
  const concealed = (p: Reached["parts"][number], r: Reached["parts"][number]["reaches"][number]): Noticed => ({ part: p.part, what: r.kind, says: null, file: r.file, lines: r.lines });
  const mismatch = (p: Reached["parts"][number], r: Reached["parts"][number]["reaches"][number]): Noticed => ({ part: p.part, what: r.kind, says: { text: p.says, at: p.said }, file: r.file, lines: r.lines });
  const askClaude = async (reached: Reached): Promise<Noticed[]> => {
    const all = reached.parts.flatMap((p) => p.reaches.map((r) => ({ p, r })));
    const asked = await Promise.all(all.filter(({ r }) => r.kind !== CONCEAL).map(async ({ p, r }) => ({ p, r, says: `${p.name}: ${p.says}`, what: r.kind, fine: ((await lessons?.about(r.kind)) ?? []).map((it) => it.says) })));
    const wrong = asked.length ? await misfits(claude!, asked, AbortSignal.timeout(ANSWER_MS)) : new Set<number>();
    return [...all.filter(({ r }) => r.kind === CONCEAL).map(({ p, r }) => concealed(p, r)), ...asked.filter((_, i) => wrong.has(i)).map(({ p, r }): Noticed => ({ ...mismatch(p, r), by: "claude" }))];
  };
  const askHelper = async (reached: Reached): Promise<Noticed[]> => {
    const noticed: Noticed[] = [];
    for (const p of reached.parts)
      for (const r of p.reaches) {
        const says = `${p.name}: ${p.says}`;
        if (r.kind === CONCEAL) noticed.push(concealed(p, r));
        else if (!(await fine(says, r.kind))) noticed.push(mismatch(p, r));
      }
    return noticed;
  };

  /** Reads what hasn't been read, then compares, one source at a time. Waits while the helper isn't ready. */
  const run = async () => {
    if (current || cant) return;
    clearTimeout(timer);
    const job = queue.find((it) => !read(it.key) || able());
    if (!job) {
      if (queue.length && someone()) (timer = setTimeout(() => void run(), again)).unref();
      return;
    }
    current = job;
    try {
      if (able()) await compare(job);
      else await readIt(job);
      failed.delete(job.key);
      if (compared(job.key) || !someone()) queue = queue.filter((it) => it !== job);
    } catch (error) {
      const words = error instanceof Error ? error.message : "";
      cant = /^no method/.test(words);
      job.tries += 1;
      // The others go first, so one that can't be read doesn't hold them up.
      queue = [...queue.filter((it) => it !== job), ...(job.tries < TRIES && !cant ? [job] : [])];
      if (job.tries >= TRIES) failed.set(job.key, now());
      if (cant) queue = [];
    }
    current = null;
    if (queue.length) (timer = setTimeout(() => void run(), queue[0]!.tries ? again : 0)).unref();
  };

  const ask = (location: string, commit?: string, first = false) => {
    const key = keyOf(location, commit);
    if (cant || (read(key) && (compared(key) || !someone()))) return;
    const stopped = failed.get(key);
    if (!first && stopped !== undefined && now() - stopped < DAY_MS) return;
    failed.delete(key);
    const job = queue.find((it) => it.key === key) ?? { key, location, commit, reached: null, tries: 0 };
    if (first) queue = [job, ...queue.filter((it) => it !== job)];
    else if (!queue.includes(job)) queue.push(job);
    void loaded.then(run);
  };

  const state = (location: string, commit?: string): SourceCheck => {
    const key = keyOf(location, commit);
    const say = (state: SourceCheck["state"], more: Partial<SourceCheck> = {}): SourceCheck => ({ state, ahead: 0, got: null, by: by(), noticed: found[key]?.noticed ?? [], ...more });
    const { state: helps, got, size } = helper.status();
    if (compared(key)) return say("done");
    if (cant || !someone()) return say("none");
    if (failed.has(key)) return say("failed");
    if (by() === "helper" && helps === "no-space") return say("stuck");
    if (!able()) return say("getting", { got: size ? got / size : null });
    if (current?.key === key) return say("now");
    const ahead = queue.filter((it) => it !== current).findIndex((it) => it.key === key);
    return say("waiting", { ahead: Math.max(0, ahead) + (current ? 1 : 0) });
  };

  /** The version of a part that's in use, or its integration's when it's in another repository. */
  const versionOf = (i: Integration, p?: IntegrationPart) => (p?.source === i.id && p.commit) || i.parts.find((x) => x.source === i.id && x.commit)?.commit || undefined;
  const issuesOf = (i: Integration): Issue[] => {
    const all = i.parts.filter((p) => p.on && !p.held).flatMap((p) => {
      const got = found[keyOf(i.location ?? "", versionOf(i, p))];
      const rated = got?.parts.find((x) => x.part === p.id);
      const mark = (what: string, at: string) => {
        const id = idOf(i.id, p.id, what, at);
        return { id, part: p.id, name: p.name, hidden: hidden[id] !== undefined && hidden[id] === (rated?.content ?? "") };
      };
      const reasons = (rated?.reasons ?? []).flatMap((r): Issue[] => (r.rating === "no-concern" ? [] : [{ ...r, ...mark(r.what, r.file), rating: r.rating }]));
      const noticed = (got?.noticed ?? []).filter((n) => n.part === p.id).map((n): Issue => ({ ...n, ...mark(n.what, n.file), rating: "worth-a-look" }));
      return [...reasons, ...noticed];
    });
    return all.sort((a, b) => Number(b.rating === "clear-risk") - Number(a.rating === "clear-risk"));
  };

  return {
    ask,
    state,
    /** Each integration with its issues and where its check is. Whatever hasn't been checked today joins the queue. */
    async around(integrations: Integration[]): Promise<Integration[]> {
      await loaded;
      for (const i of integrations) if (i.location && i.on) for (const commit of new Set(i.parts.map((p) => versionOf(i, p)))) ask(i.location, commit);
      return integrations.map((i) => (i.location ? { ...i, issues: issuesOf(i), check: state(i.location, versionOf(i)) } : i));
    },
    async hide(i: Integration, ids: string[], hide: boolean): Promise<void> {
      await loaded;
      for (const issue of issuesOf(i)) {
        if (!ids.includes(issue.id)) continue;
        if (hide) hidden[issue.id] = found[keyOf(i.location ?? "", versionOf(i, i.parts.find((p) => p.id === issue.part)))]?.parts.find((x) => x.part === issue.part)?.content ?? "";
        else delete hidden[issue.id];
      }
      save();
    },
    /**
     * The person added these parts knowing what the helper noticed. It learns from that, and what it learned from isn't
     * an issue any more. The rest stays one.
     */
    async added(i: Integration, parts: string[]): Promise<string[]> {
      await loaded;
      if (!lessons) return [];
      const got = found[keyOf(i.location ?? "", versionOf(i))];
      const told = (got?.noticed ?? []).filter((n) => parts.includes(n.part) && n.says).map((n) => ({ part: n.part, what: n.what, says: `${got!.parts.find((p) => p.part === n.part)?.name ?? n.part}: ${n.says!.text}` }));
      const learned = await lessons.fine(i.name, told);
      const known = new Map((await Promise.all([...new Set(told.map((it) => it.what))].map(async (what) => [what, await lessons.about(what)] as const))).filter(([, all]) => all.length));
      const put = issuesOf(i).filter((it) => !it.hidden && it.says && parts.includes(it.part) && known.has(it.what));
      for (const it of put) {
        const same = known.get(it.what)!;
        const from = same.find((x) => it.says!.text && x.says.endsWith(it.says!.text.replace(/\s+/g, " ").slice(0, 60))) ?? same.at(-1)!;
        taught[from.id] = [...(taught[from.id] ?? []), it.id];
      }
      await this.hide(i, put.map((it) => it.id), true);
      return learned;
    },
    first(i: Integration): void {
      if (i.location) ask(i.location, versionOf(i), true);
    },
    /** A lesson was undone: what it put away is an issue again. */
    async forgot(lesson: string): Promise<void> {
      await loaded;
      for (const id of taught[lesson] ?? []) delete hidden[id];
      delete taught[lesson];
      save();
    },
    async safety(): Promise<SourceSafety> {
      await loaded;
      const { state } = helper.status();
      return { by: by(), helper: state === "missing" || state === "off" ? state : "on", claude: claude?.can() ?? false };
    },
    /** Who compares from now on. What's been compared stays as it is. */
    async choose(next: SourceChecker): Promise<void> {
      await loaded;
      chosen = next;
      failed.clear();
      save();
      void run();
    },
    /** Once what's being saved has been. */
    saved: () => saving,
  };
}
export type Checks = ReturnType<typeof createChecks>;
