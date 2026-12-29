import type { NearMiss, NearMissAnswer } from "@warpcore/contracts/near-miss";
import { IntegrationFit, PartFile } from "@warpcore/contracts/integration-fit";
import { type AddIntegrationRequest, type ApprovalsResponse, type Approved, type ApproveRequest, GalleryResponse, Integration, type IntegrationChanged, type IntegrationSettings, type IntegrationsResponse, Look, PartAsk, WaitingSource } from "@warpcore/contracts/integrations";
import { z } from "zod";
import type { SourcesEngine } from "../skill-sources/engine";

/**
 * Integrations, through the sources engine (`skill-sources/engine.ts`). The engine makes a proposal for each change;
 * the person's press is their yes, so it's applied in the same step and its id comes back to undo it.
 */

const Listed = z.object({ integrations: z.array(Integration) });
const Looked = z.object({ look: Look, phrases: Look.shape.phrases });
const Fitting = z.object({ fit: IntegrationFit.nullable(), set_aside: z.array(z.tuple([z.string(), z.string()])).default([]) });
export type Fitting = z.infer<typeof Fitting>;
type FitAsk = {
  request: string;
  project: string;
  chat: string;
  employer: boolean;
  can_ask: "card" | "none";
  /** This chat keeps the limits of a clear risk (`sessions/replies.ts`), so it may have a locked part. */
  limits: boolean;
  /** Pairs of an integration and one of its phrases that this chat turned down. */
  set_aside: [string, string][];
  /** The request before this one and the pairs that led for it, so the engine can tell when this one corrects them. */
  before: { request: string; led: [string, string][] } | null;
};
const Answer = z.object({ proposal: z.object({ id: z.string() }).nullable().optional(), asks: z.array(PartAsk).default([]), kept: z.array(z.string()).default([]) });

const Waits = z.object({ waiting: z.array(WaitingSource), scanned: z.string().nullable() });
const Scanned = z.object({ scanned: z.string().nullable() });
/** What an engine from before approvals says. */
const TOO_OLD = /no method integrations_/;
/** The engine stops by itself long before this; it only ends a loop that never would. */
const MOST_SCANS = 200;

/** The engine leaves a file alone for 3 seconds after it changes, so two quick switches would be refused. */
const BUSY = /try again in a few seconds/;
const TRIES = 5;
const RECENT_MS = 5_000;

export class IntegrationsPort {
  /** One change at a time: each is planned against the workspace as the last one left it. */
  private last: Promise<unknown> = Promise.resolve();
  private copying: Promise<void> = Promise.resolve();
  private nextCopies: Promise<void> | null = null;

  constructor(
    private readonly engine: SourcesEngine,
    private readonly wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
  ) {}

  async list(): Promise<IntegrationsResponse> {
    return { available: true, ...Listed.parse(await this.engine.call("integrations_list")) };
  }

  private known: { at: number; integrations: Integration[] } | null = null;
  /** For each chat reply, so it isn't read more than once in a few seconds. One that can't be read keeps the last answer. */
  async recent(): Promise<Integration[]> {
    if (!this.known || Date.now() - this.known.at > RECENT_MS) {
      const read = await this.list().catch(() => null);
      this.known = { at: Date.now(), integrations: read?.integrations ?? this.known?.integrations ?? [] };
    }
    return this.known.integrations;
  }

  /** Which integration a request fits, by the engine's fixed rules (null when none is on there), and what the chat has turned down by now. */
  async fit(ask: FitAsk): Promise<Fitting> {
    return Fitting.parse(await this.engine.call("integrations_fit", ask));
  }

  /** The person's answer to whether a term means an integration. `none`: they were asked, and haven't said. */
  async answer(near: Pick<NearMiss, "term" | "phrase" | "integration">, chat: string, answer: NearMissAnswer | "none"): Promise<void> {
    await this.engine.call("integrations_answer", { term: near.term, phrase: near.phrase, integration: near.integration, chat, answer });
  }

  /** What a part holds, from this device's own copy, so it reads the same offline. */
  async part(id: string, part: string, file?: string, limits = false): Promise<PartFile> {
    return PartFile.parse(await this.engine.call("integrations_part", { id, part, ...(file ? { file } : {}), ...(limits ? { limits } : {}) }));
  }

  async check(id?: string): Promise<IntegrationsResponse> {
    await this.engine.call("integrations_check", id ? { id } : {});
    return this.list();
  }

  async gallery(ask: { refresh?: boolean; text?: string }): Promise<GalleryResponse> {
    return GalleryResponse.parse(await this.engine.call("integrations_gallery", ask));
  }

  async look(location: string, commit?: string): Promise<Look> {
    const answer = Looked.parse(await this.engine.call("sources_look", { location, ...(commit ? { ref: commit } : {}) }));
    return { ...answer.look, phrases: answer.phrases };
  }

  /** The versions the nightly scan read that wait for the person. */
  async approvals(): Promise<ApprovalsResponse> {
    const scanning = this.scanning !== null;
    try {
      return { available: true, scanning, ...Waits.parse(await this.engine.call("integrations_approvals")) };
    } catch (error) {
      if (!(error instanceof Error) || !TOO_OLD.test(error.message)) throw error;
      return { available: false, waiting: [], scanned: null, scanning: false };
    }
  }

