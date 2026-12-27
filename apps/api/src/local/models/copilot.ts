import { type ChildProcess, spawn } from "node:child_process";
import { access, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { CopilotState, ThisComputer } from "@warpcore/contracts/this-computer";
import { z } from "zod";
import { GatewayError, type ChatMessage, type GatewayChunk, type GatewayStream } from "../../gateway";
import { fromCopilot, type Reading } from "../../usage/limits";
import { asPrompt } from "./claude-code";
import { downloadCopilot, ownCopilot } from "./copilot-program";
import { askCopilot, type CopilotHome, copilotEnv, homeOf, prepare, startCopilot, talk } from "./copilot-session";
import { command } from "./programs";

/**
 * Chats answered on the person's GitHub Copilot plan, through GitHub's own Copilot program. Copilot signs in, keeps the
 * sign-in and renews it; Warpcore never reads it. It runs from a folder of Warpcore's own, and as a chat model it gets
 * nothing it can run (copilot-session.ts).
 */
export const COPILOT = "copilot";
/** GitHub picks the model for each question, so every job is the same here. */
export const copilotModels = ["general", "coding", "strongest"].map((alias) => ({ alias, model: `${COPILOT}/auto` }));

const LOOK_AGAIN_MS = 5 * 60_000;
const SIGN_IN_MS = 10 * 60_000;
const DOWNLOAD_MS = 30 * 60_000;
const SIGN_IN_PAGE = /https:\/\/github\.com\/login\/\S+/;

const Delta = z.object({ messageId: z.string(), deltaContent: z.string() });
export const Used = z.object({ model: z.string(), inputTokens: z.number().optional(), outputTokens: z.number().optional() });

export type CopilotParts = { own: typeof ownCopilot; download: typeof downloadCopilot };

export function createCopilot({ folder, fetchFn = fetch, parts = { own: ownCopilot, download: downloadCopilot }, personHome = homedir() }: { folder: string; fetchFn?: typeof fetch; parts?: CopilotParts; personHome?: string }) {
  const programs = join(folder, "program");
  /** Written when a sign-in finishes, so an app without one never starts the program to ask. */
  const signedInOnce = join(folder, "signed-in");
  let state: Exclude<CopilotState, "off"> = "signed-out";
  let signInUrl: string | null = null;
  let failed: ThisComputer["copilot"]["failed"] = null;
  let progress: number | null = null;
  let lookedAt = 0;
  let looking: Promise<void> | null = null;
  let busy: AbortController | null = null;

  const here = async (): Promise<CopilotHome | null> => {
    const file = await parts.own(programs);
    return file ? { file, folder } : null;
  };

  /** Starts it, asks one thing about the account, and ends it. */
  const about = async <T>(what: (copilot: ReturnType<typeof talk>) => Promise<T>): Promise<T> => {
    const it = await here();
    if (!it) throw new Error("not here");
    const child = await startCopilot(it);
    child.stderr?.resume();
    try {
      return await what(talk(child));
    } finally {
      child.kill();
    }
  };

  const signedIn = async (): Promise<boolean> =>
    (await access(signedInOnce).then(() => true, () => false)) && about((copilot) => copilot.signedIn());

  const look = (): Promise<void> =>
    (looking ??= (async () => {
      if (busy) return;
      const is = await signedIn().catch(() => false);
      if (busy) return;
      state = is ? "ready" : "signed-out";
      if (is) failed = null;
      lookedAt = Date.now();
    })().finally(() => (looking = null)));

  const program = async (signal: AbortSignal): Promise<string> => {
    const own = await parts.own(programs);
    if (own) return own;
    state = "installing";
    progress = 0;
    try {
      // What an older version unpacked, which no version reads again.
      await rm(join(folder, "cache"), { recursive: true, force: true });
      return await parts.download(programs, { fetchFn, signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_MS)]), onProgress: (part) => (progress = part) });
    } catch (err) {
      failed = "install";
      throw err;
    } finally {
      progress = null;
    }
  };

  const signInNow = async (signal: AbortSignal) => {
    const file = await program(signal);
    state = "signing-in";
    let child: ChildProcess | null = null;
    try {
      await prepare(folder);
      const it = command(file, ["login", "--web-flow"]);
      // It opens the browser by itself, and says the address for when that didn't work.
      child = spawn(it.file, it.args, { ...it.options, env: copilotEnv(folder) as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"], signal: AbortSignal.any([signal, AbortSignal.timeout(SIGN_IN_MS)]) });
      let said = "";
      const hear = (text: string) => {
        said = (said + text).slice(-4000);
        signInUrl ??= SIGN_IN_PAGE.exec(said)?.[0] ?? null;
      };
      child.stdout!.setEncoding("utf8").on("data", hear);
      child.stderr!.setEncoding("utf8").on("data", hear);
      const code = await new Promise<number | null>((resolve, reject) => child!.once("error", reject).once("close", resolve));
      if (code !== 0) throw new Error("the sign-in ended");
      await writeFile(signedInOnce, "");
    } catch (err) {
      failed = "sign-in";
      throw err;
    } finally {
      signInUrl = null;
      child?.kill();
    }
  };

  /** Whether the person has a Copilot of their own signed in, which may share the kept sign-in with this one. */
  const theirs = async () => /"login"|lastLoggedInUser/.test(await readFile(join(personHome, ".copilot", "config.json"), "utf8").catch(() => ""));

  return {
    look,
    status: () => ({ state, signInUrl, failed, progress }),
    ready: () => state === "ready",
    refresh: async () => {
      if (Date.now() - lookedAt > LOOK_AGAIN_MS) await look();
    },

    /** Gets Copilot first if it isn't here, then opens GitHub's sign-in. It goes on by itself; `status` says how far. */
    signIn(): void {
      if (busy) return;
      const mine = new AbortController();
      busy = mine;
      failed = null;
      state = "signing-in";
      void signInNow(mine.signal)
        .catch(() => undefined)
        .finally(async () => {
          busy = null;
          await looking;
          await look();
        });
    },

    /** Ends the sign-in, unless the person's own Copilot uses it too. Then this only lets go of it. */
    async signOut(): Promise<void> {
      busy?.abort();
      if (state === "ready" && !(await theirs())) await about((copilot) => copilot.call("account.logoutCurrent")).catch(() => undefined);
      await Promise.all([rm(signedInOnce, { force: true }), rm(join(homeOf(folder), "config.json"), { force: true })]);
      await look();
    },

    /** What's left of the plan, as Copilot reads it from GitHub. It asks no model anything. */
    left: (): Promise<Reading> => about(async (copilot) => fromCopilot(await copilot.call("account.getQuota"))),

    /** For work in a repo. */
    forWork: async (): Promise<CopilotHome | null> => (state === "ready" ? here() : null),

    stop: () => busy?.abort(),

    async stream(_alias: string, messages: ChatMessage[], signal: AbortSignal): Promise<GatewayStream> {
      signal.throwIfAborted();
      const it = await here();
      if (!it) throw new GatewayError("unreachable");
      const child = await startCopilot(it).catch(() => null);
      if (!child) throw new GatewayError("unreachable");
      child.stderr?.resume();
      const copilot = talk(child);
      let forget = async () => undefined as void;
      const stop = () => child.kill();
      signal.addEventListener("abort", stop, { once: true });
      const close = () => {
        signal.removeEventListener("abort", stop);
        if (child.exitCode === null && child.signalCode === null) child.once("close", () => void forget());
        else void forget();
        child.kill();
      };
      const fail = (): never => {
        close();
        signal.throwIfAborted();
        // Most often the sign-in or the plan's limit. The next look says which; the next provider answers meanwhile.
        lookedAt = 0;
        throw new GatewayError("gateway_error");
      };

      let model = "auto";
      const usage = { inputTokens: 0, outputTokens: 0 };
      let speaking: string | null = null;
      /** The next words, or null once the reply is whole. */
      const next = async (): Promise<string | null> => {
        for (;;) {
          const heard = await copilot.next();
          if (!heard || heard.type === "session.error") return fail();
          if (heard.type === "assistant.message_delta") {
            const { messageId, deltaContent } = Delta.parse(heard.data);
            const gap = speaking !== null && speaking !== messageId ? "\n\n" : "";
            speaking = messageId;
            if (deltaContent) return gap + deltaContent;
          } else if (heard.type === "model.call_start" && speaking === null) {
            if (typeof heard.data.model === "string") model = heard.data.model;
          } else if (heard.type === "assistant.usage") {
            const used = Used.safeParse(heard.data);
            if (used.success) {
              usage.inputTokens += used.data.inputTokens ?? 0;
              usage.outputTokens += used.data.outputTokens ?? 0;
            }
          } else if (heard.type === "tool.execution_complete" && heard.data.success === true) {
            // It was given nothing it can run, so the settings no longer hold.
            return fail();
          } else if (heard.type === "session.idle") return speaking === null ? fail() : null;
        }
      };

      let first: string | null;
      try {
        const { system, prompt } = asPrompt(messages);
        ({ forget } = await askCopilot(copilot, folder, { cwd: join(folder, "empty"), prompt, system: { mode: "replace", content: `${system || "Answer the person."}\n\nYou can't run code, read files or use tools here. Answer in text.` } }));
        first = await next();
      } catch (err) {
        if (err instanceof GatewayError) throw err;
        return fail();
      }
      async function* chunks(): AsyncGenerator<GatewayChunk> {
        try {
          for (let text = first; text !== null; text = await next()) yield { text };
          // No cost: the plan pays.
          yield { usage: { ...usage, costUsd: null } };
        } finally {
          close();
        }
      }
      return { model: `${COPILOT}/${model}`, routing: "primary", chunks: chunks() };
    },
  };
}
export type CopilotPlan = ReturnType<typeof createCopilot>;
