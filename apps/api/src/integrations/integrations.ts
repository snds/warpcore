import { GalleryResponse, Integration, type IntegrationChanged, type IntegrationSettings, type IntegrationsResponse, Look, PartAsk } from "@warpcore/contracts/integrations";
import { z } from "zod";
import type { SourcesEngine } from "../skill-sources/engine";

/**
 * Integrations, through the sources engine (`skill-sources/engine.ts`). The engine makes a proposal for each change;
 * the person's press is their yes, so it's applied in the same step and its id comes back to undo it.
 */

const Listed = z.object({ integrations: z.array(Integration) });
const Looked = z.object({ look: Look });
const Answer = z.object({ proposal: z.object({ id: z.string() }).nullable().optional(), asks: z.array(PartAsk).default([]), kept: z.array(z.string()).default([]) });

/** The engine leaves a file alone for 3 seconds after it changes, so two quick switches would be refused. */
const BUSY = /try again in a few seconds/;
const TRIES = 5;

export class IntegrationsPort {
  /** One change at a time: each is planned against the workspace as the last one left it. */
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly engine: SourcesEngine,
    private readonly wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
  ) {}

  async list(): Promise<IntegrationsResponse> {
    return { available: true, ...Listed.parse(await this.engine.call("integrations_list")) };
  }

  async check(id?: string): Promise<IntegrationsResponse> {
    await this.engine.call("integrations_check", id ? { id } : {});
    return this.list();
  }

  async gallery(ask: { refresh?: boolean; text?: string }): Promise<GalleryResponse> {
    return GalleryResponse.parse(await this.engine.call("integrations_gallery", ask));
  }

  async look(location: string): Promise<Look> {
    return Looked.parse(await this.engine.call("sources_look", { location })).look;
  }

  add = (ask: { location: string; commit?: string; parts?: string[]; consent?: string[] }) => this.change("integrations_add", ask);
  set = (id: string, settings: IntegrationSettings) => this.change("integrations_set", { id, settings });
  update = (id: string, ask: { commit?: string; choices?: Record<string, string>; consent?: string[] }) => this.change("integrations_update", { id, ...ask });
  remove = (id: string) => this.change("integrations_remove", { id });

  undo(id: string): Promise<IntegrationChanged> {
    return this.queue(async () => {
      await this.settled(() => this.engine.call("undo", { id }));
      return { undo: null, asks: [], kept: [] };
    });
  }

  private change(method: string, params: Record<string, unknown>): Promise<IntegrationChanged> {
    return this.queue(async () => {
      const { proposal, asks, kept } = Answer.parse(await this.engine.call(method, params));
      if (proposal) await this.settled(() => this.engine.call("apply", { id: proposal.id }));
      return { undo: proposal?.id ?? null, asks, kept };
    });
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
    const next = this.last.then(work, work);
    this.last = next.catch(() => {});
    return next;
  }
}