  private scanning: Promise<void> | null = null;
  /** Reads what's worth approving, one repository a call, until the engine has none left for today. */
  scan(): Promise<void> {
    this.scanning ??= (async () => {
      for (let n = 0; n < MOST_SCANS; n++) {
        if (!Scanned.parse(await this.engine.call("integrations_scan")).scanned) return;
      }
    })()
      .catch((error: unknown) => {
        if (!(error instanceof Error && TOO_OLD.test(error.message))) console.error("integrations: the nightly scan stopped", error);
      })
      .finally(() => (this.scanning = null));
    return this.scanning;
  }

  /** Approves one version, or skips it. One that's in use is updated to it, unless something in it needs an answer first: then it waits in Updates. */
  async approve({ id, commit, skip = false }: ApproveRequest): Promise<Approved> {
    const { undo } = await this.change("integrations_approve", { id, commit, skip });
    const used = skip ? undefined : (await this.list()).integrations.find((i) => i.location && repoOf(i.location) === id);
    if (!used) return { undo, updated: false };
    try {
      await this.engine.call("integrations_check", { id: used.id });
      const { undo: updated } = await this.update(used.id, { commit });
      return updated ? { undo: null, updated: true } : { undo, updated: false };
    } catch (error) {
      // It is approved either way, and Updates still offers it.
      console.error(`integrations: ${used.id} was approved but not updated`, error);
      return { undo, updated: false };
    }
  }

  add = ({ approved, ...ask }: AddIntegrationRequest) => this.change("integrations_add", { ...ask, ...(approved ? { ref: ask.commit } : {}) });
  set = (id: string, settings: IntegrationSettings) => this.change("integrations_set", { id, settings });
  update = (id: string, ask: { commit?: string; choices?: Record<string, string>; consent?: string[] }) => this.change("integrations_update", { id, ...ask });
  hold = (id: string, parts: Record<string, "quarantined" | "removed" | null>) => this.change("integrations_hold", { id, parts });
  unlock = (id: string, part: string) => this.change("integrations_unlock", { id, part });
  /** Throws away this device's copy of a locked part, and gets what was added again. */
  clean = (id: string, part: string): Promise<IntegrationsResponse> =>
    this.queue(async () => {
      await this.engine.call("integrations_copies", { id, part });
      return this.list();
    });
  remove = (id: string) => this.change("integrations_remove", { id });

  undo(id: string): Promise<IntegrationChanged> {
    return this.queue(async () => {
      await this.settled(() => this.engine.call("undo", { id }));
      void this.copies();
      return { undo: null, asks: [], kept: [] };
    });
  }

  private change(method: string, params: Record<string, unknown>): Promise<IntegrationChanged> {
    return this.queue(async () => {
      const { proposal, asks, kept } = Answer.parse(await this.engine.call(method, params));
      if (proposal) {
        await this.settled(() => this.engine.call("apply", { id: proposal.id }));
        void this.copies();
      }
      return { undo: proposal?.id ?? null, asks, kept };
    });
  }

  /**
   * Makes this device's own copies, so integrations work offline. Synapse's service does it by itself. Several changes
   * in a row share the run after the one that's going.
   */
  copies(): Promise<void> {
    if (this.engine.kind === "synapse") return Promise.resolve();
    this.nextCopies ??= this.copying.then(async () => {
      this.nextCopies = null;
      // What couldn't be downloaded stays missing in the list, and the next run tries again.
      await this.engine.call("integrations_copies").catch(() => undefined);
    });
    this.copying = this.nextCopies;
    return this.nextCopies;
  }

  /** Once a day without Synapse, whose service does this too: what's new, and any copy that's missing. */
  async daily(): Promise<void> {
    if (this.engine.kind === "synapse") return;
    if ((await this.list()).integrations.length === 0) return;
    await this.engine.call("integrations_check").catch(() => undefined);
    await this.copies();
  }

  private async settled(step: () => Promise<unknown>): Promise<void> {
    for (let tries = 1; ; tries++) {
      try {
        await step();
        return;
      } catch (error) {
        if (tries === TRIES || !(error instanceof Error) || !BUSY.test(error.message)) throw error;
        await this.wait(1_000);
      }
    }
  }

  private queue<T>(work: () => Promise<T>): Promise<T> {
    this.known = null;
    const next = this.last.then(work, work).finally(() => (this.known = null));
    this.last = next.catch(() => {});
    return next;
  }
}

/** `owner/repo` in lowercase, as the engine names a repository. */
const repoOf = (location: string) => location.replace(/^https:\/\/(www\.)?github\.com\//, "").replace(/(\.git)?\/?$/, "").toLowerCase();

const FIRST_CHECK = 60_000;
const CHECK_EVERY = 24 * 60 * 60_000;

/** Starts the daily check, a minute after the server is up so it never slows a start. */
export function checkDaily(port: IntegrationsPort, then: (all: Integration[]) => Promise<void> = async () => {}): void {
  // The scan is Warpcore's to start with either engine: approving happens here.
  const run = () =>
    void port
      .daily()
      .then(async () => then((await port.list()).integrations))
      .catch(() => undefined)
      .then(() => port.scan());
  setTimeout(() => {
    run();
    setInterval(run, CHECK_EVERY).unref();
  }, FIRST_CHECK).unref();
}
